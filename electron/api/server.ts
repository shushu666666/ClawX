import { randomBytes } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { getPort } from '../utils/config';
import { logger } from '../utils/logger';
import type { HostApiContext } from './context';
import { handleAppRoutes } from './routes/app';
import { handleGatewayRoutes } from './routes/gateway';
import { handleSettingsRoutes } from './routes/settings';
import { handleProviderRoutes } from './routes/providers';
import { handleAgentRoutes } from './routes/agents';
import { handleChannelRoutes } from './routes/channels';
import { handleLogRoutes } from './routes/logs';
import { handleUsageRoutes } from './routes/usage';
import { handleLicenseRoutes } from './routes/license';
import { enforceLicenseGate } from './license-gate';
import { handleSkillRoutes } from './routes/skills';
import { handleFileRoutes } from './routes/files';
import { handleSessionRoutes } from './routes/sessions';
import { handleCronRoutes } from './routes/cron';
import { sendJson, setCorsHeaders, requireJsonContentType } from './route-utils';
import {
  HOST_API_BIND_HOST,
  getHostApiToken,
  getHostApiAuthKind,
  isExternalHostApiRouteAllowed,
  isExternalHostApiAccessEnabled,
  setHostApiToken,
} from './host-api-auth';

type RouteHandler = (
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
  ctx: HostApiContext,
) => Promise<boolean>;

const routeHandlers: RouteHandler[] = [
  handleAppRoutes,
  handleGatewayRoutes,
  handleSettingsRoutes,
  handleProviderRoutes,
  handleAgentRoutes,
  handleChannelRoutes,
  handleSkillRoutes,
  handleFileRoutes,
  handleSessionRoutes,
  handleCronRoutes,
  handleLogRoutes,
  handleUsageRoutes,
  handleLicenseRoutes,
];

/**
 * Per-session secret token used to authenticate Host API requests.
 * Generated once at server start and shared with the renderer via IPC.
 * This prevents cross-origin attackers from reading sensitive data even
 * if they can reach 127.0.0.1:13210 (the CORS wildcard alone is not
 * sufficient because browsers attach the Origin header but not a secret).
 */
type StartHostApiServerOptions = {
  port?: number;
  bindHost?: string;
};

export function startHostApiServer(
  ctx: HostApiContext,
  options: StartHostApiServerOptions | number = {},
): Server {
  const port = typeof options === 'number'
    ? options
    : (options.port ?? getPort('CLAWX_HOST_API'));
  const bindHost = typeof options === 'number'
    ? HOST_API_BIND_HOST
    : (options.bindHost ?? HOST_API_BIND_HOST);

  // Generate a cryptographically random token for this app session. Keep it
  // stable across Host API rebinds so existing renderer EventSource clients
  // can reconnect without fetching a new token.
  if (!getHostApiToken()) {
    setHostApiToken(randomBytes(32).toString('hex'));
  }

  const server = createServer(async (req, res) => {
    try {
      const requestUrl = new URL(req.url || '/', `http://${bindHost}:${port}`);
      // ── CORS headers ─────────────────────────────────────────
      // Set origin-aware CORS headers early so every response
      // (including error responses) carries them consistently.
      const origin = req.headers.origin;
      const requestContext: HostApiContext = {
        ...ctx,
        requestId: randomBytes(12).toString('hex'),
        requestOrigin: origin ?? null,
        hostApiBindHost: bindHost,
      };
      setCorsHeaders(res, origin, {
        allowExternalOrigin: await isExternalHostApiAccessEnabled(),
      });

      // CORS preflight — respond before auth so browsers can negotiate.
      if (req.method === 'OPTIONS') {
        res.statusCode = 204;
        res.end();
        return;
      }

      // ── Auth gate ──────────────────────────────────────────────
      // Every non-preflight request must carry a valid Bearer token.
      // Accept via Authorization header (preferred) or ?token= query
      // parameter (for EventSource which cannot set custom headers).
      const authHeader = req.headers.authorization || '';
      const bearerToken = authHeader.startsWith('Bearer ')
        ? authHeader.slice(7)
        : (requestUrl.searchParams.get('token') || '');
      const authKind = await getHostApiAuthKind(bearerToken);
      if (authKind === 'none') {
        sendJson(res, 401, { success: false, error: 'Unauthorized' });
        return;
      }
      if (authKind === 'external' && !isExternalHostApiRouteAllowed(req.method, requestUrl.pathname)) {
        sendJson(res, 403, { success: false, error: 'External token is not allowed to access this Host API route' });
        return;
      }

      // ── Content-Type gate (anti-CSRF) ──────────────────────────
      // Mutation requests must use application/json to force a CORS
      // preflight, preventing "simple request" CSRF attacks.
      if (!requireJsonContentType(req)) {
        sendJson(res, 415, { success: false, error: 'Content-Type must be application/json' });
        return;
      }

      if (await enforceLicenseGate(req, res, requestUrl.pathname)) {
        return;
      }

      for (const handler of routeHandlers) {
        if (await handler(req, res, requestUrl, requestContext)) {
          return;
        }
      }
      sendJson(res, 404, { success: false, error: `No route for ${req.method} ${requestUrl.pathname}` });
    } catch (error) {
      logger.error('Host API request failed:', error);
      sendJson(res, 500, { success: false, error: String(error) });
    }
  });

  server.on('error', (error: NodeJS.ErrnoException) => {
    if (error.code === 'EACCES' || error.code === 'EADDRINUSE') {
      logger.error(
        `Host API server failed to bind port ${port}: ${error.message}. ` +
        'On Windows this is often caused by Hyper-V reserving the port range. ' +
        `Set CLAWX_PORT_CLAWX_HOST_API env var to override the default port.`,
      );
    } else {
      logger.error('Host API server error:', error);
    }
  });

  server.listen(port, bindHost, () => {
    logger.info(`Host API server listening on http://${bindHost}:${port}`);
  });

  return server;
}

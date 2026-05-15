import type { IncomingMessage, ServerResponse } from 'http';
import { app } from 'electron';
import { access } from 'fs/promises';
import { constants } from 'fs';
import type { HostApiContext } from '../context';
import { parseJsonBody, sendJson } from '../route-utils';
import { runOpenClawDoctor, runOpenClawDoctorFix } from '../../utils/openclaw-doctor';
import { HOST_API_BIND_HOST, getHostApiToken } from '../host-api-auth';
import { getPort } from '../../utils/config';
import { getSetting } from '../../utils/store';
import {
  buildStartupSecurityDisplayChecks,
  logStartupSecuritySelfCheck,
} from '../../utils/startup-security-self-check';

async function pathExists(pathValue: string): Promise<boolean> {
  try {
    await access(pathValue, constants.F_OK);
    return true;
  } catch {
    return false;
  }
}

async function rejectsUnauthorizedHostApiRequest(port: number): Promise<boolean> {
  try {
    const response = await fetch(`http://${HOST_API_BIND_HOST}:${port}/api/settings`);
    return response.status === 401;
  } catch {
    return false;
  }
}

export async function handleAppRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
  ctx: HostApiContext,
): Promise<boolean> {
  if (url.pathname === '/api/events' && req.method === 'GET') {
    // CORS headers are already set by the server middleware.
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    });
    res.write(': connected\n\n');
    ctx.eventBus.addSseClient(res);
    // Send a current-state snapshot immediately so renderer subscribers do not
    // miss lifecycle transitions that happened before the SSE connection opened.
    res.write(`event: gateway:status\ndata: ${JSON.stringify(ctx.gatewayManager.getStatus())}\n\n`);
    return true;
  }

  if (url.pathname === '/api/app/openclaw-doctor' && req.method === 'POST') {
    const body = await parseJsonBody<{ mode?: 'diagnose' | 'fix' }>(req);
    const mode = body.mode === 'fix' ? 'fix' : 'diagnose';
    sendJson(res, 200, mode === 'fix' ? await runOpenClawDoctorFix() : await runOpenClawDoctor());
    return true;
  }

  if (url.pathname === '/api/app/startup-security-check' && req.method === 'GET') {
    const hostApiPort = getPort('CLAWX_HOST_API');
    const gatewayPort = getPort('OPENCLAW_GATEWAY');
    const hostApiBindHost = ctx.hostApiBindHost || HOST_API_BIND_HOST;
    const devModeUnlocked = await getSetting('devModeUnlocked');
    const simulatePartialFailure = !app.isPackaged && process.env.CLAWX_STARTUP_SECURITY_SIMULATE === 'partial-fail';
    const fileAccessPaths = await Promise.all([
      app.getPath('userData'),
      app.getPath('temp'),
      app.getPath('home'),
    ].map(async (pathValue) => (await pathExists(pathValue)) ? pathValue : null));

    const result = buildStartupSecurityDisplayChecks({
      hostApiBindHost,
      hostApiPort,
      allowExternalHostApiBind: devModeUnlocked,
      hostApiToken: getHostApiToken(),
      gatewayBindHost: '127.0.0.1',
      gatewayPort,
      mainWindowWebPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
        webSecurity: true,
      },
      preloadApiWhitelistEnforced: true,
      externalLinkPolicyEnabled: true,
      fileAccessPaths: fileAccessPaths.filter((pathValue): pathValue is string => Boolean(pathValue)),
      logProtectionEnabled: true,
      unauthorizedHostApiRejected: simulatePartialFailure ? false : await rejectsUnauthorizedHostApiRequest(hostApiPort),
    });

    logStartupSecuritySelfCheck(result);
    sendJson(res, 200, {
      success: true,
      checkedAt: new Date().toISOString(),
      ...result,
    });
    return true;
  }

  // OPTIONS is handled by the server middleware; no route-level handler needed.

  return false;
}

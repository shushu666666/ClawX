import { getSetting } from '../utils/store';
import {
  isUsableDeepAiExternalToken,
  normalizeDeepAiExternalToken,
} from '../../shared/deep-ai-external-token';

export const HOST_API_BIND_HOST = '127.0.0.1';
export const HOST_API_EXTERNAL_BIND_HOST = '0.0.0.0';

export type HostApiAuthKind = 'none' | 'internal' | 'external';

let hostApiToken = '';

const EXTERNAL_HOST_API_ALLOWLIST = new Set([
  'GET /api/agents',
  'GET /api/gateway/health',
  'GET /api/gateway/status',
  'POST /api/chat/send-with-media',
  'POST /api/gateway/start',
  'POST /api/sessions/history',
]);

export function setHostApiToken(token: string): void {
  hostApiToken = token;
}

export function getHostApiToken(): string {
  return hostApiToken;
}

export async function getDeepAiExternalToken(): Promise<string> {
  try {
    const token = normalizeDeepAiExternalToken(await getSetting('deepAiExternalToken'));
    return isUsableDeepAiExternalToken(token) ? token : '';
  } catch {
    return '';
  }
}

export async function isExternalHostApiAccessEnabled(): Promise<boolean> {
  try {
    if (!await getSetting('devModeUnlocked')) return false;
    return (await getDeepAiExternalToken()).length > 0;
  } catch {
    return false;
  }
}

export async function getHostApiAuthKind(token: string): Promise<HostApiAuthKind> {
  if (hostApiToken && token === hostApiToken) return 'internal';
  if (!token) return 'none';
  if (!await isExternalHostApiAccessEnabled()) return 'none';
  return token === await getDeepAiExternalToken() ? 'external' : 'none';
}

export async function isHostApiTokenAccepted(token: string): Promise<boolean> {
  return await getHostApiAuthKind(token) !== 'none';
}

export function isExternalHostApiRouteAllowed(method: string | undefined, pathname: string): boolean {
  return EXTERNAL_HOST_API_ALLOWLIST.has(`${method?.toUpperCase() ?? ''} ${pathname}`);
}

export async function resolveHostApiBindHost(): Promise<string> {
  try {
    return await getSetting('devModeUnlocked')
      ? HOST_API_EXTERNAL_BIND_HOST
      : HOST_API_BIND_HOST;
  } catch {
    return HOST_API_BIND_HOST;
  }
}

import type { IncomingMessage, ServerResponse } from 'http';
import { assertLicenseActive, isLicenseEnforcementEnabled, LicenseGateError } from '../services/license/guard';
import { sendJson } from './route-utils';

/** 无需授权即可访问的路由（激活流程 + 只读诊断） */
const EXEMPT_ROUTES: Array<{ method: string; pathname: string }> = [
  { method: 'GET', pathname: '/api/license/status' },
  { method: 'GET', pathname: '/api/license/features' },
  { method: 'POST', pathname: '/api/license/activation-request/export' },
  { method: 'POST', pathname: '/api/license/entitlement/import' },
  { method: 'POST', pathname: '/api/license/refresh' },
  { method: 'POST', pathname: '/api/license/entitlement/clear' },
  { method: 'GET', pathname: '/api/gateway/status' },
  { method: 'GET', pathname: '/api/gateway/health' },
  { method: 'GET', pathname: '/api/app/gateway-info' },
  { method: 'GET', pathname: '/api/events' },
  { method: 'GET', pathname: '/api/app/startup-security-check' },
  { method: 'POST', pathname: '/api/gateway/stop' },
];

/** 按路径前缀/精确匹配要求的功能开关（须已 active） */
const FEATURE_RULES: Array<{ method: string; prefix?: string; pathname?: string; feature: string }> = [
  { method: 'POST', pathname: '/api/chat/send-with-media', feature: 'aiChat' },
  { method: 'POST', prefix: '/api/sessions/', feature: 'aiChat' },
  { method: 'POST', prefix: '/api/cron/', feature: 'automation' },
  { method: 'POST', prefix: '/api/providers', feature: 'core' },
  { method: 'PUT', prefix: '/api/providers', feature: 'core' },
  { method: 'POST', prefix: '/api/provider-', feature: 'core' },
  { method: 'PUT', prefix: '/api/provider-', feature: 'core' },
  { method: 'POST', pathname: '/api/agents', feature: 'core' },
  { method: 'POST', prefix: '/api/channels/', feature: 'core' },
  { method: 'PUT', prefix: '/api/channels/', feature: 'core' },
  { method: 'DELETE', prefix: '/api/channels/', feature: 'core' },
  { method: 'POST', prefix: '/api/skills', feature: 'mcpTools' },
  { method: 'PUT', prefix: '/api/skills', feature: 'mcpTools' },
  { method: 'POST', prefix: '/api/clawhub/', feature: 'mcpTools' },
  { method: 'POST', pathname: '/api/gateway/start', feature: 'core' },
  { method: 'POST', pathname: '/api/gateway/restart', feature: 'core' },
];

function isExemptRoute(method: string, pathname: string): boolean {
  if (pathname.startsWith('/api/license/')) {
    return true;
  }
  return EXEMPT_ROUTES.some((route) => route.method === method && route.pathname === pathname);
}

function resolveRequiredFeature(method: string, pathname: string): string | undefined {
  for (const rule of FEATURE_RULES) {
    if (rule.method !== method) {
      continue;
    }
    if (rule.pathname && rule.pathname === pathname) {
      return rule.feature;
    }
    if (rule.prefix && pathname.startsWith(rule.prefix)) {
      return rule.feature;
    }
  }
  return undefined;
}

function needsLicenseGate(method: string, pathname: string): boolean {
  if (isExemptRoute(method, pathname)) {
    return false;
  }
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return false;
  }
  return true;
}

/**
 * Host API 授权门禁：返回 true 表示已写入响应并应中止后续 handler。
 */
export async function enforceLicenseGate(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string,
): Promise<boolean> {
  if (!isLicenseEnforcementEnabled()) {
    return false;
  }

  const method = req.method || 'GET';
  if (!needsLicenseGate(method, pathname)) {
    return false;
  }

  const requiredFeature = resolveRequiredFeature(method, pathname) ?? 'core';

  try {
    await assertLicenseActive(requiredFeature);
    return false;
  } catch (error) {
    if (error instanceof LicenseGateError) {
      sendJson(res, 403, {
        success: false,
        error: error.message,
        code: error.code,
        license: error.licenseStatus,
      });
      return true;
    }
    sendJson(res, 500, { success: false, error: String(error) });
    return true;
  }
}

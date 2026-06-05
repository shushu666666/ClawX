import type { IncomingMessage, ServerResponse } from 'http';
import type { HostApiContext } from '../context';
import { parseJsonBody, sendJson } from '../route-utils';
import {
  clearEntitlement,
  exportActivationRequest,
  getLicenseFeatures,
  getLicenseStatus,
  importEntitlement,
} from '../../services/license/service';
import { isLicenseEnforcementEnabled } from '../../services/license/guard';

const DISABLED_LICENSE_STATE = {
  status: 'active' as const,
  features: {},
  message: 'license enforcement disabled',
};

export async function handleLicenseRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
  _ctx: HostApiContext,
): Promise<boolean> {
  if (url.pathname === '/api/license/status' && req.method === 'GET') {
    if (!isLicenseEnforcementEnabled()) {
      sendJson(res, 200, { success: true, data: DISABLED_LICENSE_STATE });
      return true;
    }
    sendJson(res, 200, { success: true, data: await getLicenseStatus() });
    return true;
  }

  if (url.pathname === '/api/license/features' && req.method === 'GET') {
    if (!isLicenseEnforcementEnabled()) {
      sendJson(res, 200, { success: true, data: {} });
      return true;
    }
    sendJson(res, 200, { success: true, data: await getLicenseFeatures() });
    return true;
  }

  if (url.pathname === '/api/license/activation-request/export' && req.method === 'POST') {
    const body = await parseJsonBody<{ outputPath?: string }>(req);
    sendJson(res, 200, { success: true, data: await exportActivationRequest(body.outputPath) });
    return true;
  }

  if (url.pathname === '/api/license/entitlement/import' && req.method === 'POST') {
    const body = await parseJsonBody<{ filePath?: string }>(req);
    if (!body.filePath) {
      sendJson(res, 400, { success: false, error: 'filePath is required' });
      return true;
    }
    const state = await importEntitlement(body.filePath);
    sendJson(res, 200, {
      success: state.status === 'active',
      data: state,
      error: state.status === 'active' ? undefined : state.message,
    });
    return true;
  }

  if (url.pathname === '/api/license/refresh' && req.method === 'POST') {
    if (!isLicenseEnforcementEnabled()) {
      sendJson(res, 200, { success: true, data: DISABLED_LICENSE_STATE });
      return true;
    }
    sendJson(res, 200, { success: true, data: await getLicenseStatus() });
    return true;
  }

  if (url.pathname === '/api/license/entitlement/clear' && req.method === 'POST') {
    sendJson(res, 200, { success: true, data: await clearEntitlement() });
    return true;
  }

  return false;
}

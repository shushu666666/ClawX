import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { encodeEntitlementFile } from '@electron/services/license/license-file';
import {
  clearTestLicensePublicKeyEnv,
  installTestLicensePublicKeyEnv,
  signTestEntitlement,
} from './license-test-utils';

const testRoot = vi.hoisted(() => ({ dir: '' }));

vi.mock('electron', () => ({
  app: {
    getPath: () => testRoot.dir,
    getVersion: () => '1.2.3',
  },
}));

vi.mock('node-machine-id', () => ({
  machineIdSync: () => 'machine-post',
}));

vi.mock('@electron/utils/store', () => ({
  getSetting: vi.fn(async (key: string) => {
    if (key === 'gatewayAutoStart') return true;
    return undefined;
  }),
}));

describe('tryStartGatewayAfterActivation', () => {
  beforeEach(async () => {
    testRoot.dir = await mkdtemp(join(tmpdir(), 'daw-post-act-'));
    vi.resetModules();
    installTestLicensePublicKeyEnv();
    delete process.env.CLAWX_E2E;
    delete process.env.LICENSE_ENFORCEMENT;
  });

  afterEach(async () => {
    await rm(testRoot.dir, { recursive: true, force: true });
    clearTestLicensePublicKeyEnv();
  });

  it('starts gateway when license becomes active and auto-start is enabled', async () => {
    const service = await import('@electron/services/license/service');
    const postActivation = await import('@electron/services/license/post-activation');
    const { writeFile } = await import('node:fs/promises');

    const { request } = await service.exportActivationRequest();
    const payload = {
      schemaVersion: 1,
      product: 'deep-ai-worker' as const,
      source: 'admin_trial' as const,
      entitlementId: 'ent_post',
      activationId: 'act_post',
      deviceNo: request.deviceNo,
      deviceFingerprint: request.deviceFingerprint,
      plan: 'enterprise',
      features: { core: true },
      validFrom: '2026-01-01T00:00:00.000Z',
      expiresAt: '2099-01-01T00:00:00.000Z',
      requestNonce: request.requestNonce,
    };
    const filePath = join(testRoot.dir, 'license.json');
    await writeFile(filePath, encodeEntitlementFile(signTestEntitlement(payload)), 'utf8');
    await service.importEntitlement(filePath);

    const start = vi.fn(async () => undefined);
    const gatewayManager = {
      getStatus: () => ({ state: 'stopped' as const, port: 18789 }),
      start,
    };

    await postActivation.tryStartGatewayAfterActivation(gatewayManager as never);
    expect(start).toHaveBeenCalledOnce();
  });

  it('skips start when gateway is already running', async () => {
    const postActivation = await import('@electron/services/license/post-activation');
    const start = vi.fn();
    await postActivation.tryStartGatewayAfterActivation({
      getStatus: () => ({ state: 'running', port: 18789 }),
      start,
    } as never);
    expect(start).not.toHaveBeenCalled();
  });
});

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
  machineIdSync: () => 'machine-guard',
}));

describe('license guard', () => {
  beforeEach(async () => {
    testRoot.dir = await mkdtemp(join(tmpdir(), 'daw-guard-'));
    vi.resetModules();
    installTestLicensePublicKeyEnv();
    delete process.env.CLAWX_E2E;
    delete process.env.LICENSE_ENFORCEMENT;
  });

  afterEach(async () => {
    await rm(testRoot.dir, { recursive: true, force: true });
    clearTestLicensePublicKeyEnv();
  });

  it('skips enforcement when CLAWX_E2E=1', async () => {
    process.env.CLAWX_E2E = '1';
    const guard = await import('@electron/services/license/guard');
    const state = await guard.assertLicenseActive('core');
    expect(state.status).toBe('active');
  });

  it('throws LicenseGateError when not activated', async () => {
    const guard = await import('@electron/services/license/guard');
    await expect(guard.assertLicenseActive('core')).rejects.toMatchObject({
      name: 'LicenseGateError',
      code: 'not_activated',
    });
  });

  it('throws when required feature is disabled', async () => {
    const service = await import('@electron/services/license/service');
    const { writeFile } = await import('node:fs/promises');

    const { request } = await service.exportActivationRequest();
    const payload = {
      schemaVersion: 1,
      product: 'deep-ai-worker' as const,
      source: 'admin_trial' as const,
      entitlementId: 'ent_feat_gate',
      activationId: 'act_feat_gate',
      deviceNo: request.deviceNo,
      deviceFingerprint: request.deviceFingerprint,
      plan: 'trial',
      features: { core: true, aiChat: false },
      validFrom: '2026-01-01T00:00:00.000Z',
      expiresAt: '2099-01-01T00:00:00.000Z',
      requestNonce: request.requestNonce,
    };
    const entitlement = signTestEntitlement(payload);
    const filePath = join(testRoot.dir, 'gate.json');
    await writeFile(filePath, encodeEntitlementFile(entitlement), 'utf8');
    await service.importEntitlement(filePath);

    const guard = await import('@electron/services/license/guard');
    await expect(guard.assertLicenseActive('aiChat')).rejects.toMatchObject({
      code: 'feature_disabled',
    });
    const ok = await guard.assertLicenseActive('core');
    expect(ok.status).toBe('active');
  });
});

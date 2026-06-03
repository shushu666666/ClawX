import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { encodeEntitlementFile } from '@electron/services/license/license-file';
import {
  clearTestLicensePublicKeyEnv,
  installTestLicensePublicKeyEnv,
  signTestEntitlement,
} from './license-test-utils';

const testRoot = vi.hoisted(() => ({ dir: '' }));

async function writeEntitlementFixture(filePath: string, entitlement: Record<string, unknown>): Promise<void> {
  await writeFile(filePath, encodeEntitlementFile(entitlement), 'utf8');
}

function licenseFilePath(fileName: string): string {
  return join(testRoot.dir, 'license', fileName);
}

function licenseDirPath(): string {
  return join(testRoot.dir, 'license');
}

async function readJsonFixture<T>(filePath: string): Promise<T> {
  return JSON.parse(await readFile(filePath, 'utf8')) as T;
}

vi.mock('electron', () => ({
  app: {
    getPath: (name: string) => {
      if (name === 'documents') return testRoot.dir;
      return testRoot.dir;
    },
    getVersion: () => '1.2.3',
  },
}));

vi.mock('node-machine-id', () => ({
  machineIdSync: () => 'machine-1',
}));

describe('license service', () => {
  beforeEach(async () => {
    testRoot.dir = await mkdtemp(join(tmpdir(), 'daw-license-'));
    vi.resetModules();
    installTestLicensePublicKeyEnv();
  });

  afterEach(async () => {
    await rm(testRoot.dir, { recursive: true, force: true });
    delete process.env.DEEP_AI_WORKER_ASIN;
    delete process.env.DEEP_AI_WORKER_DEVICE_CERTIFICATE;
    clearTestLicensePublicKeyEnv();
  });

  it('imports entitlement from .dawlicense envelope after website-style signing', async () => {
    const service = await import('@electron/services/license/service');

    const { request } = await service.exportActivationRequest();
    const entitlementWithoutSignature = {
      schemaVersion: 1,
      product: 'deep-ai-worker',
      source: 'offline_license',
      entitlementId: 'ent_daw',
      activationId: 'act_daw',
      deviceNo: request.deviceNo,
      deviceFingerprint: request.deviceFingerprint,
      asinCode: undefined,
      plan: 'pro',
      features: { core: true },
      validFrom: '2026-01-01T00:00:00.000Z',
      expiresAt: '2099-01-01T00:00:00.000Z',
      requestNonce: request.requestNonce,
    };
    const entitlement = signTestEntitlement(entitlementWithoutSignature);
    const filePath = join(testRoot.dir, 'license.dawlicense');
    await writeEntitlementFixture(filePath, entitlement);

    const state = await service.importEntitlement(filePath);
    expect(state.status).toBe('active');
  });

  it('exports an activation request and imports a matching entitlement', async () => {
    const service = await import('@electron/services/license/service');

    const { request } = await service.exportActivationRequest();
    const entitlementWithoutSignature = {
      schemaVersion: 1,
      product: 'deep-ai-worker',
      source: 'admin_trial',
      entitlementId: 'ent_1',
      activationId: 'act_1',
      deviceNo: request.deviceNo,
      deviceFingerprint: request.deviceFingerprint,
      plan: 'enterprise',
      features: { core: true, automation: true },
      validFrom: '2026-01-01T00:00:00.000Z',
      expiresAt: '2099-01-01T00:00:00.000Z',
      requestNonce: request.requestNonce,
    };
    const entitlement = signTestEntitlement(entitlementWithoutSignature);
    const filePath = join(testRoot.dir, 'license.dawlicense');
    await writeEntitlementFixture(filePath, entitlement);

    const state = await service.importEntitlement(filePath);

    expect(state.status).toBe('active');
    expect(state.features.automation).toBe(true);

    const features = await service.getLicenseFeatures();
    expect(features.automation).toBe(true);
  });

  it('generates stable software device identity across exports', async () => {
    const service = await import('@electron/services/license/service');

    const first = await service.exportActivationRequest();
    const second = await service.exportActivationRequest();

    expect(first.request.deviceNo).toMatch(/^DAW-SW-/);
    expect(second.request.deviceNo).toBe(first.request.deviceNo);
    expect(second.request.deviceFingerprint).toBe(first.request.deviceFingerprint);
    expect(second.request.requestNonce).not.toBe(first.request.requestNonce);
  });

  it('migrates legacy combined license store into separate identity and state files', async () => {
    await mkdir(licenseDirPath(), { recursive: true });
    await writeFile(
      licenseFilePath('license-state.json'),
      JSON.stringify({
        installId: 'install_legacy',
        deviceNo: 'DAW-SW-LEGACY001',
        recentActivationNonces: ['nonce_legacy'],
      }, null, 2),
      'utf8',
    );
    const service = await import('@electron/services/license/service');

    const identity = await service.getDeviceIdentity();
    expect(identity.installId).toBe('install_legacy');
    expect(identity.deviceNo).toBe('DAW-SW-LEGACY001');

    const identityStore = await readJsonFixture<{ installId: string; deviceNo: string }>(
      licenseFilePath('license-identity.json'),
    );
    expect(identityStore.installId).toBe('install_legacy');
    expect(identityStore.deviceNo).toBe('DAW-SW-LEGACY001');

    await service.exportActivationRequest();
    const stateStore = await readJsonFixture<Record<string, unknown>>(licenseFilePath('license-state.json'));
    expect(stateStore.installId).toBeUndefined();
    expect(stateStore.deviceNo).toBeUndefined();
    expect(stateStore.lastActivationRequest).toBeTruthy();
  });

  it('keeps device identity stable when license state json is corrupt', async () => {
    const service = await import('@electron/services/license/service');

    const before = await service.getDeviceIdentity();
    await writeFile(licenseFilePath('license-state.json'), '{"entitlement":', 'utf8');

    const state = await service.getLicenseStatus();
    const after = await service.getDeviceIdentity();
    const licenseFiles = await readdir(licenseDirPath());

    expect(state.status).toBe('not_activated');
    expect(state.deviceNo).toBe(before.deviceNo);
    expect(state.message).toContain('损坏');
    expect(after.installId).toBe(before.installId);
    expect(after.deviceNo).toBe(before.deviceNo);
    expect(await readFile(licenseFilePath('license-state.json'), 'utf8')).toBe('{"entitlement":');
    expect(licenseFiles.some((fileName) => fileName.startsWith('license-state.json.corrupt.'))).toBe(true);
  });

  it('retries transient state read failures before marking license state corrupt', async () => {
    const service = await import('@electron/services/license/service');

    const { request } = await service.exportActivationRequest();
    const entitlementWithoutSignature = {
      schemaVersion: 1,
      product: 'deep-ai-worker',
      source: 'admin_trial',
      entitlementId: 'ent_transient_state_read',
      activationId: 'act_transient_state_read',
      deviceNo: request.deviceNo,
      deviceFingerprint: request.deviceFingerprint,
      plan: 'enterprise',
      features: { core: true },
      validFrom: '2026-01-01T00:00:00.000Z',
      expiresAt: '2099-01-01T00:00:00.000Z',
      requestNonce: request.requestNonce,
    };
    const filePath = join(testRoot.dir, 'transient-read-license.json');
    await writeEntitlementFixture(filePath, signTestEntitlement(entitlementWithoutSignature));
    await service.importEntitlement(filePath);

    const validState = await readFile(licenseFilePath('license-state.json'), 'utf8');
    await writeFile(licenseFilePath('license-state.json'), '{"entitlement":', 'utf8');
    const restoreTimer = setTimeout(() => {
      void writeFile(licenseFilePath('license-state.json'), validState, 'utf8');
    }, 10);

    try {
      const state = await service.getLicenseStatus();
      const licenseFiles = await readdir(licenseDirPath());

      expect(state.status).toBe('active');
      expect(licenseFiles.some((fileName) => fileName.startsWith('license-state.json.corrupt.'))).toBe(false);
    } finally {
      clearTimeout(restoreTimer);
    }
  });

  it('does not silently regenerate identity when identity json is corrupt', async () => {
    const service = await import('@electron/services/license/service');

    const before = await service.getDeviceIdentity();
    await writeFile(licenseFilePath('license-identity.json'), '{"installId":', 'utf8');

    const state = await service.getLicenseStatus();
    const licenseFiles = await readdir(licenseDirPath());

    expect(before.deviceNo).toMatch(/^DAW-SW-/);
    expect(state.status).toBe('not_activated');
    expect(state.deviceNo).toBeUndefined();
    expect(state.message).toContain('设备身份');
    await expect(service.getDeviceIdentity()).rejects.toThrow('本地设备身份文件损坏');
    expect(await readFile(licenseFilePath('license-identity.json'), 'utf8')).toBe('{"installId":');
    expect(licenseFiles.some((fileName) => fileName.startsWith('license-identity.json.corrupt.'))).toBe(true);
  });

  it('rejects an entitlement with an invalid signature', async () => {
    const service = await import('@electron/services/license/service');

    const { request } = await service.exportActivationRequest();
    const filePath = join(testRoot.dir, 'bad-license.json');
    await writeEntitlementFixture(filePath, {
      schemaVersion: 1,
      product: 'deep-ai-worker',
      source: 'admin_trial',
      entitlementId: 'ent_1',
      activationId: 'act_1',
      deviceNo: request.deviceNo,
      deviceFingerprint: request.deviceFingerprint,
      plan: 'enterprise',
      features: { core: true },
      validFrom: '2026-01-01T00:00:00.000Z',
      expiresAt: '2099-01-01T00:00:00.000Z',
      requestNonce: request.requestNonce,
      signatureAlgorithm: 'ed25519',
      signature: 'bad',
    });

    const state = await service.importEntitlement(filePath);

    expect(state.status).toBe('signature_invalid');
  });

  it('rejects entitlements without the ed25519 signature algorithm marker', async () => {
    const service = await import('@electron/services/license/service');

    const { request } = await service.exportActivationRequest();
    const signed = signTestEntitlement({
      schemaVersion: 1,
      product: 'deep-ai-worker',
      source: 'admin_trial',
      entitlementId: 'ent_missing_algorithm',
      activationId: 'act_missing_algorithm',
      deviceNo: request.deviceNo,
      deviceFingerprint: request.deviceFingerprint,
      plan: 'enterprise',
      features: { core: true },
      validFrom: '2026-01-01T00:00:00.000Z',
      expiresAt: '2099-01-01T00:00:00.000Z',
      requestNonce: request.requestNonce,
    });
    const { signatureAlgorithm: _signatureAlgorithm, ...missingAlgorithm } = signed;
    const filePath = join(testRoot.dir, 'missing-algorithm.dawlicense');
    await writeEntitlementFixture(filePath, missingAlgorithm);

    const state = await service.importEntitlement(filePath);

    expect(state.status).toBe('signature_invalid');
  });

  it('rejects legacy HMAC-style hex signatures', async () => {
    const service = await import('@electron/services/license/service');

    const { request } = await service.exportActivationRequest();
    const filePath = join(testRoot.dir, 'legacy-hmac.dawlicense');
    await writeEntitlementFixture(filePath, {
      schemaVersion: 1,
      product: 'deep-ai-worker',
      source: 'admin_trial',
      entitlementId: 'ent_legacy_hmac',
      activationId: 'act_legacy_hmac',
      deviceNo: request.deviceNo,
      deviceFingerprint: request.deviceFingerprint,
      plan: 'enterprise',
      features: { core: true },
      validFrom: '2026-01-01T00:00:00.000Z',
      expiresAt: '2099-01-01T00:00:00.000Z',
      requestNonce: request.requestNonce,
      signatureAlgorithm: 'ed25519',
      signature: 'a'.repeat(64),
    });

    const state = await service.importEntitlement(filePath);

    expect(state.status).toBe('signature_invalid');
  });

  it('rejects payload mutations after signing', async () => {
    const service = await import('@electron/services/license/service');

    const { request } = await service.exportActivationRequest();
    const signed = signTestEntitlement({
      schemaVersion: 1,
      product: 'deep-ai-worker',
      source: 'admin_trial',
      entitlementId: 'ent_tampered_signature',
      activationId: 'act_tampered_signature',
      deviceNo: request.deviceNo,
      deviceFingerprint: request.deviceFingerprint,
      plan: 'enterprise',
      features: { core: true },
      validFrom: '2026-01-01T00:00:00.000Z',
      expiresAt: '2099-01-01T00:00:00.000Z',
      requestNonce: request.requestNonce,
    });
    const filePath = join(testRoot.dir, 'tampered-signature.dawlicense');
    await writeEntitlementFixture(filePath, {
      ...signed,
      plan: 'enterprise-plus',
    });

    const state = await service.importEntitlement(filePath);

    expect(state.status).toBe('signature_invalid');
  });

  it('rejects entitlement files without the DAW-ENTITLEMENT-v1 envelope header', async () => {
    const service = await import('@electron/services/license/service');

    const { request } = await service.exportActivationRequest();
    const signed = signTestEntitlement({
      schemaVersion: 1,
      product: 'deep-ai-worker',
      source: 'admin_trial',
      entitlementId: 'ent_bad_header',
      activationId: 'act_bad_header',
      deviceNo: request.deviceNo,
      deviceFingerprint: request.deviceFingerprint,
      plan: 'enterprise',
      features: { core: true },
      validFrom: '2026-01-01T00:00:00.000Z',
      expiresAt: '2099-01-01T00:00:00.000Z',
      requestNonce: request.requestNonce,
    });
    const filePath = join(testRoot.dir, 'bad-header.dawlicense');
    const body = Buffer.from(JSON.stringify(signed), 'utf8').toString('base64');
    await writeFile(filePath, `DAW-ENTITLEMENT-v0\n${body}\n`, 'utf8');

    const state = await service.importEntitlement(filePath);

    expect(state.status).toBe('signature_invalid');
  });

  it('rejects device and nonce mismatches', async () => {
    const service = await import('@electron/services/license/service');

    const { request } = await service.exportActivationRequest();
    const entitlementWithoutSignature = {
      schemaVersion: 1,
      product: 'deep-ai-worker',
      source: 'admin_trial',
      entitlementId: 'ent_1',
      activationId: 'act_1',
      deviceNo: 'DAW-SW-OTHER',
      deviceFingerprint: request.deviceFingerprint,
      plan: 'enterprise',
      features: { core: true },
      validFrom: '2026-01-01T00:00:00.000Z',
      expiresAt: '2099-01-01T00:00:00.000Z',
      requestNonce: request.requestNonce,
    };
    const filePath = join(testRoot.dir, 'mismatch-license.json');
    await writeEntitlementFixture(filePath, signTestEntitlement(entitlementWithoutSignature));

    const state = await service.importEntitlement(filePath);

    expect(state.status).toBe('device_mismatch');
  });

  it('rejects fingerprint mismatches', async () => {
    const service = await import('@electron/services/license/service');

    const { request } = await service.exportActivationRequest();
    const entitlementWithoutSignature = {
      schemaVersion: 1,
      product: 'deep-ai-worker',
      source: 'admin_trial',
      entitlementId: 'ent_1',
      activationId: 'act_1',
      deviceNo: request.deviceNo,
      deviceFingerprint: 'different-fingerprint',
      plan: 'enterprise',
      features: { core: true },
      validFrom: '2026-01-01T00:00:00.000Z',
      expiresAt: '2099-01-01T00:00:00.000Z',
      requestNonce: request.requestNonce,
    };
    const filePath = join(testRoot.dir, 'fingerprint-mismatch-license.json');
    await writeEntitlementFixture(filePath, signTestEntitlement(entitlementWithoutSignature));

    const state = await service.importEntitlement(filePath);

    expect(state.status).toBe('device_mismatch');
  });

  it('rejects requestNonce mismatches', async () => {
    const service = await import('@electron/services/license/service');

    const { request } = await service.exportActivationRequest();
    const entitlementWithoutSignature = {
      schemaVersion: 1,
      product: 'deep-ai-worker',
      source: 'admin_trial',
      entitlementId: 'ent_1',
      activationId: 'act_1',
      deviceNo: request.deviceNo,
      deviceFingerprint: request.deviceFingerprint,
      plan: 'enterprise',
      features: { core: true },
      validFrom: '2026-01-01T00:00:00.000Z',
      expiresAt: '2099-01-01T00:00:00.000Z',
      requestNonce: 'different-nonce',
    };
    const filePath = join(testRoot.dir, 'nonce-mismatch-license.json');
    await writeEntitlementFixture(filePath, signTestEntitlement(entitlementWithoutSignature));

    const state = await service.importEntitlement(filePath);

    expect(state.status).toBe('nonce_mismatch');
  });

  it('rejects expired entitlements', async () => {
    const service = await import('@electron/services/license/service');

    const { request } = await service.exportActivationRequest();
    const entitlementWithoutSignature = {
      schemaVersion: 1,
      product: 'deep-ai-worker',
      source: 'admin_trial',
      entitlementId: 'ent_1',
      activationId: 'act_1',
      deviceNo: request.deviceNo,
      deviceFingerprint: request.deviceFingerprint,
      plan: 'enterprise',
      features: { core: true },
      validFrom: '2020-01-01T00:00:00.000Z',
      expiresAt: '2020-02-01T00:00:00.000Z',
      requestNonce: request.requestNonce,
    };
    const filePath = join(testRoot.dir, 'expired-license.json');
    await writeEntitlementFixture(filePath, signTestEntitlement(entitlementWithoutSignature));

    const state = await service.importEntitlement(filePath);

    expect(state.status).toBe('expired');
  });

  it('returns not_activated and empty features before any entitlement is imported', async () => {
    const service = await import('@electron/services/license/service');

    const state = await service.getLicenseStatus();

    expect(state.status).toBe('not_activated');
    expect(state.features).toEqual({});
    expect(typeof state.deviceNo).toBe('string');
    expect(state.message).toBeTruthy();

    const features = await service.getLicenseFeatures();
    expect(features).toEqual({});
  });

  it('allows first-time import without a previous activation request (admin reissue)', async () => {
    const service = await import('@electron/services/license/service');

    const identity = await service.getDeviceIdentity();
    const deviceFingerprint = await service.getDeviceFingerprint();

    const entitlementWithoutSignature = {
      schemaVersion: 1,
      product: 'deep-ai-worker',
      source: 'admin_manual',
      entitlementId: 'ent_first',
      activationId: 'act_first',
      deviceNo: identity.deviceNo,
      deviceFingerprint,
      plan: 'enterprise',
      features: { core: true, automation: true, maxProjects: 10 },
      validFrom: '2026-01-01T00:00:00.000Z',
      expiresAt: '2099-01-01T00:00:00.000Z',
      requestNonce: 'nonce_from_admin',
    };
    const filePath = join(testRoot.dir, 'first-import.json');
    await writeEntitlementFixture(filePath, signTestEntitlement(entitlementWithoutSignature));

    const state = await service.importEntitlement(filePath);

    expect(state.status).toBe('active');
    expect(state.features.maxProjects).toBe(10);
    expect(state.source).toBe('admin_manual');
  });

  it('injects features into status only when entitlement is active', async () => {
    const service = await import('@electron/services/license/service');

    const { request } = await service.exportActivationRequest();
    const entitlementWithoutSignature = {
      schemaVersion: 1,
      product: 'deep-ai-worker',
      source: 'admin_trial',
      entitlementId: 'ent_features',
      activationId: 'act_features',
      deviceNo: request.deviceNo,
      deviceFingerprint: request.deviceFingerprint,
      plan: 'enterprise',
      features: { core: true, aiChat: true, mcpTools: false, maxProjects: 5 },
      validFrom: '2026-01-01T00:00:00.000Z',
      expiresAt: '2099-01-01T00:00:00.000Z',
      requestNonce: request.requestNonce,
    };
    const filePath = join(testRoot.dir, 'features-license.json');
    await writeEntitlementFixture(filePath, signTestEntitlement(entitlementWithoutSignature));

    const importedState = await service.importEntitlement(filePath);
    expect(importedState.status).toBe('active');

    const features = await service.getLicenseFeatures();
    expect(features.core).toBe(true);
    expect(features.aiChat).toBe(true);
    expect(features.mcpTools).toBe(false);
    expect(features.maxProjects).toBe(5);
  });

  it('does not update lastVerifiedAt during read-only status checks', async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2026-06-01T00:00:00.000Z'));
      const service = await import('@electron/services/license/service');

      const { request } = await service.exportActivationRequest();
      const entitlementWithoutSignature = {
        schemaVersion: 1,
        product: 'deep-ai-worker',
        source: 'admin_trial',
        entitlementId: 'ent_readonly_status',
        activationId: 'act_readonly_status',
        deviceNo: request.deviceNo,
        deviceFingerprint: request.deviceFingerprint,
        plan: 'enterprise',
        features: { core: true },
        validFrom: '2026-01-01T00:00:00.000Z',
        expiresAt: '2099-01-01T00:00:00.000Z',
        requestNonce: request.requestNonce,
      };
      const filePath = join(testRoot.dir, 'readonly-status-license.json');
      await writeEntitlementFixture(filePath, signTestEntitlement(entitlementWithoutSignature));
      await service.importEntitlement(filePath);
      const before = await readJsonFixture<{ lastVerifiedAt?: string }>(licenseFilePath('license-state.json'));

      vi.setSystemTime(new Date('2026-06-03T00:00:00.000Z'));
      const state = await service.getLicenseStatus();
      const after = await readJsonFixture<{ lastVerifiedAt?: string }>(licenseFilePath('license-state.json'));

      expect(state.status).toBe('active');
      expect(after.lastVerifiedAt).toBe(before.lastVerifiedAt);
    } finally {
      vi.useRealTimers();
    }
  });

  it('updates lastVerifiedAt only when watchdog touch is stale', async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2026-06-01T00:00:00.000Z'));
      const service = await import('@electron/services/license/service');

      const { request } = await service.exportActivationRequest();
      const entitlementWithoutSignature = {
        schemaVersion: 1,
        product: 'deep-ai-worker',
        source: 'admin_trial',
        entitlementId: 'ent_watchdog_touch',
        activationId: 'act_watchdog_touch',
        deviceNo: request.deviceNo,
        deviceFingerprint: request.deviceFingerprint,
        plan: 'enterprise',
        features: { core: true },
        validFrom: '2026-01-01T00:00:00.000Z',
        expiresAt: '2099-01-01T00:00:00.000Z',
        requestNonce: request.requestNonce,
      };
      const filePath = join(testRoot.dir, 'watchdog-touch-license.json');
      await writeEntitlementFixture(filePath, signTestEntitlement(entitlementWithoutSignature));
      await service.importEntitlement(filePath);
      const initial = await readJsonFixture<{ lastVerifiedAt?: string }>(licenseFilePath('license-state.json'));

      vi.setSystemTime(new Date('2026-06-01T12:00:00.000Z'));
      await service.getLicenseStatus({ updateLastVerifiedAt: true });
      const withinThreshold = await readJsonFixture<{ lastVerifiedAt?: string }>(
        licenseFilePath('license-state.json'),
      );
      expect(withinThreshold.lastVerifiedAt).toBe(initial.lastVerifiedAt);

      vi.setSystemTime(new Date('2026-06-02T00:00:01.000Z'));
      await service.getLicenseStatus({ updateLastVerifiedAt: true });
      const stale = await readJsonFixture<{ lastVerifiedAt?: string }>(licenseFilePath('license-state.json'));

      expect(stale.lastVerifiedAt).toBe('2026-06-02T00:00:01.000Z');
    } finally {
      vi.useRealTimers();
    }
  });

  it('detects tampered stored payload hash and clears entitlement', async () => {
    const service = await import('@electron/services/license/service');
    const { chmod, readFile, writeFile } = await import('node:fs/promises');
    const { join: joinPath } = await import('node:path');

    const { request } = await service.exportActivationRequest();
    const entitlementWithoutSignature = {
      schemaVersion: 1,
      product: 'deep-ai-worker',
      source: 'admin_trial',
      entitlementId: 'ent_tamper',
      activationId: 'act_tamper',
      deviceNo: request.deviceNo,
      deviceFingerprint: request.deviceFingerprint,
      plan: 'enterprise',
      features: { core: true },
      validFrom: '2026-01-01T00:00:00.000Z',
      expiresAt: '2099-01-01T00:00:00.000Z',
      requestNonce: request.requestNonce,
    };
    const entitlement = signTestEntitlement(entitlementWithoutSignature);
    const filePath = join(testRoot.dir, 'tamper-license.json');
    await writeEntitlementFixture(filePath, entitlement);
    await service.importEntitlement(filePath);

    const storePath = joinPath(testRoot.dir, 'license', 'license-state.json');
    const store = JSON.parse(await readFile(storePath, 'utf8')) as {
      entitlement: { expiresAt: string };
    };
    store.entitlement.expiresAt = '2099-12-31T00:00:00.000Z';
    await chmod(storePath, 0o644);
    await writeFile(storePath, JSON.stringify(store, null, 2), 'utf8');

    const state = await service.getLicenseStatus();
    expect(state.status).toBe('signature_invalid');
    expect((await service.getLicenseStatus()).status).toBe('not_activated');
  });

  it('returns clock_tampered when system time rolls back', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-06-01T12:00:00.000Z'));

    const service = await import('@electron/services/license/service');

    const { request } = await service.exportActivationRequest();
    const entitlementWithoutSignature = {
      schemaVersion: 1,
      product: 'deep-ai-worker',
      source: 'admin_trial',
      entitlementId: 'ent_clock',
      activationId: 'act_clock',
      deviceNo: request.deviceNo,
      deviceFingerprint: request.deviceFingerprint,
      plan: 'enterprise',
      features: { core: true },
      validFrom: '2026-01-01T00:00:00.000Z',
      expiresAt: '2099-01-01T00:00:00.000Z',
      requestNonce: request.requestNonce,
    };
    const filePath = join(testRoot.dir, 'clock-license.json');
    await writeEntitlementFixture(filePath, signTestEntitlement(entitlementWithoutSignature));
    await service.importEntitlement(filePath);
    expect((await service.getLicenseStatus()).status).toBe('active');

    vi.setSystemTime(new Date('2026-05-01T12:00:00.000Z'));
    const state = await service.getLicenseStatus();
    expect(state.status).toBe('clock_tampered');
    vi.useRealTimers();
  });

  it('returns revoked when entitlement id is in revocation cache', async () => {
    const service = await import('@electron/services/license/service');
    const { mkdir, writeFile } = await import('node:fs/promises');
    const { join: joinPath } = await import('node:path');

    const { request } = await service.exportActivationRequest();
    const entitlementWithoutSignature = {
      schemaVersion: 1,
      product: 'deep-ai-worker',
      source: 'admin_trial',
      entitlementId: 'ent_revoked_001',
      activationId: 'act_revoked',
      deviceNo: request.deviceNo,
      deviceFingerprint: request.deviceFingerprint,
      plan: 'enterprise',
      features: { core: true },
      validFrom: '2026-01-01T00:00:00.000Z',
      expiresAt: '2099-01-01T00:00:00.000Z',
      requestNonce: request.requestNonce,
    };
    const filePath = join(testRoot.dir, 'revoke-license.json');
    await writeEntitlementFixture(filePath, signTestEntitlement(entitlementWithoutSignature));
    await service.importEntitlement(filePath);

    await mkdir(joinPath(testRoot.dir, 'license'), { recursive: true });
    await writeFile(
      joinPath(testRoot.dir, 'license', 'revocation-cache.json'),
      JSON.stringify({ updatedAt: new Date().toISOString(), revokedEntitlementIds: ['ent_revoked_001'] }),
      'utf8',
    );

    const state = await service.getLicenseStatus();
    expect(state.status).toBe('revoked');
    expect((await service.getLicenseStatus()).status).toBe('not_activated');
  });

  it('clears entitlement so status returns to not_activated', async () => {
    const service = await import('@electron/services/license/service');

    const { request } = await service.exportActivationRequest();
    const entitlementWithoutSignature = {
      schemaVersion: 1,
      product: 'deep-ai-worker',
      source: 'admin_trial',
      entitlementId: 'ent_clear',
      activationId: 'act_clear',
      deviceNo: request.deviceNo,
      deviceFingerprint: request.deviceFingerprint,
      plan: 'enterprise',
      features: { core: true },
      validFrom: '2026-01-01T00:00:00.000Z',
      expiresAt: '2099-01-01T00:00:00.000Z',
      requestNonce: request.requestNonce,
    };
    const filePath = join(testRoot.dir, 'clear-license.json');
    await writeEntitlementFixture(filePath, signTestEntitlement(entitlementWithoutSignature));

    await service.importEntitlement(filePath);
    expect((await service.getLicenseStatus()).status).toBe('active');

    const cleared = await service.clearEntitlement();
    expect(cleared.status).toBe('not_activated');
    expect(cleared.features).toEqual({});
  });
});

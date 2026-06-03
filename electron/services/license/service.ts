import { app } from 'electron';
import { chmod, copyFile } from 'node:fs/promises';
import { mkdir, readFile, writeFile, appendFile, rename, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { hostname, platform } from 'node:os';
import { join } from 'node:path';
import { machineIdSync } from 'node-machine-id';
import type { ActivationRequestPayload, EntitlementPayload, LicenseViewState } from '../../../shared/license';
import { createId, entitlementPayloadHash, sha256, verifyPayloadSignature } from './crypto';
import { decodeEntitlementFile, encodeActivationRequestFile } from './license-file';
import { isEntitlementRevoked, readRevokedEntitlementIds } from './revocation';

type ActivationRequestRecord = {
  requestNonce: string;
  requestHash: string;
  createdAt: string;
};

type LicenseIdentityStore = {
  schemaVersion: 1;
  installId: string;
  deviceNo: string;
  createdAt: string;
};

type LicenseStateStore = {
  schemaVersion: 1;
  lastActivationRequest?: ActivationRequestRecord;
  recentActivationNonces?: string[];
  entitlement?: EntitlementPayload;
  /** 入库时的载荷哈希，用于检测本地篡改 */
  storedPayloadHash?: string;
  /** 上次验签通过时的单调时钟（ISO） */
  lastVerifiedAt?: string;
};

type LegacyLicenseStore = Partial<LicenseStateStore> & {
  installId?: unknown;
  deviceNo?: unknown;
};

type DeviceIdentity = {
  deviceNo: string;
  asinCode?: string;
  installId: string;
  deviceCertificate?: string;
};

type ReadStateResult = {
  state: LicenseStateStore;
  corrupt: boolean;
};

type GetLicenseStatusOptions = {
  updateLastVerifiedAt?: boolean;
};

const PRODUCT = 'deep-ai-worker';
const MAX_REMEMBERED_NONCES = 5;
/** 系统时间回拨超过该阈值则视为异常 */
const CLOCK_ROLLBACK_TOLERANCE_MS = 5 * 60 * 1000;
const LAST_VERIFIED_TOUCH_INTERVAL_MS = 24 * 60 * 60 * 1000;
const LICENSE_STATE_READ_RETRY_DELAYS_MS = [30, 100, 250] as const;

function licenseDir(): string {
  return join(app.getPath('userData'), 'license');
}

function identityPath(): string {
  return join(licenseDir(), 'license-identity.json');
}

function statePath(): string {
  return join(licenseDir(), 'license-state.json');
}

function auditLogPath(): string {
  return join(licenseDir(), 'audit.log');
}

async function appendAudit(event: string, detail: Record<string, unknown>): Promise<void> {
  try {
    await mkdir(licenseDir(), { recursive: true });
    const line = JSON.stringify({ at: new Date().toISOString(), event, ...detail });
    await appendFile(auditLogPath(), `${line}\n`, 'utf8');
  } catch {
    // 审计失败不影响主流程
  }
}

class LicenseIdentityUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'LicenseIdentityUnavailableError';
  }
}

function createSoftwareDeviceNo(): string {
  return `DAW-SW-${createId('dev').slice(4, 16).toUpperCase()}`;
}

function createIdentity(): LicenseIdentityStore {
  return {
    schemaVersion: 1,
    installId: createId('install'),
    deviceNo: createSoftwareDeviceNo(),
    createdAt: new Date().toISOString(),
  };
}

function createEmptyState(): LicenseStateStore {
  return {
    schemaVersion: 1,
    recentActivationNonces: [],
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function sanitizeState(raw: unknown): LicenseStateStore {
  if (!isRecord(raw)) {
    return createEmptyState();
  }

  const state = createEmptyState();
  if (isRecord(raw.lastActivationRequest)
    && typeof raw.lastActivationRequest.requestNonce === 'string'
    && typeof raw.lastActivationRequest.requestHash === 'string'
    && typeof raw.lastActivationRequest.createdAt === 'string') {
    state.lastActivationRequest = {
      requestNonce: raw.lastActivationRequest.requestNonce,
      requestHash: raw.lastActivationRequest.requestHash,
      createdAt: raw.lastActivationRequest.createdAt,
    };
  }
  if (Array.isArray(raw.recentActivationNonces)) {
    state.recentActivationNonces = raw.recentActivationNonces
      .filter((nonce): nonce is string => typeof nonce === 'string')
      .slice(0, MAX_REMEMBERED_NONCES);
  }
  if (isRecord(raw.entitlement)) {
    state.entitlement = raw.entitlement as EntitlementPayload;
  }
  if (typeof raw.storedPayloadHash === 'string') {
    state.storedPayloadHash = raw.storedPayloadHash;
  }
  if (typeof raw.lastVerifiedAt === 'string') {
    state.lastVerifiedAt = raw.lastVerifiedAt;
  }
  return state;
}

function sanitizeIdentity(raw: unknown): LicenseIdentityStore | null {
  if (!isRecord(raw) || typeof raw.installId !== 'string' || typeof raw.deviceNo !== 'string') {
    return null;
  }
  return {
    schemaVersion: 1,
    installId: raw.installId,
    deviceNo: raw.deviceNo,
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : new Date().toISOString(),
  };
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

async function readJsonFileWithRetry(path: string): Promise<unknown> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return JSON.parse(await readFile(path, 'utf8'));
    } catch (error) {
      const retryDelay = LICENSE_STATE_READ_RETRY_DELAYS_MS[attempt];
      if (retryDelay === undefined) {
        throw error;
      }
      await delay(retryDelay);
    }
  }
}

async function writeJsonAtomic(path: string, value: unknown): Promise<void> {
  await mkdir(licenseDir(), { recursive: true });
  const tmpPath = `${path}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  try {
    if (existsSync(path)) {
      await chmod(path, 0o644);
    }
  } catch {
    // Windows 部分环境 chmod 无效，忽略
  }
  try {
    await writeFile(tmpPath, JSON.stringify(value, null, 2), 'utf8');
    await rename(tmpPath, path);
    if (process.env.CLAWX_LICENSE_STATE_READONLY === '1') {
      try {
        await chmod(path, 0o444);
      } catch {
        // Windows 部分环境 chmod 无效，忽略
      }
    }
  } catch (error) {
    try {
      await rm(tmpPath, { force: true });
    } catch {
      // 临时文件清理失败不覆盖原始错误
    }
    throw error;
  }
}

async function backupCorruptFile(path: string, event: string): Promise<void> {
  if (!existsSync(path)) {
    return;
  }
  const suffix = new Date().toISOString().replace(/[:.]/g, '-');
  try {
    await copyFile(path, `${path}.corrupt.${suffix}`);
  } catch (error) {
    await appendAudit(`${event}.backup_failed`, {
      message: error instanceof Error ? error.message : String(error),
    });
  }
}

async function writeIdentity(identity: LicenseIdentityStore): Promise<void> {
  await writeJsonAtomic(identityPath(), identity);
}

async function writeState(state: LicenseStateStore): Promise<void> {
  await writeJsonAtomic(statePath(), sanitizeState(state));
}

async function readLegacyIdentityFromState(): Promise<LicenseIdentityStore | null> {
  if (!existsSync(statePath())) {
    return null;
  }
  try {
    const raw = await readJsonFileWithRetry(statePath()) as LegacyLicenseStore;
    if (typeof raw.installId !== 'string' || typeof raw.deviceNo !== 'string') {
      return null;
    }
    return {
      schemaVersion: 1,
      installId: raw.installId,
      deviceNo: raw.deviceNo,
      createdAt: new Date().toISOString(),
    };
  } catch (error) {
    await appendAudit('state.corrupt', {
      phase: 'identity_migration',
      attempts: LICENSE_STATE_READ_RETRY_DELAYS_MS.length + 1,
      message: error instanceof Error ? error.message : String(error),
    });
    await backupCorruptFile(statePath(), 'state.corrupt');
    throw new LicenseIdentityUnavailableError('本地授权状态文件损坏，无法恢复旧设备身份');
  }
}

async function readIdentity(): Promise<LicenseIdentityStore> {
  await mkdir(licenseDir(), { recursive: true });
  if (existsSync(identityPath())) {
    try {
      const identity = sanitizeIdentity(JSON.parse(await readFile(identityPath(), 'utf8')));
      if (!identity) {
        throw new Error('identity payload is invalid');
      }
      return identity;
    } catch (error) {
      await appendAudit('identity.corrupt', {
        message: error instanceof Error ? error.message : String(error),
      });
      await backupCorruptFile(identityPath(), 'identity.corrupt');
      throw new LicenseIdentityUnavailableError('本地设备身份文件损坏，请联系支持恢复设备编码');
    }
  }

  const legacyIdentity = await readLegacyIdentityFromState();
  if (legacyIdentity) {
    await writeIdentity(legacyIdentity);
    await appendAudit('identity.migrated', {});
    return legacyIdentity;
  }

  if (existsSync(statePath())) {
    await appendAudit('identity.missing', { reason: 'state_without_identity' });
    throw new LicenseIdentityUnavailableError('本地设备身份文件缺失，且授权状态中没有可迁移的设备身份');
  }

  const identity = createIdentity();
  await writeIdentity(identity);
  return identity;
}

async function readState(): Promise<ReadStateResult> {
  await mkdir(licenseDir(), { recursive: true });
  if (!existsSync(statePath())) {
    return { state: createEmptyState(), corrupt: false };
  }
  try {
    return {
      state: sanitizeState(await readJsonFileWithRetry(statePath())),
      corrupt: false,
    };
  } catch (error) {
    await appendAudit('state.corrupt', {
      attempts: LICENSE_STATE_READ_RETRY_DELAYS_MS.length + 1,
      message: error instanceof Error ? error.message : String(error),
    });
    await backupCorruptFile(statePath(), 'state.corrupt');
    return { state: createEmptyState(), corrupt: true };
  }
}

async function readDeviceIdentityForStatus(): Promise<DeviceIdentity | undefined> {
  try {
    return await getDeviceIdentity();
  } catch (error) {
    if (!(error instanceof LicenseIdentityUnavailableError)) {
      throw error;
    }
    await appendAudit('identity.unavailable', { message: error.message });
    return undefined;
  }
}

function identityUnavailableState(): LicenseViewState {
  return {
    status: 'not_activated',
    features: {},
    message: '本地设备身份文件损坏或缺失，设备编码不会自动重建，请联系支持恢复。',
  };
}

async function touchLastVerifiedAtIfStale(store: LicenseStateStore): Promise<void> {
  const now = Date.now();
  const lastVerifiedMs = store.lastVerifiedAt ? new Date(store.lastVerifiedAt).getTime() : NaN;
  if (!Number.isNaN(lastVerifiedMs) && now - lastVerifiedMs < LAST_VERIFIED_TOUCH_INTERVAL_MS) {
    return;
  }
  await writeState({
    ...store,
    lastVerifiedAt: new Date(now).toISOString(),
  });
}

async function clearStoredEntitlement(reason: string): Promise<void> {
  const { state: store } = await readState();
  if (!store.entitlement) {
    return;
  }
  store.entitlement = undefined;
  store.storedPayloadHash = undefined;
  store.lastVerifiedAt = undefined;
  await writeState(store);
  await appendAudit('entitlement.cleared', { reason });
}

export async function getDeviceIdentity(): Promise<DeviceIdentity> {
  const store = await readIdentity();
  const asinCode = process.env.DEEP_AI_WORKER_ASIN || undefined;
  return {
    deviceNo: asinCode || store.deviceNo,
    asinCode,
    installId: store.installId,
    deviceCertificate: process.env.DEEP_AI_WORKER_DEVICE_CERTIFICATE || undefined,
  };
}

function createDeviceFingerprint(identity: DeviceIdentity): string {
  const machine = machineIdSync(true);
  return sha256(`${machine}:${identity.installId}:deep-ai-worker`);
}

export async function getDeviceFingerprint(): Promise<string> {
  const identity = await getDeviceIdentity();
  return createDeviceFingerprint(identity);
}

export async function exportActivationRequest(outputPath?: string): Promise<{ filePath: string; request: ActivationRequestPayload }> {
  const identity = await getDeviceIdentity();
  const deviceFingerprint = createDeviceFingerprint(identity);
  const request: ActivationRequestPayload = {
    schemaVersion: 1,
    requestType: 'activation',
    product: PRODUCT,
    deviceNo: identity.deviceNo,
    asinCode: identity.asinCode,
    deviceFingerprint,
    deviceName: hostname(),
    installIdHash: sha256(identity.installId),
    appVersion: app.getVersion(),
    platform: platform(),
    requestNonce: createId('nonce'),
    createdAt: new Date().toISOString(),
    deviceCertificate: identity.deviceCertificate,
  };
  const filePath = outputPath || join(app.getPath('documents'), `deep-ai-worker-activation-${request.deviceNo}.dawrequest`);
  await writeFile(filePath, encodeActivationRequestFile(request), 'utf8');
  const { state: store } = await readState();
  store.lastActivationRequest = {
    requestNonce: request.requestNonce,
    requestHash: sha256(JSON.stringify(request)),
    createdAt: request.createdAt,
  };
  const recent = store.recentActivationNonces ?? [];
  if (!recent.includes(request.requestNonce)) {
    recent.unshift(request.requestNonce);
  }
  store.recentActivationNonces = recent.slice(0, MAX_REMEMBERED_NONCES);
  await writeState(store);
  return { filePath, request };
}

export async function importEntitlement(filePath: string): Promise<LicenseViewState> {
  const raw = await readFile(filePath, 'utf8');
  let payload: EntitlementPayload;
  try {
    payload = decodeEntitlementFile(raw) as EntitlementPayload;
  } catch {
    const identity = await readDeviceIdentityForStatus();
    const state: LicenseViewState = {
      status: 'signature_invalid',
      deviceNo: identity?.deviceNo,
      asinCode: identity?.asinCode,
      features: {},
      message: '授权文件格式无效',
    };
    await appendAudit('import.failed', { status: state.status, filePath });
    return state;
  }
  let state: LicenseViewState;
  try {
    state = await verifyEntitlement(payload, { allowUnknownNonce: true, checkStoredHash: false });
  } catch (error) {
    if (!(error instanceof LicenseIdentityUnavailableError)) {
      throw error;
    }
    state = identityUnavailableState();
  }
  if (state.status !== 'active') {
    await appendAudit('import.failed', { status: state.status, filePath });
    return state;
  }
  const { state: store } = await readState();
  store.entitlement = payload;
  store.storedPayloadHash = entitlementPayloadHash(payload);
  store.lastVerifiedAt = new Date().toISOString();
  if (payload.requestNonce) {
    const recent = store.recentActivationNonces ?? [];
    if (!recent.includes(payload.requestNonce)) {
      recent.unshift(payload.requestNonce);
    }
    store.recentActivationNonces = recent.slice(0, MAX_REMEMBERED_NONCES);
  }
  await writeState(store);
  await appendAudit('import.success', { entitlementId: payload.entitlementId });
  return state;
}

export async function clearEntitlement(): Promise<LicenseViewState> {
  await clearStoredEntitlement('user_clear');
  return getLicenseStatus();
}

export async function getLicenseStatus(options: GetLicenseStatusOptions = {}): Promise<LicenseViewState> {
  const { state: store, corrupt } = await readState();
  const identity = await readDeviceIdentityForStatus();
  if (!identity) {
    return identityUnavailableState();
  }
  if (!store.entitlement) {
    return {
      status: 'not_activated',
      deviceNo: identity.deviceNo,
      asinCode: identity.asinCode,
      features: {},
      message: corrupt
        ? '本地授权状态文件损坏，设备编码已保留，请重新导入授权文件。'
        : '尚未激活，请导入 entitlement 授权文件。',
    };
  }

  const state = await verifyEntitlement(store.entitlement, {
    allowUnknownNonce: false,
    checkStoredHash: true,
    lastVerifiedAt: store.lastVerifiedAt,
    identity,
    store,
  });

  if (
    state.status === 'signature_invalid'
    || state.status === 'clock_tampered'
    || state.status === 'revoked'
  ) {
    await clearStoredEntitlement(state.status);
    return {
      ...state,
      deviceNo: identity.deviceNo,
      asinCode: identity.asinCode,
    };
  }

  if (state.status === 'active' && options.updateLastVerifiedAt) {
    await touchLastVerifiedAtIfStale(store);
  }

  return state;
}

export async function getLicenseFeatures(): Promise<Record<string, boolean | number | string>> {
  const status = await getLicenseStatus();
  return status.status === 'active' ? status.features : {};
}

type VerifyOptions = {
  allowUnknownNonce: boolean;
  checkStoredHash: boolean;
  lastVerifiedAt?: string;
  identity?: DeviceIdentity;
  store?: LicenseStateStore;
};

async function verifyEntitlement(payload: EntitlementPayload, options: VerifyOptions): Promise<LicenseViewState> {
  const identity = options.identity ?? await getDeviceIdentity();
  const deviceFingerprint = createDeviceFingerprint(identity);
  const base = {
    source: payload.source,
    deviceNo: identity.deviceNo,
    asinCode: identity.asinCode,
    plan: payload.plan,
    expiresAt: payload.expiresAt,
    maintenanceUntil: payload.maintenanceUntil,
    features: payload.features ?? {},
  };

  if (options.lastVerifiedAt) {
    const lastVerifiedMs = new Date(options.lastVerifiedAt).getTime();
    if (!Number.isNaN(lastVerifiedMs) && Date.now() + CLOCK_ROLLBACK_TOLERANCE_MS < lastVerifiedMs) {
      return {
        ...base,
        status: 'clock_tampered',
        message: '检测到系统时间异常回拨，授权已暂停，请校正系统时间后刷新授权',
      };
    }
  }

  const revoked = await readRevokedEntitlementIds();
  if (isEntitlementRevoked(payload.entitlementId, revoked)) {
    return { ...base, status: 'revoked', message: '授权已被吊销' };
  }

  if (payload.product !== PRODUCT) {
    return { ...base, status: 'signature_invalid', message: '授权文件产品不匹配' };
  }

  if (options.checkStoredHash) {
    const store = options.store ?? (await readState()).state;
    if (store.storedPayloadHash && store.storedPayloadHash !== entitlementPayloadHash(payload)) {
      return { ...base, status: 'signature_invalid', message: '本地授权数据已被篡改' };
    }
  }

  if (!verifyPayloadSignature(payload)) {
    return { ...base, status: 'signature_invalid', message: '授权文件签名无效' };
  }
  if (payload.deviceNo !== identity.deviceNo) {
    return { ...base, status: 'device_mismatch', message: '授权文件不属于当前设备' };
  }
  if (payload.deviceFingerprint !== deviceFingerprint) {
    return { ...base, status: 'device_mismatch', message: '设备指纹不匹配' };
  }
  const store = options.store ?? (await readState()).state;
  const knownNonces = new Set<string>();
  if (store.lastActivationRequest) knownNonces.add(store.lastActivationRequest.requestNonce);
  (store.recentActivationNonces ?? []).forEach((nonce) => knownNonces.add(nonce));
  if (payload.requestNonce && !knownNonces.has(payload.requestNonce)) {
    const isFirstActivation = knownNonces.size === 0 && !store.entitlement;
    if (!(options.allowUnknownNonce && isFirstActivation)) {
      return { ...base, status: 'nonce_mismatch', message: '授权文件与最近一次申请文件不匹配' };
    }
  }
  if (payload.expiresAt && new Date(payload.expiresAt).getTime() < Date.now()) {
    return { ...base, status: 'expired', message: '授权已过期' };
  }
  if (new Date(payload.validFrom).getTime() > Date.now()) {
    return {
      ...base,
      status: 'not_yet_valid',
      message: `授权将于 ${payload.validFrom} 生效，请调整后台「开始时间」为当前时间后重新签发`,
    };
  }
  return { ...base, status: 'active', message: '已激活' };
}

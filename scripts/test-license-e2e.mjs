/**
 * 官网授权签发冒烟测试（不启动 UI）
 * 模拟：导出申请 → 官网签发 → .dawlicense 落盘，并确认返回 Ed25519 envelope
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pathToFileURL } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const clawxRoot = join(__dirname, '..');
const webRoot = join(clawxRoot, '..', 'Deep AI Worker Web');
const licenseDataDir = await mkdtemp(join(tmpdir(), 'daw-e2e-'));

process.env.LICENSE_DATA_DIR = licenseDataDir;
process.env.DEEP_AI_WORKER_ASIN = '';

const webService = await import(pathToFileURL(join(webRoot, 'src/lib/license/service.ts')).href);
const webFile = await import(pathToFileURL(join(webRoot, 'src/lib/license/license-file.ts')).href);
const webStore = await import(pathToFileURL(join(webRoot, 'src/lib/license/store.ts')).href);

const activationRequest = {
  schemaVersion: 1,
  requestType: 'activation',
  product: 'deep-ai-worker',
  deviceNo: 'DAW-SW-E2E-0001',
  deviceFingerprint: 'fp-e2e-0001',
  deviceName: 'e2e-host',
  installIdHash: 'hash-e2e',
  appVersion: '1.0.0',
  platform: 'win32',
  requestNonce: 'nonce_e2e_001',
  createdAt: new Date().toISOString(),
};

const saved = await webService.saveActivationRequest(activationRequest);
const db = await webStore.readDb();
const admin = db.users.find((u) => u.role === 'admin');
if (!admin) throw new Error('no admin');

const { entitlement } = await webService.issueManualEntitlement({
  requestId: saved.id,
  admin,
  grantType: 'trial',
  customerName: 'E2E Co',
  plan: 'trial',
  maxActivations: 1,
  validFrom: '2026-01-01T00:00:00.000Z',
  expiresAt: '2099-12-31T00:00:00.000Z',
  features: { core: true, aiChat: true },
});

const dawlicense = webFile.encodeEntitlementFile(entitlement.payload);
const roundtrip = webFile.decodeEntitlementFile(dawlicense);
if (roundtrip.signatureAlgorithm !== 'ed25519') {
  console.error('FAIL: website entitlement is not using ed25519 signatures');
  process.exit(1);
}
const signature = Buffer.from(roundtrip.signature || '', 'base64');
if (signature.byteLength !== 64) {
  console.error('FAIL: website entitlement signature is not a 64-byte base64 Ed25519 signature');
  process.exit(1);
}

console.log('PASS: website issue → .dawlicense ed25519 envelope');
console.log('  entitlementId:', entitlement.id);
console.log('  deviceNo:', entitlement.payload.deviceNo);
console.log('  requestNonce:', entitlement.payload.requestNonce);

await rm(licenseDataDir, { recursive: true, force: true });

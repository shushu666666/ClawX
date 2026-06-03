import { createHash, createPublicKey, randomBytes, verify as verifySignature } from 'node:crypto';

const LICENSE_PUBLIC_KEY_PEM = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEALWnSqAoPRPhQmAYojPjXI/0SA/FLFu49CRIaXkjg8mg=
-----END PUBLIC KEY-----`;

export function createId(prefix: string): string {
  return `${prefix}_${randomBytes(12).toString('hex')}`;
}

export function sha256(input: string): string {
  return createHash('sha256').update(input).digest('hex');
}

/** 签名前剔除 undefined，与官网签发及 JSON 落盘字段保持一致 */
export function normalizeForSigning(value: unknown): unknown {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => normalizeForSigning(item));
  }
  const record = value as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(record)) {
    const field = record[key];
    if (field !== undefined) {
      out[key] = normalizeForSigning(field);
    }
  }
  return out;
}

export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item)).join(',')}]`;
  }
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`)
    .join(',')}}`;
}

export function withoutSignature<T extends { signature?: string }>(payload: T): Omit<T, 'signature'> {
  const { signature: _signature, ...rest } = payload;
  return rest;
}

function getLicensePublicKeyPem(): string {
  if (process.env.NODE_ENV === 'test') {
    const testPublicKey = process.env.CLAWX_LICENSE_PUBLIC_KEY_PEM?.trim();
    if (testPublicKey) return testPublicKey;
  }
  return LICENSE_PUBLIC_KEY_PEM;
}

function decodeBase64Signature(signature: string): Buffer | null {
  const normalized = signature.trim();
  if (normalized.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(normalized)) {
    return null;
  }
  try {
    const decoded = Buffer.from(normalized, 'base64');
    return decoded.byteLength === 64 ? decoded : null;
  } catch {
    return null;
  }
}

export function verifyPayloadSignature(payload: { signature?: string; signatureAlgorithm?: string }): boolean {
  if (payload.signatureAlgorithm !== 'ed25519' || typeof payload.signature !== 'string') {
    return false;
  }
  const signature = decodeBase64Signature(payload.signature);
  if (!signature) return false;

  try {
    const publicKey = createPublicKey(getLicensePublicKeyPem());
    const signedPayload = Buffer.from(canonicalJson(normalizeForSigning(withoutSignature(payload))), 'utf8');
    return verifySignature(null, signedPayload, publicKey, signature);
  } catch {
    return false;
  }
}

/** 与官网 payloadHash 一致：对剔除 signature 后的载荷做 canonical JSON 再 sha256 */
export function entitlementPayloadHash(payload: { signature?: string }): string {
  return sha256(canonicalJson(normalizeForSigning(withoutSignature(payload))));
}

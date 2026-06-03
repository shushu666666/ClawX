import { generateKeyPairSync, sign as signPayloadBytes } from 'node:crypto';
import { canonicalJson, normalizeForSigning, withoutSignature } from '@electron/services/license/crypto';

const testLicenseKeys = generateKeyPairSync('ed25519');

export const TEST_LICENSE_PUBLIC_KEY_PEM = String(testLicenseKeys.publicKey.export({
  type: 'spki',
  format: 'pem',
}));

export function installTestLicensePublicKeyEnv(): void {
  process.env.CLAWX_LICENSE_PUBLIC_KEY_PEM = TEST_LICENSE_PUBLIC_KEY_PEM;
}

export function clearTestLicensePublicKeyEnv(): void {
  delete process.env.CLAWX_LICENSE_PUBLIC_KEY_PEM;
}

export function signTestEntitlement<T extends Record<string, unknown>>(
  payload: T,
): T & { signatureAlgorithm: 'ed25519'; signature: string } {
  const unsigned = {
    ...payload,
    signatureAlgorithm: 'ed25519' as const,
  };
  const canonicalPayload = canonicalJson(normalizeForSigning(withoutSignature(unsigned)));
  const signature = signPayloadBytes(null, Buffer.from(canonicalPayload, 'utf8'), testLicenseKeys.privateKey)
    .toString('base64');
  return {
    ...unsigned,
    signature,
  };
}

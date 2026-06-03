export type LicenseStatus =
  | 'active'
  | 'not_activated'
  | 'not_yet_valid'
  | 'expired'
  | 'revoked'
  | 'clock_tampered'
  | 'device_mismatch'
  | 'nonce_mismatch'
  | 'signature_invalid';

export type LicenseSource =
  | 'account_subscription'
  | 'offline_license'
  | 'appliance'
  | 'admin_trial'
  | 'admin_manual';

export type FeatureValue = boolean | number | string;

export type ActivationRequestPayload = {
  schemaVersion: number;
  requestType: 'activation';
  product: 'deep-ai-worker';
  deviceNo: string;
  asinCode?: string;
  deviceFingerprint: string;
  deviceName: string;
  installIdHash: string;
  appVersion: string;
  platform: NodeJS.Platform;
  requestNonce: string;
  createdAt: string;
  deviceCertificate?: string;
};

export type EntitlementPayload = {
  schemaVersion: number;
  product: 'deep-ai-worker';
  source: LicenseSource;
  entitlementId: string;
  manualGrantId?: string;
  activationId: string;
  customerName?: string;
  userId?: string;
  organizationId?: string;
  deviceNo: string;
  asinCode?: string;
  deviceFingerprint: string;
  plan: string;
  features: Record<string, FeatureValue>;
  validFrom: string;
  expiresAt: string | null;
  offlineUntil?: string | null;
  maintenanceUntil?: string | null;
  requestNonce: string;
  signatureAlgorithm: 'ed25519';
  signature: string;
};

export type LicenseViewState = {
  status: LicenseStatus;
  source?: LicenseSource;
  deviceNo?: string;
  asinCode?: string;
  plan?: string;
  expiresAt?: string | null;
  maintenanceUntil?: string | null;
  features: Record<string, FeatureValue>;
  message?: string;
};

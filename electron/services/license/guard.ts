import type { FeatureValue, LicenseViewState } from '../../../shared/license';
import { getLicenseStatus } from './service';

/** E2E / 显式关闭时不做硬门禁 */
export function isLicenseEnforcementEnabled(): boolean {
  if (process.env.CLAWX_E2E === '1') {
    return false;
  }
  if (process.env.LICENSE_ENFORCEMENT === '0') {
    return false;
  }
  return true;
}

export class LicenseGateError extends Error {
  readonly code: string;
  readonly licenseStatus: LicenseViewState;

  constructor(state: LicenseViewState, code = 'license_required') {
    super(state.message || '需要有效授权才能使用此功能');
    this.name = 'LicenseGateError';
    this.code = code;
    this.licenseStatus = state;
  }
}

export function isFeatureEnabled(value: FeatureValue | undefined): boolean {
  if (value === undefined) {
    return false;
  }
  if (typeof value === 'boolean') {
    return value;
  }
  if (typeof value === 'number') {
    return value > 0;
  }
  return String(value).length > 0;
}

/**
 * Main 进程统一授权门禁：未激活或缺少 feature 时抛 LicenseGateError。
 */
export async function assertLicenseActive(requiredFeature?: string): Promise<LicenseViewState> {
  if (!isLicenseEnforcementEnabled()) {
    return {
      status: 'active',
      features: {},
      message: 'license enforcement disabled',
    };
  }

  const state = await getLicenseStatus();
  if (state.status !== 'active') {
    throw new LicenseGateError(state, state.status);
  }

  if (requiredFeature && !isFeatureEnabled(state.features[requiredFeature])) {
    throw new LicenseGateError(
      {
        ...state,
        status: 'not_activated',
        message: `当前授权未包含功能：${requiredFeature}`,
      },
      'feature_disabled',
    );
  }

  return state;
}

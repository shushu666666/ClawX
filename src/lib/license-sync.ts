/** Renderer 内同步授权状态，避免 App 路由守卫仍使用旧的 not_activated */
export const LICENSE_STATUS_EVENT = 'clawx:license-status';

export function publishLicenseStatus(status: string): void {
  if (typeof window === 'undefined') {
    return;
  }
  window.dispatchEvent(
    new CustomEvent(LICENSE_STATUS_EVENT, { detail: { status } }),
  );
}

import type { GatewayManager } from '../../gateway/manager';
import { getSetting } from '../../utils/store';
import { isLicenseEnforcementEnabled } from './guard';
import { getLicenseStatus } from './service';

/**
 * 授权激活后补启 Gateway：应用冷启动时若未激活会跳过 auto-start，导入授权后在此启动。
 */
export async function tryStartGatewayAfterActivation(gatewayManager: GatewayManager): Promise<void> {
  if (!isLicenseEnforcementEnabled()) {
    return;
  }
  const license = await getLicenseStatus();
  if (license.status !== 'active') {
    return;
  }
  const autoStart = await getSetting('gatewayAutoStart');
  if (autoStart === false) {
    return;
  }
  const gatewayStatus = gatewayManager.getStatus();
  if (gatewayStatus.state === 'running' || gatewayStatus.state === 'starting') {
    return;
  }
  await gatewayManager.start();
}

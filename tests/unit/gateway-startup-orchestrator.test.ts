import { describe, expect, it, vi } from 'vitest';
import { runGatewayStartupSequence } from '@electron/gateway/startup-orchestrator';

describe('runGatewayStartupSequence', () => {
  function createHooks(overrides: Partial<Parameters<typeof runGatewayStartupSequence>[0]> = {}): Parameters<typeof runGatewayStartupSequence>[0] {
    return {
      port: 18789,
      shouldWaitForPortFree: false,
      maxStartAttempts: 3,
      resetStartupStderrLines: vi.fn(),
      getStartupStderrLines: () => [],
      assertLifecycle: vi.fn(),
      findExistingGateway: vi.fn().mockResolvedValue(null),
      connect: vi.fn().mockResolvedValue(undefined),
      onConnectedToExistingGateway: vi.fn(),
      waitForPortFree: vi.fn().mockResolvedValue(undefined),
      startProcess: vi.fn().mockResolvedValue(undefined),
      waitForReady: vi.fn().mockResolvedValue(undefined),
      onConnectedToManagedGateway: vi.fn(),
      runDoctorRepair: vi.fn().mockResolvedValue(false),
      onDoctorRepairSuccess: vi.fn(),
      delay: vi.fn().mockResolvedValue(undefined),
      isProcessAlive: () => false,
      killOwnedProcess: vi.fn(),
      hasStartupBackup: vi.fn().mockResolvedValue(false),
      restoreBackup: vi.fn().mockResolvedValue(false),
      ...overrides,
    };
  }

  it('retries a transient connect failure without killing a live owned process', async () => {
    const delay = vi.fn().mockResolvedValue(undefined);
    const killOwnedProcess = vi.fn();
    const connect = vi.fn()
      .mockRejectedValueOnce(new Error('Timed out waiting for connect.challenge from Gateway'))
      .mockResolvedValueOnce(undefined);

    await runGatewayStartupSequence(createHooks({
      port: 18789,
      shouldWaitForPortFree: true,
      maxStartAttempts: 2,
      findExistingGateway: vi.fn()
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({ port: 18789 }),
      connect,
      delay,
      isProcessAlive: () => true,
      killOwnedProcess,
    }));

    expect(killOwnedProcess).not.toHaveBeenCalled();
    expect(delay).toHaveBeenCalledWith(5000);
    expect(connect).toHaveBeenCalledTimes(2);
  });

  it('restores a startup backup and retries once after startup failure', async () => {
    const waitForReady = vi.fn()
      .mockRejectedValueOnce(new Error('Unknown fatal error'))
      .mockResolvedValueOnce(undefined);
    const restoreBackup = vi.fn().mockResolvedValue(true);
    const onConnectedToManagedGateway = vi.fn();

    await runGatewayStartupSequence(createHooks({
      waitForReady,
      hasStartupBackup: vi.fn().mockResolvedValue(true),
      restoreBackup,
      onConnectedToManagedGateway,
    }));

    expect(restoreBackup).toHaveBeenCalledTimes(1);
    expect(waitForReady).toHaveBeenCalledTimes(2);
    expect(onConnectedToManagedGateway).toHaveBeenCalledTimes(1);
  });

  it('falls back to startup backup when doctor repair cannot fix invalid config', async () => {
    const waitForReady = vi.fn()
      .mockRejectedValueOnce(new Error('Gateway process exited before becoming ready (code=1)'))
      .mockResolvedValueOnce(undefined);
    const restoreBackup = vi.fn().mockResolvedValue(true);
    const runDoctorRepair = vi.fn().mockResolvedValue(false);

    await runGatewayStartupSequence(createHooks({
      waitForReady,
      getStartupStderrLines: () => ['Config invalid', 'Run: openclaw doctor --fix'],
      hasStartupBackup: vi.fn().mockResolvedValue(true),
      restoreBackup,
      runDoctorRepair,
    }));

    expect(runDoctorRepair).toHaveBeenCalledTimes(1);
    expect(restoreBackup).toHaveBeenCalledTimes(1);
    expect(waitForReady).toHaveBeenCalledTimes(2);
  });

  it('does not restore the startup backup twice in one startup sequence', async () => {
    const waitForReady = vi.fn().mockRejectedValue(new Error('Unknown fatal error'));
    const restoreBackup = vi.fn().mockResolvedValue(true);

    await expect(runGatewayStartupSequence(createHooks({
      waitForReady,
      hasStartupBackup: vi.fn().mockResolvedValue(true),
      restoreBackup,
    }))).rejects.toThrow('Unknown fatal error');

    expect(restoreBackup).toHaveBeenCalledTimes(1);
    expect(waitForReady).toHaveBeenCalledTimes(2);
  });
});

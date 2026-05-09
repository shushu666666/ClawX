import { act, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { StartupSecurityOverlay } from '@/components/security/StartupSecurityOverlay';

const hostApiFetchMock = vi.fn();

vi.mock('@/lib/host-api', () => ({
  hostApiFetch: (...args: unknown[]) => hostApiFetchMock(...args),
}));

describe('StartupSecurityOverlay', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    hostApiFetchMock.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('shows startup checks and auto closes when all checks pass', async () => {
    hostApiFetchMock.mockResolvedValueOnce({
      success: true,
      ok: true,
      checkedAt: '2026-05-09T00:00:00.000Z',
      checks: [
        { id: 'app-isolation', status: 'pass', message: '应用隔离正常' },
        { id: 'local-connection', status: 'pass', message: '本地连接受保护' },
        { id: 'communication-channel', status: 'pass', message: '通信通道正常' },
        { id: 'external-link-policy', status: 'pass', message: '外部链接受限制' },
        { id: 'file-access', status: 'pass', message: '文件访问正常' },
        { id: 'log-protection', status: 'pass', message: '日志保护已启用' },
      ],
    });

    render(<StartupSecurityOverlay />);

    expect(screen.getByTestId('startup-security-overlay')).toBeVisible();
    expect(screen.getByText('正在启动安全沙箱保护')).toBeVisible();

    await act(async () => {
      await Promise.resolve();
      vi.advanceTimersByTime(3400);
    });

    expect(screen.getByText('本地连接保护')).toBeVisible();

    await act(async () => {
      vi.advanceTimersByTime(10000);
    });

    expect(screen.queryByTestId('startup-security-overlay')).not.toBeInTheDocument();
  });

  it('shows details and stays open when any check is not passing', async () => {
    hostApiFetchMock.mockResolvedValueOnce({
      success: true,
      ok: true,
      checkedAt: '2026-05-09T00:00:00.000Z',
      checks: [
        { id: 'app-isolation', status: 'pass', message: '应用隔离正常' },
        { id: 'local-connection', status: 'pass', message: '本地连接受保护' },
        { id: 'communication-channel', status: 'pass', message: '通信通道正常' },
        { id: 'external-link-policy', status: 'pass', message: '外部链接受限制' },
        { id: 'file-access', status: 'pass', message: '文件访问正常' },
        { id: 'log-protection', status: 'warn', message: '日志保护提醒', detail: '检测到安全覆盖环境变量' },
      ],
    });

    render(<StartupSecurityOverlay />);

    await act(async () => {
      await Promise.resolve();
      vi.advanceTimersByTime(4000);
    });

    expect(screen.getByTestId('startup-security-overlay')).toBeVisible();
    expect(screen.getByText('日志保护提醒')).toBeVisible();
    expect(screen.getByText('检测到安全覆盖环境变量')).toBeVisible();
    expect(screen.getByText('安全沙箱提醒')).toBeVisible();
    expect(screen.queryByText('应用隔离保护')).not.toBeInTheDocument();

    await act(async () => {
      vi.advanceTimersByTime(2000);
    });

    expect(screen.getByTestId('startup-security-overlay')).toBeVisible();
  });
});

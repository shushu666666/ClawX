import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { LicensePage } from '@/pages/License';

const hostApiFetchMock = vi.hoisted(() => vi.fn());
const invokeIpcMock = vi.hoisted(() => vi.fn());

vi.mock('@/lib/host-api', () => ({
  hostApiFetch: (...args: unknown[]) => hostApiFetchMock(...args),
}));

vi.mock('@/lib/api-client', () => ({
  invokeIpc: (...args: unknown[]) => invokeIpcMock(...args),
}));

vi.mock('@/lib/branding', () => ({
  useBranding: () => ({
    productName: 'Deep AI Worker',
    fullName: 'Deep AI Worker',
    vendorName: 'DeepData',
    chineseName: 'Deep AI Worker',
    slogan: 'Let Intelligence Work',
    localizedTagline: '让智能在企业中真正运转起来',
    displayName: 'Deep AI Worker',
    tagline: { en: '', zh: '' },
    requestTitle: 'Deep AI Worker',
    uiDisplayName: 'Deep AI Worker UI',
    userAgentProduct: 'Deep AI Worker/1.0',
    trayTitle: 'Deep AI Worker',
  }),
}));

vi.mock('@/components/layout/TitleBar', () => ({
  TitleBar: ({ preferCustomControls }: { preferCustomControls?: boolean }) => (
    <div data-testid="license-titlebar" data-prefer-custom-controls={String(Boolean(preferCustomControls))} />
  ),
}));

vi.mock('@/components/branding/AppLogo', () => ({
  AppLogo: ({ testId }: { testId?: string }) => <img data-testid={testId ?? 'app-logo'} alt="logo" />,
}));

vi.mock('@/components/common/CelebrationConfetti', () => ({
  CelebrationConfetti: ({ active }: { active: boolean }) =>
    active ? <div data-testid="celebration-confetti" /> : null,
}));

function renderLicensePage() {
  return render(
    <MemoryRouter>
      <LicensePage />
    </MemoryRouter>,
  );
}

describe('LicensePage layout', () => {
  beforeEach(() => {
    hostApiFetchMock.mockReset();
    invokeIpcMock.mockReset();
    hostApiFetchMock.mockResolvedValue({
      success: true,
      data: {
        status: 'not_activated',
        deviceNo: 'DAW-SW-TEST',
        features: {},
      },
    });
    window.electron = { platform: 'win32' } as typeof window.electron;
  });

  it('renders logo beside product name and enables custom window controls', async () => {
    renderLicensePage();

    expect(await screen.findByRole('heading', { name: 'Deep AI Worker' })).toBeInTheDocument();
    expect(screen.getByTestId('license-activation-intro')).toHaveTextContent('激活申请文件');
    await waitFor(() => {
      expect(screen.getByText('未激活')).toHaveClass('text-red-600');
    });
    expect(screen.getByTestId('license-page-logo')).toBeInTheDocument();
    expect(screen.getByTestId('license-titlebar')).toHaveAttribute('data-prefer-custom-controls', 'true');
    expect(screen.getByRole('button', { name: /导出激活申请/ })).toBeInTheDocument();
    expect(screen.getByTestId('license-open-official-site')).toHaveTextContent('打开官网');
  });

  it('shows export folder hint after export and clears it only after import API succeeds', async () => {
    hostApiFetchMock.mockImplementation(async (path: string) => {
      if (path === '/api/license/status') {
        return {
          success: true,
          data: { status: 'not_activated', deviceNo: 'DAW-SW-TEST', features: {} },
        };
      }
      if (path === '/api/license/activation-request/export') {
        return { success: true, data: { filePath: 'C:\\tmp\\request.dawrequest' } };
      }
      if (path === '/api/license/entitlement/import') {
        return {
          success: true,
          data: {
            status: 'signature_invalid',
            deviceNo: 'DAW-SW-TEST',
            features: {},
            message: '签名无效',
          },
        };
      }
      throw new Error(`unexpected path: ${path}`);
    });
    invokeIpcMock.mockResolvedValue({ filePaths: ['C:\\tmp\\license.dawlicense'] });

    renderLicensePage();
    await screen.findByRole('button', { name: /导出激活申请/ });
    fireEvent.click(screen.getByRole('button', { name: /导出激活申请/ }));
    expect(await screen.findByTestId('license-open-export-folder')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /导入授权文件/ }));
    await waitFor(() => {
      expect(screen.getByTestId('license-message-error')).toHaveTextContent('签名无效');
    });
    expect(screen.queryByTestId('license-message-info')).not.toBeInTheDocument();
    expect(screen.queryByTestId('license-open-export-folder')).not.toBeInTheDocument();
  });

  it('keeps export folder hint when import API fails', async () => {
    hostApiFetchMock.mockImplementation(async (path: string) => {
      if (path === '/api/license/status') {
        return {
          success: true,
          data: { status: 'not_activated', deviceNo: 'DAW-SW-TEST', features: {} },
        };
      }
      if (path === '/api/license/activation-request/export') {
        return { success: true, data: { filePath: 'C:\\tmp\\request.dawrequest' } };
      }
      if (path === '/api/license/entitlement/import') {
        return { success: false, error: '授权文件不属于当前设备' };
      }
      throw new Error(`unexpected path: ${path}`);
    });
    invokeIpcMock.mockResolvedValue({ filePaths: ['C:\\tmp\\license.dawlicense'] });

    renderLicensePage();
    await screen.findByRole('button', { name: /导出激活申请/ });
    fireEvent.click(screen.getByRole('button', { name: /导出激活申请/ }));
    expect(await screen.findByTestId('license-open-export-folder')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /导入授权文件/ }));
    await waitFor(() => {
      expect(screen.getByTestId('license-import-error')).toHaveTextContent('授权文件不属于当前设备');
    });
    expect(screen.getByTestId('license-open-export-folder')).toBeInTheDocument();
    expect(screen.getByTestId('license-message-info')).toHaveTextContent('request.dawrequest');
  });

  it('keeps activation intro visible after license is active', async () => {
    hostApiFetchMock.mockResolvedValue({
      success: true,
      data: {
        status: 'active',
        deviceNo: 'DAW-SW-TEST',
        features: {},
        plan: 'pro',
      },
    });

    renderLicensePage();

    expect(await screen.findByTestId('license-activation-intro')).toHaveTextContent('授权许可文件');
    await waitFor(() => {
      expect(screen.getByText('已激活')).toHaveClass('text-emerald-600');
    });
    expect(screen.queryByText('激活流程')).not.toBeInTheDocument();
  });
});

/**
 * Root Application Component
 * Handles routing and global providers
 */
import { Navigate, Routes, Route, useNavigate, useLocation } from 'react-router-dom';
import { Component, lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import type { CSSProperties, ErrorInfo, ReactNode } from 'react';
import { Download, Loader2, Rocket } from 'lucide-react';
import { Toaster } from 'sonner';
import { useTranslation } from 'react-i18next';
import i18n from './i18n';
import { MainLayout } from './components/layout/MainLayout';
import { Progress } from './components/ui/progress';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { TooltipProvider } from '@/components/ui/tooltip';
import { GatewayImpactConfirmProvider } from '@/components/gateway/GatewayImpactConfirmProvider';
import { GlobalSessionSearchDialog } from '@/components/search/GlobalSessionSearchDialog';
import { StartupSecurityWindow } from '@/components/security/StartupSecurityOverlay';
import { PageLoader } from './components/common/LoadingSpinner';
import { useSettingsStore } from './stores/settings';
import { useGatewayStore } from './stores/gateway';
import { useProviderStore } from './stores/providers';
import { useUpdateStore } from './stores/update';
import { applyGatewayTransportPreference } from './lib/api-client';
import { LICENSE_STATUS_EVENT } from './lib/license-sync';
import { cn } from '@/lib/utils';

const Chat = lazy(() => import('./pages/Chat').then((module) => ({ default: module.Chat })));
const ChatFilePreviewWindowPage = lazy(() => import('./pages/Chat/ChatFilePreview').then((module) => ({ default: module.ChatFilePreviewWindowPage })));
const Dashboard = lazy(() => import('./pages/Dashboard').then((module) => ({ default: module.Dashboard })));
const Models = lazy(() => import('./pages/Models').then((module) => ({ default: module.Models })));
const Agents = lazy(() => import('./pages/Agents').then((module) => ({ default: module.Agents })));
const Channels = lazy(() => import('./pages/Channels').then((module) => ({ default: module.Channels })));
const Skills = lazy(() => import('./pages/Skills').then((module) => ({ default: module.Skills })));
const SkillDetailPage = lazy(() => import('./pages/Skills').then((module) => ({ default: module.SkillDetailPage })));
const Cron = lazy(() => import('./pages/Cron').then((module) => ({ default: module.Cron })));
const Dream = lazy(() => import('./pages/Dream').then((module) => ({ default: module.Dream })));
const Settings = lazy(() => import('./pages/Settings').then((module) => ({ default: module.Settings })));
const Setup = lazy(() => import('./pages/Setup').then((module) => ({ default: module.Setup })));
const LicensePage = lazy(() => import('./pages/License').then((module) => ({ default: module.LicensePage })));

const licenseModuleDisabled = import.meta.env.VITE_LICENSE_ENFORCEMENT !== '1';

const toastStyle = {
  zIndex: 99999,
  '--toast-close-button-start': 'unset',
  '--toast-close-button-end': '0',
  '--toast-close-button-transform': 'translate(35%, -35%)',
} as CSSProperties;

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(2))} ${sizes[i]}`;
}

function RouteLoader() {
  return (
    <div className="flex h-screen items-center justify-center">
      <PageLoader />
    </div>
  );
}

function DreamRoute() {
  const dreamModeEnabled = useSettingsStore((state) => state.dreamModeEnabled);
  return dreamModeEnabled ? <Dream /> : <Navigate to="/" replace />;
}

function UpdateProgressOverlay() {
  const status = useUpdateStore((state) => state.status);
  const progress = useUpdateStore((state) => state.progress);
  const installPhaseStartedAt = useUpdateStore((state) => state.installPhaseStartedAt);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const { t } = useTranslation('settings');

  useEffect(() => {
    if (status !== 'installing' || !installPhaseStartedAt) return;

    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => { window.clearInterval(timer); };
  }, [installPhaseStartedAt, status]);

  const elapsedSeconds = status === 'installing' && installPhaseStartedAt
    ? Math.max(0, Math.floor((nowMs - installPhaseStartedAt) / 1000))
    : 0;
  const isDownloading = status === 'downloading';
  const hasTransferStats = Boolean(
    progress && Number.isFinite(progress.transferred) && Number.isFinite(progress.total) && progress.total > 0
  );
  const percent = typeof progress?.percent === 'number' ? Math.min(Math.max(progress.percent, 0), 100) : 0;

  if (status !== 'downloading' && status !== 'installing') {
    return null;
  }

  const platform = window.electron.platform;
  const detailKey = platform === 'linux'
    ? 'updates.installOverlay.detailLinux'
    : platform === 'darwin'
      ? 'updates.installOverlay.detailMac'
      : 'updates.installOverlay.detailWindows';
  const title = isDownloading
    ? t('updates.status.downloading')
    : t('updates.installOverlay.title');

  return (
    <div
      className="fixed inset-0 z-[100000] flex items-center justify-center bg-slate-950/35 px-6 backdrop-blur-md dark:bg-black/60"
      data-testid="app-update-progress-overlay"
      role="dialog"
      aria-modal="true"
      aria-live="polite"
      aria-label={title}
    >
      <div
        className="w-full max-w-[520px] rounded-lg border border-border/80 bg-card/95 p-6 text-card-foreground shadow-[0_24px_90px_rgba(15,23,42,0.22)] ring-1 ring-black/5 backdrop-blur-xl dark:border-white/10 dark:bg-slate-900/95 dark:text-white dark:shadow-[0_24px_90px_rgba(0,0,0,0.48)] dark:ring-white/10 sm:p-7"
        data-testid="app-update-progress-card"
      >
        <div className="flex items-start gap-4">
          <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary ring-1 ring-primary/20 dark:bg-primary/15 dark:text-blue-200 dark:ring-blue-300/20">
            {isDownloading ? <Download className="h-6 w-6" /> : <Rocket className="h-6 w-6" />}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 text-primary dark:text-blue-200">
              <Loader2 className="h-4 w-4 animate-spin" />
              <span className="text-[13px] font-medium">
                {isDownloading
                  ? t('updates.installOverlay.downloadBadge')
                  : t('updates.installOverlay.badge')}
              </span>
            </div>
            <h2
              className="mt-3 text-[22px] font-semibold tracking-normal text-card-foreground dark:text-white"
              data-testid="app-update-progress-title"
            >
              {title}
            </h2>
            {isDownloading ? (
              <>
                <p
                  className="mt-3 text-[15px] leading-7 text-muted-foreground dark:text-slate-300"
                  data-testid="app-update-progress-description"
                >
                  {t('updates.installOverlay.downloadingDescription')}
                </p>
                {hasTransferStats ? (
                  <div className="mt-4 space-y-2" data-testid="app-update-download-progress">
                    <div className="flex justify-between gap-4 text-sm text-foreground/75 dark:text-slate-200/90">
                      <span>
                        {formatBytes(progress?.transferred ?? 0)} / {formatBytes(progress?.total ?? 0)}
                      </span>
                      <span>{formatBytes(progress?.bytesPerSecond ?? 0)}/s</span>
                    </div>
                    <Progress value={percent} className="h-2 bg-primary/15 dark:bg-white/10" />
                    <p className="text-center text-xs text-muted-foreground dark:text-slate-300">
                      {Math.round(percent)}%
                    </p>
                  </div>
                ) : (
                  <p className="mt-3 text-[15px] leading-7 text-muted-foreground dark:text-slate-300">
                    {t('updates.installOverlay.downloadStarting')}
                  </p>
                )}
              </>
            ) : (
              <>
                <p className="mt-3 text-[15px] leading-7 text-muted-foreground dark:text-slate-300">
                  {t('updates.installOverlay.description')}
                </p>
                <p className="mt-3 text-[14px] leading-6 text-amber-700 dark:text-amber-200">
                  {t(detailKey)}
                </p>
              </>
            )}
            {status === 'installing' ? (
              <div className="mt-5 flex flex-wrap items-center gap-3">
                <div className="rounded-full bg-muted px-3 py-1.5 text-[12px] font-medium text-foreground ring-1 ring-border dark:bg-white/10 dark:text-white/90 dark:ring-white/10">
                  {t('updates.installOverlay.elapsed', { seconds: elapsedSeconds })}
                </div>
                <div className={cn(
                  'rounded-full px-3 py-1.5 text-[12px] font-medium ring-1',
                  elapsedSeconds >= 8
                    ? 'bg-amber-50 text-amber-800 ring-amber-200 dark:bg-amber-400/10 dark:text-amber-100 dark:ring-amber-300/20'
                    : 'bg-muted text-muted-foreground ring-border dark:bg-white/10 dark:text-white/80 dark:ring-white/10',
                )}>
                  {elapsedSeconds >= 8
                    ? t('updates.installOverlay.slowHint')
                    : t('updates.installOverlay.waitHint')}
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}

function UpdateDialogs() {
  const { t } = useTranslation('settings');
  const updateInfo = useUpdateStore((state) => state.updateInfo);
  const isUpdateAvailableDialogOpen = useUpdateStore((state) => state.isUpdateAvailableDialogOpen);
  const isUpdateInstallDialogOpen = useUpdateStore((state) => state.isUpdateInstallDialogOpen);
  const setUpdateAvailableDialogOpen = useUpdateStore((state) => state.setUpdateAvailableDialogOpen);
  const setUpdateInstallDialogOpen = useUpdateStore((state) => state.setUpdateInstallDialogOpen);
  const downloadUpdate = useUpdateStore((state) => state.downloadUpdate);
  const installUpdate = useUpdateStore((state) => state.installUpdate);

  const handleDownloadConfirm = async () => {
    setUpdateAvailableDialogOpen(false);
    await downloadUpdate({ autoInstallAfterDownload: false });
  };

  const handleInstallNow = async () => {
    setUpdateInstallDialogOpen(false);
    await installUpdate();
  };

  return (
    <>
      <ConfirmDialog
        open={isUpdateAvailableDialogOpen}
        overlayClassName="!z-[100000]"
        title={t('settingsHub.update.dialogTitle')}
        message={t('settingsHub.update.dialogMessage')}
        confirmLabel={t('settingsHub.update.confirm')}
        cancelLabel={t('settingsHub.update.cancel')}
        onConfirm={handleDownloadConfirm}
        onCancel={() => setUpdateAvailableDialogOpen(false)}
        testId="app-update-available-dialog"
      />
      <ConfirmDialog
        open={isUpdateInstallDialogOpen}
        overlayClassName="!z-[100000]"
        title={t('settingsHub.update.installTitle')}
        message={t('settingsHub.update.downloadedReady', {
          version: updateInfo?.version,
        })}
        confirmLabel={t('settingsHub.update.installNow')}
        cancelLabel={t('settingsHub.update.installLater')}
        onConfirm={handleInstallNow}
        onCancel={() => setUpdateInstallDialogOpen(false)}
        testId="app-update-install-dialog"
      />
    </>
  );
}

/**
 * Error Boundary to catch and display React rendering errors
 */
class ErrorBoundary extends Component<
  { children: ReactNode },
  { hasError: boolean; error: Error | null }
> {
  constructor(props: { children: ReactNode }) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('React Error Boundary caught error:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div style={{
          padding: '40px',
          color: '#1f2937',
          background: '#f7f8fa',
          minHeight: '100vh',
          fontFamily: '"Tencent Sans", "Volcano Sans", "PingFang SC", sans-serif'
        }}>
          <div style={{
            maxWidth: '720px',
            margin: '80px auto',
            background: '#ffffff',
            border: '1px solid #e5e7eb',
            borderRadius: '20px',
            padding: '28px',
            boxShadow: '0 10px 30px rgba(15, 23, 42, 0.06)'
          }}>
            <h1 style={{ fontSize: '24px', marginBottom: '10px', color: '#111827' }}>页面加载失败</h1>
            <p style={{ fontSize: '14px', lineHeight: 1.7, color: '#6b7280', margin: 0 }}>
              这个页面刚才出了点问题。你可以先刷新应用，如果问题重复出现，我会继续帮你定位。
            </p>
            {this.state.error?.message ? (
              <div style={{
                marginTop: '18px',
                padding: '14px 16px',
                borderRadius: '12px',
                background: '#f9fafb',
                border: '1px solid #e5e7eb',
                fontSize: '13px',
                color: '#374151',
                wordBreak: 'break-word'
              }}>
                {this.state.error.message}
              </div>
            ) : null}
          </div>
          <button
            onClick={() => { this.setState({ hasError: false, error: null }); window.location.reload(); }}
            style={{
              display: 'block',
              margin: '0 auto',
              marginTop: '-56px',
              padding: '10px 18px',
              background: '#3b82f6',
              color: 'white',
              border: 'none',
              borderRadius: '999px',
              cursor: 'pointer'
            }}
          >
            重新加载
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

function App() {
  const navigate = useNavigate();
  const location = useLocation();
  const skipSetupForE2E = typeof window !== 'undefined'
    && new URLSearchParams(window.location.search).get('e2eSkipSetup') === '1';
  const isFilePreviewWindow = location.pathname === '/file-preview';
  const isStartupSecurityWindow = location.pathname === '/startup-security';
  const initSettings = useSettingsStore((state) => state.init);
  const theme = useSettingsStore((state) => state.theme);
  const language = useSettingsStore((state) => state.language);
  const setupComplete = useSettingsStore((state) => state.setupComplete);
  const initGateway = useGatewayStore((state) => state.init);
  const initProviders = useProviderStore((state) => state.init);
  const initUpdateStore = useUpdateStore((state) => state.init);
  const [licenseStatus, setLicenseStatus] = useState<string>('loading');
  const prevPathRef = useRef(location.pathname);

  useEffect(() => {
    initSettings();
  }, [initSettings]);

  // Sync i18n language with persisted settings on mount
  useEffect(() => {
    if (language && language !== i18n.language) {
      i18n.changeLanguage(language);
    }
  }, [language]);

  // Initialize Gateway connection on mount
  useEffect(() => {
    initGateway();
  }, [initGateway]);

  // Initialize provider snapshot on mount
  useEffect(() => {
    initProviders();
  }, [initProviders]);

  useEffect(() => {
    void initUpdateStore();
  }, [initUpdateStore]);

  // Redirect to setup wizard if not complete
  useEffect(() => {
    if (skipSetupForE2E || isFilePreviewWindow || isStartupSecurityWindow) {
      return;
    }
    if (setupComplete && location.pathname.startsWith('/setup')) {
      navigate('/', { replace: true });
      return;
    }
    if (!setupComplete && !location.pathname.startsWith('/setup')) {
      navigate('/setup', { replace: true });
    }
  }, [
    isFilePreviewWindow,
    isStartupSecurityWindow,
    location.pathname,
    navigate,
    setupComplete,
    skipSetupForE2E,
  ]);

  // Listen for navigation events from main process
  useEffect(() => {
    const handleNavigate = (...args: unknown[]) => {
      const path = args[0];
      if (typeof path === 'string') {
        navigate(path);
      }
    };

    const unsubscribe = window.electron.ipcRenderer.on('navigate', handleNavigate);

    return () => {
      if (typeof unsubscribe === 'function') {
        unsubscribe();
      }
    };
  }, [navigate]);

  // Apply theme
  useEffect(() => {
    const root = window.document.documentElement;
    root.classList.remove('light', 'dark');

    if (theme === 'system') {
      const systemTheme = window.matchMedia('(prefers-color-scheme: dark)').matches
        ? 'dark'
        : 'light';
      root.classList.add(systemTheme);
    } else {
      root.classList.add(theme);
    }
  }, [theme]);

  useEffect(() => {
    applyGatewayTransportPreference();
  }, []);

  const refreshLicenseStatus = useCallback(async () => {
    if (
      licenseModuleDisabled ||
      skipSetupForE2E ||
      isFilePreviewWindow ||
      isStartupSecurityWindow ||
      location.pathname.startsWith('/setup')
    ) {
      setLicenseStatus('active');
      return;
    }
    try {
      const { hostApiFetch } = await import('@/lib/host-api');
      const json = await hostApiFetch<{ success: boolean; data?: { status?: string } }>('/api/license/status');
      setLicenseStatus(json.data?.status || 'not_activated');
    } catch {
      setLicenseStatus('not_activated');
    }
  }, [isFilePreviewWindow, isStartupSecurityWindow, location.pathname, skipSetupForE2E]);

  useEffect(() => {
    void refreshLicenseStatus();
  }, [refreshLicenseStatus]);

  useEffect(() => {
    const handler = (event: Event) => {
      const status = (event as CustomEvent<{ status?: string }>).detail?.status;
      if (status) {
        setLicenseStatus(status);
      }
    };
    window.addEventListener(LICENSE_STATUS_EVENT, handler);
    return () => window.removeEventListener(LICENSE_STATUS_EVENT, handler);
  }, []);

  useEffect(() => {
    const prev = prevPathRef.current;
    prevPathRef.current = location.pathname;
    if (prev.startsWith('/license') && !location.pathname.startsWith('/license')) {
      void refreshLicenseStatus();
    }
  }, [location.pathname, refreshLicenseStatus]);

  useEffect(() => {
    if (
      skipSetupForE2E ||
      isFilePreviewWindow ||
      isStartupSecurityWindow ||
      location.pathname.startsWith('/setup') ||
      location.pathname.startsWith('/license') ||
      licenseStatus === 'loading' ||
      licenseStatus === 'active'
    ) {
      return;
    }
    navigate('/license', { replace: true });
  }, [
    isFilePreviewWindow,
    isStartupSecurityWindow,
    licenseStatus,
    location.pathname,
    navigate,
    skipSetupForE2E,
  ]);

  return (
    <ErrorBoundary>
      <TooltipProvider delayDuration={300}>
        <GatewayImpactConfirmProvider>
          <Suspense fallback={<RouteLoader />}>
            <Routes>
              {/* Setup wizard (shown on first launch) */}
              <Route path="/setup/*" element={<Setup />} />
              <Route path="/license" element={licenseModuleDisabled ? <Navigate to="/" replace /> : <LicensePage />} />
              <Route path="/file-preview" element={<ChatFilePreviewWindowPage />} />
              <Route path="/startup-security" element={<StartupSecurityWindow />} />

              {/* Main application routes */}
              <Route element={<MainLayout />}>
                <Route path="/dashboard" element={<Dashboard />} />
                <Route path="/" element={<Chat />} />
                <Route path="/models" element={<Models />} />
                <Route path="/agents" element={<Agents />} />
                <Route path="/channels" element={<Channels />} />
                <Route path="/skills" element={<Skills />} />
                <Route path="/skills/:skillId" element={<SkillDetailPage />} />
                <Route path="/cron" element={<Cron />} />
                <Route path="/dream" element={<DreamRoute />} />
                <Route path="/settings/*" element={<Settings />} />
              </Route>
            </Routes>
          </Suspense>
        </GatewayImpactConfirmProvider>

        {/* Global toast notifications */}
        <Toaster
          position="top-center"
          offset={{ top: 56 }}
          richColors
          closeButton
          style={toastStyle}
        />
        <UpdateProgressOverlay />
        <UpdateDialogs />
        {!isFilePreviewWindow && !isStartupSecurityWindow ? <GlobalSessionSearchDialog /> : null}
      </TooltipProvider>
    </ErrorBoundary>
  );
}

export default App;

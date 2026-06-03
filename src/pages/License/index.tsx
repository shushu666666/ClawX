import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  CalendarDays,
  Check,
  Download,
  ExternalLink,
  FolderOpen,
  Globe2,
  KeyRound,
  Monitor,
  Package,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Upload,
} from 'lucide-react';
import { toast } from 'sonner';
import { hostApiFetch } from '@/lib/host-api';
import { invokeIpc } from '@/lib/api-client';
import { publishLicenseStatus } from '@/lib/license-sync';
import { useGatewayStore } from '@/stores/gateway';
import { useBranding } from '@/lib/branding';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { AppLogo } from '@/components/branding/AppLogo';
import { TitleBar } from '@/components/layout/TitleBar';
import { CelebrationConfetti } from '@/components/common/CelebrationConfetti';
import type { FeatureValue, LicenseViewState } from '../../../shared/license';

type ApiResponse<T> = {
  success: boolean;
  data: T;
  error?: string;
};

type StatusTone = 'success' | 'warning' | 'danger' | 'neutral' | 'loading';

const STATUS_META: Record<string, { label: string; tone: StatusTone }> = {
  active: { label: '已激活', tone: 'success' },
  not_activated: { label: '未激活', tone: 'danger' },
  not_yet_valid: { label: '待生效', tone: 'warning' },
  expired: { label: '已过期', tone: 'danger' },
  revoked: { label: '已吊销', tone: 'danger' },
  clock_tampered: { label: '时间异常', tone: 'danger' },
  device_mismatch: { label: '设备不匹配', tone: 'danger' },
  nonce_mismatch: { label: '申请文件不匹配', tone: 'danger' },
  signature_invalid: { label: '签名无效', tone: 'danger' },
  loading: { label: '加载中', tone: 'loading' },
};

const TONE_GLOW: Record<StatusTone, string> = {
  success: 'from-emerald-500/20 via-emerald-400/5 to-transparent',
  warning: 'from-amber-500/20 via-amber-400/5 to-transparent',
  danger: 'from-red-500/20 via-red-400/5 to-transparent',
  neutral: 'from-slate-500/15 via-slate-400/5 to-transparent',
  loading: 'from-sky-500/15 via-sky-400/5 to-transparent',
};

/** 官网授权申请地址 */
const LICENSE_OFFICIAL_SITE_URL = 'https://aiworker.szdeepdata.cn/';
/** 激活页说明（显示在 Logo 与产品名下方） */
const ACTIVATION_INTRO =
  '首次进入或授权过期后，需要导出激活申请文件，到官网生成授权许可文件后再导入';

const ACTIVATION_STEPS = [
  { step: '01', title: '导出申请', desc: '导出激活申请文件' },
  { step: '02', title: '官网签发', desc: '获取授权许可文件' },
  { step: '03', title: '导入授权', desc: '回到此处完成激活' },
] as const;

function openOfficialSite() {
  void window.electron?.openExternal?.(LICENSE_OFFICIAL_SITE_URL);
}

export function LicensePage() {
  const navigate = useNavigate();
  const branding = useBranding();
  const [status, setStatus] = useState<LicenseViewState | null>(null);
  const [message, setMessage] = useState('');
  /** 提示条样式：info 为导出成功等提示，error 为授权/导入失败 */
  const [messageIsError, setMessageIsError] = useState(false);
  /** 导入接口失败时的错误（不覆盖导出路径提示） */
  const [importError, setImportError] = useState('');
  const [exportedFilePath, setExportedFilePath] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [celebrate, setCelebrate] = useState(false);
  const celebrateLockRef = useRef(false);

  const loadStatus = useCallback(async () => {
    try {
      const json = await hostApiFetch<ApiResponse<LicenseViewState>>('/api/license/status');
      setStatus(json.data);
    } catch (error) {
      setMessageIsError(true);
      setExportedFilePath(null);
      setMessage(error instanceof Error ? error.message : '加载授权状态失败');
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadStatus();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadStatus]);

  const handleCelebrateComplete = useCallback(() => {
    setCelebrate(false);
    celebrateLockRef.current = false;
  }, []);

  function triggerCelebrationOnce() {
    if (celebrateLockRef.current) return;
    celebrateLockRef.current = true;
    setCelebrate(true);
  }

  async function exportRequest() {
    setMessage('');
    setMessageIsError(false);
    setImportError('');
    setExportedFilePath(null);
    setBusy(true);
    try {
      const json = await hostApiFetch<ApiResponse<{ filePath: string }>>(
        '/api/license/activation-request/export',
        { method: 'POST', body: JSON.stringify({}) },
      );
      if (!json.success) {
        setMessageIsError(true);
        setMessage(json.error || '导出失败');
        return;
      }
      setMessageIsError(false);
      setExportedFilePath(json.data.filePath);
      setMessage(`已导出申请文件：${json.data.filePath}`);
    } finally {
      setBusy(false);
    }
  }

  function openExportedFolder() {
    if (!exportedFilePath) return;
    void invokeIpc<string>('shell:showItemInFolder', exportedFilePath).then((error) => {
      if (error) {
        setMessageIsError(true);
        setExportedFilePath(null);
        setMessage(error);
      }
    });
  }

  async function importEntitlement() {
    setImportError('');
    setBusy(true);
    try {
      const result = await invokeIpc<{ canceled: boolean; filePaths?: string[] }>('dialog:open', {
        title: '选择授权文件',
        properties: ['openFile'],
        filters: [{ name: 'License', extensions: ['dawlicense', 'json', 'license'] }],
      });
      const filePath = result.filePaths?.[0];
      if (!filePath) return;

      const json = await hostApiFetch<ApiResponse<LicenseViewState>>('/api/license/entitlement/import', {
        method: 'POST',
        body: JSON.stringify({ filePath }),
      });
      if (!json.success) {
        // 导入接口失败：保留导出路径提示，错误单独展示
        setImportError(json.error || '导入失败');
        return;
      }

      // 导入接口成功后再覆盖导出路径提示（与授权是否生效无关）
      setImportError('');
      setExportedFilePath(null);
      setStatus(json.data);
      if (json.data.status === 'active') {
        setMessage('');
        setMessageIsError(false);
        publishLicenseStatus('active');
        triggerCelebrationOnce();
      } else {
        setMessageIsError(true);
        setMessage(json.data.message || '授权不可用');
      }
    } finally {
      setBusy(false);
    }
  }

  function enterMainApp() {
    publishLicenseStatus('active');
    navigate('/', { replace: true });

    const { status, start } = useGatewayStore.getState();
    if (status.state === 'running' || status.state === 'starting') {
      return;
    }

    // 网关就绪/握手可能需 1–3 分钟，后台启动避免阻塞「进入主界面」
    void start().catch((error) => {
      const detail = error instanceof Error ? error.message : String(error);
      toast.error(`网关启动失败：${detail}。可在设置中重试启动。`);
    });
  }

  const isActive = status?.status === 'active';
  const statusKey = status?.status ?? 'loading';
  const statusMeta = STATUS_META[statusKey] ?? { label: statusKey, tone: 'neutral' as StatusTone };
  const toneGlow = TONE_GLOW[statusMeta.tone];

  const scopeFeatures = useMemo(() => {
    if (!status || status.status !== 'active') return [] as Array<{ key: string; value: FeatureValue }>;
    return Object.entries(status.features)
      .filter(([, value]) => value !== false && value !== 0 && value !== '')
      .map(([key, value]) => ({ key, value }));
  }, [status]);

  const licenseStatusValueClass = isActive
    ? 'text-emerald-600 dark:text-emerald-400'
    : statusKey === 'loading'
      ? undefined
      : 'text-red-600 dark:text-red-400';

  const detailItems = useMemo(
    () => [
      {
        icon: KeyRound,
        label: '授权状态',
        value: statusMeta.label,
        valueClassName: licenseStatusValueClass,
      },
      { icon: Monitor, label: '设备编号', value: status?.deviceNo || '—' },
      { icon: Package, label: 'ASIN', value: status?.asinCode || '—' },
      { icon: Globe2, label: '授权来源', value: status?.source || '—' },
      { icon: Sparkles, label: '套餐', value: status?.plan || '—' },
      { icon: CalendarDays, label: '到期时间', value: status?.expiresAt || '永久或未设置' },
    ],
    [status, statusMeta.label, licenseStatusValueClass],
  );

  return (
    <div
      data-testid="license-page"
      className="flex h-screen flex-col bg-background text-foreground"
    >
      <TitleBar preferCustomControls />

      <main className="relative min-h-0 flex-1 overflow-y-auto">
        <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
          <div className="absolute -left-20 top-10 h-56 w-56 rounded-full bg-sky-400/18 blur-3xl dark:bg-sky-500/10" />
          <div className="absolute -right-16 top-20 h-64 w-64 rounded-full bg-violet-400/12 blur-3xl dark:bg-violet-500/10" />
        </div>

        <div className="relative mx-auto flex min-h-full w-full max-w-2xl flex-col justify-center px-6 py-8">
          <div
            data-testid="license-page-card"
            className="overflow-visible rounded-2xl border border-black/8 bg-white/80 shadow-[0_20px_60px_-28px_rgba(15,23,42,0.35)] ring-1 ring-white/60 backdrop-blur-xl dark:border-white/10 dark:bg-white/[0.04] dark:ring-white/10"
          >
            <div className="relative space-y-5 px-6 py-7 sm:px-8 sm:py-8">
              <div
                className={cn(
                  'pointer-events-none absolute inset-x-6 top-0 h-32 rounded-full bg-gradient-to-b blur-3xl',
                  toneGlow,
                )}
              />

              {/* 头部：Logo 与产品名横排，下方为激活说明 */}
              <header className="relative space-y-3">
                <div className="flex items-center justify-center gap-4">
                  <div className="relative shrink-0">
                    <CelebrationConfetti
                      active={celebrate}
                      burst="dual"
                      onComplete={handleCelebrateComplete}
                      className="absolute -inset-6 z-0 h-[calc(100%+3rem)] w-[calc(100%+3rem)]"
                    />
                    <AppLogo className="relative z-10 h-11 w-auto" testId="license-page-logo" />
                  </div>
                  <h1 className="text-2xl font-semibold tracking-tight">{branding.productName}</h1>
                </div>
                <p
                  data-testid="license-activation-intro"
                  className="text-center text-sm leading-relaxed text-muted-foreground"
                >
                  {ACTIVATION_INTRO}
                </p>
              </header>

              {/* 激活流程：仍为三列，但整体页面为竖向信息流 */}
              {!isActive && (
                <section>
                  <div className="mb-3 text-center text-xs font-medium uppercase tracking-wider text-muted-foreground">
                    激活流程
                  </div>
                  <ol className="flex items-center gap-2">
                    {ACTIVATION_STEPS.flatMap((item, index) => {
                      const stepCard = (
                        <li key={item.step} className="min-w-0 flex-1">
                          <div className="rounded-xl border border-black/6 bg-black/[0.02] px-3 py-3 text-center dark:border-white/8 dark:bg-white/[0.03]">
                            <div className="text-[11px] font-bold text-primary/80">{item.step}</div>
                            <div className="mt-1 text-sm font-medium">{item.title}</div>
                            <p className="mt-1 text-[11px] leading-snug text-muted-foreground">{item.desc}</p>
                          </div>
                        </li>
                      );
                      if (index >= ACTIVATION_STEPS.length - 1) {
                        return [stepCard];
                      }
                      return [
                        stepCard,
                        <li
                          key={`${item.step}-arrow`}
                          aria-hidden
                          className="flex shrink-0 items-center self-center px-0.5"
                        >
                          <ArrowRight className="h-4 w-4 text-muted-foreground/35" />
                        </li>,
                      ];
                    })}
                  </ol>
                </section>
              )}

              {/* 激活信息 */}
              <section>
                <div className="mb-3 text-center text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  激活信息
                </div>
                <div className="grid grid-cols-2 gap-3">
                {detailItems.map((item) => (
                  <DetailTile
                    key={item.label}
                    icon={item.icon}
                    label={item.label}
                    value={item.value}
                    valueClassName={item.valueClassName}
                  />
                ))}
                {status?.status === 'not_yet_valid' && (
                  <DetailTile
                    icon={ShieldAlert}
                    label="提示"
                    value={status.message || '授权尚未到生效时间'}
                    className="col-span-2"
                  />
                )}
                {scopeFeatures.length > 0 && <LicenseScopeTile features={scopeFeatures} />}
                </div>
              </section>

              {message && (
                <div
                  role={messageIsError ? 'alert' : 'status'}
                  data-testid={messageIsError ? 'license-message-error' : 'license-message-info'}
                  className={cn(
                    'rounded-xl border px-4 py-3 text-sm',
                    messageIsError
                      ? 'border-red-500/20 bg-red-500/8 text-red-900 dark:text-red-200'
                      : 'border-amber-500/20 bg-amber-500/8 text-amber-950 dark:text-amber-100',
                  )}
                >
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between sm:gap-3">
                    <p className="min-w-0 flex-1 break-all leading-relaxed">{message}</p>
                    {!messageIsError && exportedFilePath && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-9 shrink-0 rounded-lg border-amber-500/25 bg-white/70 px-3 text-amber-950 hover:bg-white dark:border-amber-300/20 dark:bg-white/[0.06] dark:text-amber-100"
                        data-testid="license-open-export-folder"
                        onClick={openExportedFolder}
                      >
                        <FolderOpen className="mr-1.5 h-4 w-4" />
                        打开所在文件夹
                      </Button>
                    )}
                  </div>
                </div>
              )}

              {importError && (
                <div
                  role="alert"
                  data-testid="license-import-error"
                  className="rounded-xl border border-red-500/20 bg-red-500/8 px-4 py-3 text-sm text-red-900 dark:text-red-200"
                >
                  <p className="break-all leading-relaxed">{importError}</p>
                </div>
              )}

              {isActive ? (
                <div className="flex items-start gap-3 rounded-xl border border-emerald-500/20 bg-emerald-500/8 px-4 py-3 text-sm text-emerald-900 dark:text-emerald-100">
                  <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-300" />
                  <div>
                    <div className="font-medium">授权已生效</div>
                    <p className="mt-0.5 opacity-90">可以进入主界面使用已授权功能。</p>
                  </div>
                </div>
              ) : (
                status &&
                status.status !== 'not_activated' && (
                  <div className="flex items-start gap-3 rounded-xl border border-red-500/20 bg-red-500/8 px-4 py-3 text-sm text-red-900 dark:text-red-200">
                    <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0" />
                    <div>
                      <div className="font-medium">授权不可用</div>
                      <p className="mt-0.5 opacity-90">
                        {status.message || '请重新生成授权文件或联系管理员。'}
                      </p>
                    </div>
                  </div>
                )
              )}

              {/* 操作按钮 */}
              <section className="flex flex-wrap items-center justify-center gap-3 pt-1">
                {isActive ? (
                  <Button className="h-10 rounded-lg px-6" onClick={() => void enterMainApp()} disabled={busy}>
                    进入主界面
                  </Button>
                ) : (
                  <>
                    <Button className="h-10 rounded-lg px-5" onClick={exportRequest} disabled={busy}>
                      <Download className="mr-1.5 h-4 w-4" />
                      导出激活申请
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      className="h-10 rounded-lg border-primary/25 bg-primary/5 px-5 text-primary hover:bg-primary/10"
                      data-testid="license-open-official-site"
                      onClick={openOfficialSite}
                    >
                      <Globe2 className="mr-1.5 h-4 w-4" />
                      打开官网
                      <ExternalLink className="ml-1 h-3.5 w-3.5 opacity-70" />
                    </Button>
                    <Button
                      variant="outline"
                      className="h-10 rounded-lg border-black/10 bg-white/60 px-5 dark:border-white/12 dark:bg-white/[0.04]"
                      onClick={importEntitlement}
                      disabled={busy}
                    >
                      <Upload className="mr-1.5 h-4 w-4" />
                      导入授权文件
                    </Button>
                  </>
                )}
              </section>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}

function LicenseScopeTile({ features }: { features: Array<{ key: string; value: FeatureValue }> }) {
  return (
    <div className="col-span-2 rounded-xl border border-black/6 bg-black/[0.02] px-3 py-3 dark:border-white/8 dark:bg-white/[0.03]">
      <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <Sparkles className="h-3.5 w-3.5 shrink-0 text-primary/80" />
        <span>授权范围</span>
      </div>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-2">
        {features.map(({ key, value }) => (
          <span key={key} className="inline-flex items-center gap-1.5 text-sm font-medium">
            <span className="font-mono text-xs text-foreground/90">{key}</span>
            {typeof value !== 'boolean' && (
              <span className="text-muted-foreground">{String(value)}</span>
            )}
            <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-300" strokeWidth={3} />
          </span>
        ))}
      </div>
    </div>
  );
}

function DetailTile({
  icon: Icon,
  label,
  value,
  className,
  valueClassName,
}: {
  icon: typeof KeyRound;
  label: string;
  value: string;
  className?: string;
  valueClassName?: string;
}) {
  return (
    <div
      className={cn(
        'rounded-xl border border-black/6 bg-black/[0.02] px-3 py-3 dark:border-white/8 dark:bg-white/[0.03]',
        className,
      )}
    >
      <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <Icon className="h-3.5 w-3.5 shrink-0 text-primary/80" />
        <span className="truncate">{label}</span>
      </div>
      <div className={cn('mt-1 truncate text-sm font-medium', valueClassName)} title={value}>
        {value}
      </div>
    </div>
  );
}

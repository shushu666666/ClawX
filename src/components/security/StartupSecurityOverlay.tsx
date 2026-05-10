import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Check, Loader2, MoreHorizontal, ShieldCheck, TriangleAlert, X, XCircle } from 'lucide-react';
import { invokeIpc } from '@/lib/api-client';
import { hostApiFetch } from '@/lib/host-api';
import { cn } from '@/lib/utils';

type StartupSecurityStatus = 'checking' | 'pass' | 'warn' | 'fail' | 'skip';

type StartupSecurityCheck = {
  id: string;
  status: StartupSecurityStatus;
  message: string;
  detail?: string;
};

type StartupSecurityResponse = {
  success: boolean;
  ok: boolean;
  checkedAt: string;
  checks: StartupSecurityCheck[];
};

const INITIAL_CHECKS: StartupSecurityCheck[] = [
  { id: 'app-isolation', status: 'checking', message: '应用隔离保护' },
  { id: 'local-connection', status: 'checking', message: '本地连接保护' },
  { id: 'communication-channel', status: 'checking', message: '通信通道保护' },
  { id: 'external-link-policy', status: 'checking', message: '外部链接保护' },
  { id: 'file-access', status: 'checking', message: '文件访问保护' },
  { id: 'log-protection', status: 'checking', message: '日志保护检测' },
];

function getStatusIcon(status: StartupSecurityStatus) {
  if (status === 'checking') return <Loader2 className="h-[18px] w-[18px] animate-spin text-[#8bbcff]" strokeWidth={2.5} />;
  if (status === 'pass') return <Check className="h-[18px] w-[18px] text-[#34d27b]" strokeWidth={3.2} />;
  if (status === 'warn') return <TriangleAlert className="h-[18px] w-[18px] text-[#e9b84c]" strokeWidth={2.5} />;
  if (status === 'fail') return <XCircle className="h-[18px] w-[18px] text-[#ef5f78]" strokeWidth={2.4} />;
  return <MoreHorizontal className="h-[18px] w-[18px] text-slate-400" strokeWidth={2.6} />;
}

function getSummary(checks: StartupSecurityCheck[]) {
  if (checks.some((check) => check.status === 'fail')) {
    return { tone: 'fail' as const, text: '安全沙箱异常' };
  }
  if (checks.some((check) => check.status === 'warn')) {
    return { tone: 'warn' as const, text: '安全沙箱提醒' };
  }
  if (checks.some((check) => check.status === 'skip')) {
    return { tone: 'warn' as const, text: '安全沙箱提醒' };
  }
  if (checks.some((check) => check.status === 'checking')) {
    return { tone: 'checking' as const, text: '正在启动安全沙箱保护' };
  }
  return { tone: 'pass' as const, text: '安全沙箱已启动' };
}

function normalizeDisplayCheck(check: StartupSecurityCheck): StartupSecurityCheck {
  const messages: Record<string, Record<StartupSecurityStatus, string>> = {
    'app-isolation': {
      checking: '应用隔离保护',
      pass: '应用隔离保护',
      warn: '应用隔离提醒',
      fail: '应用隔离异常',
      skip: '应用隔离跳过',
    },
    'local-connection': {
      checking: '本地连接保护',
      pass: '本地连接保护',
      warn: '本地连接提醒',
      fail: '本地连接异常',
      skip: '本地连接跳过',
    },
    'communication-channel': {
      checking: '通信通道保护',
      pass: '通信通道保护',
      warn: '通信通道提醒',
      fail: '通信通道异常',
      skip: '通信通道跳过',
    },
    'external-link-policy': {
      checking: '外部链接保护',
      pass: '外部链接保护',
      warn: '外部链接提醒',
      fail: '外部链接风险',
      skip: '外部链接跳过',
    },
    'file-access': {
      checking: '文件访问保护',
      pass: '文件访问保护',
      warn: '文件访问提醒',
      fail: '文件访问异常',
      skip: '文件访问跳过',
    },
    'log-protection': {
      checking: '日志保护检测',
      pass: '日志保护启用',
      warn: '日志保护提醒',
      fail: '日志保护异常',
      skip: '日志保护跳过',
    },
  };

  return {
    ...check,
    message: messages[check.id]?.[check.status] ?? check.message,
  };
}

export function StartupSecurityOverlay({ disabled = false, windowMode = false }: { disabled?: boolean; windowMode?: boolean }) {
  const [checks, setChecks] = useState<StartupSecurityCheck[]>(INITIAL_CHECKS);
  const [visible, setVisible] = useState(!disabled);
  const [closedByUser, setClosedByUser] = useState(false);
  const cardRef = useRef<HTMLDivElement>(null);
  const summary = useMemo(() => getSummary(checks), [checks]);

  const closeOverlay = useCallback(() => {
    setClosedByUser(true);
    if (windowMode) {
      void invokeIpc('window:close');
    }
  }, [windowMode]);

  useEffect(() => {
    if (disabled) return;
    let cancelled = false;
    const timers: number[] = [];

    void hostApiFetch<StartupSecurityResponse>('/api/app/startup-security-check')
      .then((result) => {
        if (cancelled) return;
        result.checks.forEach((check, index) => {
          const timer = window.setTimeout(() => {
            const displayCheck = normalizeDisplayCheck(check);
            setChecks((prev) => prev.map((entry) => entry.id === check.id ? displayCheck : entry));
          }, 260 + index * 500);
          timers.push(timer);
        });

        const shouldAutoClose = result.checks.every((check) => check.status === 'pass');
        const hasNonPassingCheck = result.checks.some((check) => check.status !== 'pass');
        if (hasNonPassingCheck) {
          const filterTimer = window.setTimeout(() => {
            if (cancelled) return;
            setChecks(result.checks
              .filter((check) => check.status !== 'pass')
              .map(normalizeDisplayCheck));
          }, 260 + result.checks.length * 500 + 120);
          timers.push(filterTimer);
        }

        if (shouldAutoClose) {
          const timer = window.setTimeout(() => {
            if (cancelled) return;
            setVisible(false);
            if (windowMode) {
              void invokeIpc('window:close');
            }
          }, 10000);
          timers.push(timer);
        }
      })
      .catch((error) => {
        if (cancelled) return;
        setChecks((prev) => prev.map((check, index) => index === 0
          ? {
              id: check.id,
              status: 'fail',
              message: '安全自检启动失败',
              detail: error instanceof Error ? error.message : String(error),
            }
          : normalizeDisplayCheck({
              ...check,
              status: 'skip',
              detail: '自检接口失败，未执行该项检查',
            })));
      });

    return () => {
      cancelled = true;
      for (const timer of timers) {
        window.clearTimeout(timer);
      }
    };
  }, [disabled, windowMode]);

  useLayoutEffect(() => {
    if (!visible || closedByUser || disabled || !windowMode || !cardRef.current) return;

    const frame = window.requestAnimationFrame(() => {
      const cardBounds = cardRef.current?.getBoundingClientRect();
      if (!cardBounds) return;
      void invokeIpc('window:resizeToContent', {
        width: 320,
        height: Math.ceil(cardBounds.bottom + 22),
      });
    });

    return () => {
      window.cancelAnimationFrame(frame);
    };
  }, [checks, closedByUser, disabled, visible, windowMode]);

  if (!visible || closedByUser || disabled) {
    return null;
  }

  return (
    <div
      className={cn(
        'relative h-full w-full overflow-visible text-slate-950',
        windowMode ? 'bg-transparent' : 'fixed bottom-5 right-5 z-[100001] min-h-[260px] w-[320px]',
      )}
      data-testid="startup-security-overlay"
      role="status"
      aria-live="polite"
    >
      <style>{`
        @keyframes security-pop {
          from { opacity: 0; transform: translate3d(24px, -12px, 0) scale(0.96); filter: blur(8px); }
          to { opacity: 1; transform: translate3d(0, 0, 0) scale(1); filter: blur(0); }
        }
        @keyframes security-orbit {
          to { transform: rotate(360deg); }
        }
        @keyframes security-pulse {
          0%, 100% { transform: scale(0.92); opacity: 0.62; }
          50% { transform: scale(1.14); opacity: 1; }
        }
        @keyframes security-sweep {
          0% { transform: translateX(-120%) skewX(-14deg); opacity: 0; }
          18%, 70% { opacity: 0.52; }
          100% { transform: translateX(140%) skewX(-14deg); opacity: 0; }
        }
        @keyframes security-row {
          from { opacity: 0; transform: translateY(7px); }
          to { opacity: 1; transform: translateY(0); }
        }
      `}</style>
      <div
        ref={cardRef}
        data-testid="startup-security-card"
        className="absolute left-[38px] top-[22px] w-[258px] animate-[security-pop_420ms_cubic-bezier(.2,.9,.2,1)_both] overflow-hidden rounded-[24px] border border-white bg-[#eef6fb] px-[34px] py-[22px] shadow-[0_14px_38px_rgba(23,37,63,0.2)]"
      >
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_82%_28%,rgb(255,255,255),transparent_20%),linear-gradient(110deg,rgb(255,255,255),rgb(221,238,247))]" />
        <div className="pointer-events-none absolute inset-y-0 left-[-30%] w-[45%] animate-[security-sweep_1800ms_ease-in-out_infinite] bg-white blur-sm" />
        <button
          type="button"
          className="absolute right-4 top-4 z-10 flex h-5 w-5 items-center justify-center rounded-full text-slate-500 transition-colors hover:bg-white/50 hover:text-slate-800"
          aria-label="关闭安全自检"
          onClick={closeOverlay}
        >
          <X className="h-4 w-4" strokeWidth={1.8} />
        </button>
        <div className="relative z-10">
          <h2 className="pr-4 text-[14px] font-semibold leading-5 tracking-normal text-[#20242b]">{summary.text}</h2>
          <div data-testid="startup-security-check-list" className="mt-2.5 grid grid-cols-1 gap-[5px]">
            {checks.map((check, index) => (
              <div
                key={check.id}
                className="min-h-[20px] text-[13px] font-medium leading-5 text-[#252a31] opacity-0 animate-[security-row_260ms_ease-out_forwards]"
                style={{ animationDelay: `${80 + index * 55}ms` }}
              >
                <div className="flex items-center gap-2">
                  <span className="flex h-[14px] w-[14px] shrink-0 items-center justify-center [&>svg]:h-[13px] [&>svg]:w-[13px]">
                    {getStatusIcon(check.status)}
                  </span>
                  <span className={cn(
                    'min-w-0 flex-1',
                    check.status === 'warn' ? 'text-[#8a650f]' : null,
                    check.status === 'fail' ? 'text-[#b4233c]' : null,
                    check.status === 'skip' ? 'text-slate-500' : null,
                  )}>
                    {check.message}
                  </span>
                </div>
                {check.status !== 'pass' && check.detail ? (
                  <div
                    data-testid={`startup-security-detail-${check.id}`}
                    className="mt-0.5 pl-[22px] text-[11px] font-normal leading-4 text-slate-500"
                  >
                    {check.detail}
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className="absolute left-[7px] top-[16px] flex h-[52px] w-[52px] animate-[security-pop_500ms_cubic-bezier(.2,.9,.2,1)_both] items-center justify-center rounded-full bg-white shadow-[0_8px_22px_rgba(70,107,168,0.24)]">
        <div className="absolute h-[48px] w-[48px] animate-[security-pulse_1800ms_ease-in-out_infinite] rounded-full bg-[#cfe4ff]" />
        <div className="absolute h-[44px] w-[44px] rounded-full border border-white bg-[radial-gradient(circle_at_38%_30%,#f8fbff_0,#b9dbff_42%,#7eb8ff_100%)]" />
        <div className="absolute h-[40px] w-[40px] animate-[security-orbit_2200ms_linear_infinite] rounded-full border-2 border-transparent border-t-white border-r-white" />
        <div className="relative flex h-[30px] w-[30px] items-center justify-center rounded-full border border-white bg-white text-white shadow-inner">
          <ShieldCheck className="h-5 w-5 drop-shadow-[0_2px_8px_rgba(47,111,214,0.8)]" strokeWidth={2.2} />
        </div>
      </div>
    </div>
  );
}

export function StartupSecurityWindow() {
  useEffect(() => {
    const previousBodyBackground = document.body.style.background;
    const previousRootBackground = document.documentElement.style.background;
    document.body.style.background = 'transparent';
    document.documentElement.style.background = 'transparent';
    return () => {
      document.body.style.background = previousBodyBackground;
      document.documentElement.style.background = previousRootBackground;
    };
  }, []);

  return (
    <div className="h-screen w-screen overflow-hidden bg-transparent">
      <StartupSecurityOverlay windowMode />
    </div>
  );
}

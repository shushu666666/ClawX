import { logger } from './logger';

export type StartupSecurityCheckStatus = 'checking' | 'pass' | 'warn' | 'fail' | 'skip';

export type StartupSecurityCheck = {
  id: string;
  status: StartupSecurityCheckStatus;
  message: string;
  detail?: string;
};

export type StartupSecuritySelfCheckResult = {
  ok: boolean;
  checks: StartupSecurityCheck[];
};

export type StartupSecuritySelfCheckOptions = {
  hostApiBindHost: string;
  hostApiPort: number;
  allowExternalHostApiBind?: boolean;
  hostApiToken: string;
  gatewayBindHost: string;
  gatewayPort: number;
  mainWindowWebPreferences: {
    nodeIntegration?: boolean;
    contextIsolation?: boolean;
    webSecurity?: boolean;
  };
  preloadApiWhitelistEnforced?: boolean;
  externalLinkPolicyEnabled?: boolean;
  fileAccessPaths?: string[];
  logProtectionEnabled?: boolean;
  unauthorizedHostApiRejected?: boolean;
  env?: NodeJS.ProcessEnv;
};

function isLoopbackHost(host: string): boolean {
  const normalized = host.trim().toLowerCase();
  return normalized === '127.0.0.1'
    || normalized === 'localhost'
    || normalized === '::1'
    || normalized === '[::1]';
}

function hasStrongSessionToken(token: string): boolean {
  return /^[a-f0-9]{64}$/i.test(token) && !/^([a-f0-9])\1{63}$/i.test(token);
}

function isEnabledEnvFlag(value: string | undefined): boolean {
  return value === '1' || value?.toLowerCase() === 'true';
}

export function runStartupSecuritySelfCheck(
  options: StartupSecuritySelfCheckOptions,
): StartupSecuritySelfCheckResult {
  const env = options.env ?? process.env;
  const checks: StartupSecurityCheck[] = [];

  const hostApiLoopbackBindCheck: StartupSecurityCheck = (() => {
    if (isLoopbackHost(options.hostApiBindHost)) {
      return {
        id: 'host-api-loopback-bind',
        status: 'pass',
        message: `Host API is bound to loopback (${options.hostApiBindHost}:${options.hostApiPort})`,
      };
    }

    if (options.allowExternalHostApiBind) {
      return {
        id: 'host-api-loopback-bind',
        status: 'pass',
        message: `Host API external bind is allowed by Developer Mode (${options.hostApiBindHost}:${options.hostApiPort})`,
      };
    }

    return {
      id: 'host-api-loopback-bind',
      status: 'fail',
      message: `Host API must not listen on a public interface (${options.hostApiBindHost}:${options.hostApiPort})`,
    };
  })();
  checks.push(hostApiLoopbackBindCheck);

  checks.push(hasStrongSessionToken(options.hostApiToken)
    ? {
        id: 'host-api-session-token',
        status: 'pass',
        message: 'Host API session token is present and has expected entropy',
      }
    : {
        id: 'host-api-session-token',
        status: 'fail',
        message: 'Host API session token is missing or too weak',
      });

  checks.push(isLoopbackHost(options.gatewayBindHost)
    ? {
        id: 'gateway-loopback-bind',
        status: 'pass',
        message: `Gateway is expected to stay on loopback (${options.gatewayBindHost}:${options.gatewayPort})`,
      }
    : {
        id: 'gateway-loopback-bind',
        status: 'fail',
        message: `Gateway must not listen on a public interface (${options.gatewayBindHost}:${options.gatewayPort})`,
      });

  checks.push(options.mainWindowWebPreferences.nodeIntegration === false
    ? {
        id: 'renderer-node-integration',
        status: 'pass',
        message: 'Renderer Node integration is disabled',
      }
    : {
        id: 'renderer-node-integration',
        status: 'fail',
        message: 'Renderer Node integration must stay disabled',
      });

  checks.push(options.mainWindowWebPreferences.contextIsolation === true
    ? {
        id: 'renderer-context-isolation',
        status: 'pass',
        message: 'Renderer context isolation is enabled',
      }
    : {
        id: 'renderer-context-isolation',
        status: 'fail',
        message: 'Renderer context isolation must stay enabled',
      });

  checks.push(options.mainWindowWebPreferences.webSecurity === false
    ? {
        id: 'renderer-web-security',
        status: 'fail',
        message: 'Renderer webSecurity must not be disabled',
      }
    : {
        id: 'renderer-web-security',
        status: 'pass',
        message: 'Renderer webSecurity is enabled by default',
      });

  const dangerousEnv: string[] = [];
  if (isEnabledEnvFlag(env.ELECTRON_DISABLE_SECURITY_WARNINGS)) {
    dangerousEnv.push('ELECTRON_DISABLE_SECURITY_WARNINGS');
  }
  if (env.NODE_TLS_REJECT_UNAUTHORIZED === '0') {
    dangerousEnv.push('NODE_TLS_REJECT_UNAUTHORIZED=0');
  }

  checks.push(dangerousEnv.length === 0
    ? {
        id: 'dangerous-security-env',
        status: 'pass',
        message: 'No dangerous security override environment variables detected',
      }
    : {
        id: 'dangerous-security-env',
        status: 'warn',
        message: `Security override environment variables detected: ${dangerousEnv.join(', ')}`,
      });

  return {
    ok: checks.every((check) => check.status !== 'fail'),
    checks,
  };
}

function hasFailed(checks: StartupSecurityCheck[]): boolean {
  return checks.some((check) => check.status === 'fail');
}

export function buildStartupSecurityDisplayChecks(
  options: StartupSecuritySelfCheckOptions,
): StartupSecuritySelfCheckResult {
  const baseline = runStartupSecuritySelfCheck(options);
  const isolationChecks = baseline.checks.filter((check) => [
    'renderer-node-integration',
    'renderer-context-isolation',
    'renderer-web-security',
  ].includes(check.id));
  const localConnectionChecks = baseline.checks.filter((check) => [
    'host-api-loopback-bind',
    'host-api-session-token',
  ].includes(check.id));
  const dangerousEnvCheck = baseline.checks.find((check) => check.id === 'dangerous-security-env');
  const appIsolationFailed = hasFailed(isolationChecks) || options.preloadApiWhitelistEnforced === false;
  const localConnectionFailed = hasFailed(localConnectionChecks) || options.unauthorizedHostApiRejected === false;
  const communicationChannelFailed = options.preloadApiWhitelistEnforced === false;
  const externalLinkPolicyFailed = options.externalLinkPolicyEnabled === false;
  const fileAccessSkipped = options.fileAccessPaths?.length === 0;
  const logProtectionStatus = options.logProtectionEnabled === false || dangerousEnvCheck?.status === 'fail'
    ? 'fail'
    : dangerousEnvCheck?.status === 'warn'
      ? 'warn'
      : 'pass';

  const checks: StartupSecurityCheck[] = [
    {
      id: 'app-isolation',
      status: appIsolationFailed ? 'fail' : 'pass',
      message: appIsolationFailed
        ? '应用隔离异常'
        : '应用隔离正常',
      detail: appIsolationFailed
        ? 'Renderer 隔离、webSecurity 或 preload API 白名单未满足安全要求'
        : undefined,
    },
    {
      id: 'local-connection',
      status: localConnectionFailed ? 'fail' : 'pass',
      message: localConnectionFailed
        ? '本地连接异常'
        : options.allowExternalHostApiBind
          ? '开发者模式局域网访问已启用'
          : '本地连接受保护',
      detail: localConnectionFailed
        ? 'Host API 必须仅监听本机地址，并拒绝未授权请求'
        : options.allowExternalHostApiBind
          ? 'Host API 正在按开发者模式设置监听局域网地址'
        : undefined,
    },
    {
      id: 'communication-channel',
      status: communicationChannelFailed ? 'fail' : 'pass',
      message: communicationChannelFailed ? '通信通道异常' : '通信通道正常',
      detail: communicationChannelFailed
        ? 'preload API 白名单未启用，通信入口可能被绕过'
        : undefined,
    },
    {
      id: 'external-link-policy',
      status: externalLinkPolicyFailed ? 'fail' : 'pass',
      message: externalLinkPolicyFailed ? '外部链接存在风险' : '外部链接受限制',
      detail: externalLinkPolicyFailed
        ? '外部链接策略未启用，可能打开未受限制的外部地址'
        : undefined,
    },
    {
      id: 'file-access',
      status: fileAccessSkipped ? 'skip' : 'pass',
      message: fileAccessSkipped ? '文件访问检查跳过' : '文件访问正常',
      detail: fileAccessSkipped
        ? '未找到可检查的 userData、temp 或 home 路径'
        : undefined,
    },
    {
      id: 'log-protection',
      status: logProtectionStatus,
      message: options.logProtectionEnabled === false
        ? '日志保护异常'
        : dangerousEnvCheck?.status === 'warn'
          ? '日志保护提醒'
          : '日志保护已启用',
      detail: options.logProtectionEnabled === false
        ? '日志保护未启用，异常日志可能缺少安全处理'
        : dangerousEnvCheck?.status === 'warn'
          ? dangerousEnvCheck.message
          : undefined,
    },
  ];

  return {
    ok: checks.every((check) => check.status === 'pass'),
    checks,
  };
}

export function logStartupSecuritySelfCheck(result: StartupSecuritySelfCheckResult): void {
  const failed = result.checks.filter((check) => check.status === 'fail');
  const warned = result.checks.filter((check) => check.status === 'warn');

  if (failed.length === 0 && warned.length === 0) {
    logger.info('[startup-security] Basic startup security self-check passed');
    return;
  }

  for (const check of failed) {
    logger.error(`[startup-security] ${check.id}: ${check.message}`);
  }
  for (const check of warned) {
    logger.warn(`[startup-security] ${check.id}: ${check.message}`);
  }
}

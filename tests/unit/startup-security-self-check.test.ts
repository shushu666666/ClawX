import { describe, expect, it } from 'vitest';
import {
  buildStartupSecurityDisplayChecks,
  runStartupSecuritySelfCheck,
  type StartupSecurityCheck,
} from '@electron/utils/startup-security-self-check';

function findCheck(checks: StartupSecurityCheck[], id: string): StartupSecurityCheck {
  const check = checks.find((entry) => entry.id === id);
  if (!check) {
    throw new Error(`Missing check: ${id}`);
  }
  return check;
}

describe('startup security self-check', () => {
  it('passes the baseline secure startup configuration', () => {
    const result = runStartupSecuritySelfCheck({
      hostApiBindHost: '127.0.0.1',
      hostApiPort: 13210,
      hostApiToken: 'a'.repeat(63) + 'b',
      gatewayBindHost: 'localhost',
      gatewayPort: 18789,
      mainWindowWebPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
      },
      env: {},
    });

    expect(result.ok).toBe(true);
    expect(result.checks.every((check) => check.status === 'pass')).toBe(true);
  });

  it('fails closed when local services or renderer isolation are unsafe', () => {
    const result = runStartupSecuritySelfCheck({
      hostApiBindHost: '0.0.0.0',
      hostApiPort: 13210,
      hostApiToken: '',
      gatewayBindHost: '192.168.1.10',
      gatewayPort: 18789,
      mainWindowWebPreferences: {
        nodeIntegration: true,
        contextIsolation: false,
        webSecurity: false,
      },
      env: {},
    });

    expect(result.ok).toBe(false);
    expect(findCheck(result.checks, 'host-api-loopback-bind').status).toBe('fail');
    expect(findCheck(result.checks, 'host-api-session-token').status).toBe('fail');
    expect(findCheck(result.checks, 'gateway-loopback-bind').status).toBe('fail');
    expect(findCheck(result.checks, 'renderer-node-integration').status).toBe('fail');
    expect(findCheck(result.checks, 'renderer-context-isolation').status).toBe('fail');
    expect(findCheck(result.checks, 'renderer-web-security').status).toBe('fail');
  });

  it('allows Host API public binding when Developer Mode explicitly enables LAN access', () => {
    const result = runStartupSecuritySelfCheck({
      hostApiBindHost: '0.0.0.0',
      hostApiPort: 13210,
      allowExternalHostApiBind: true,
      hostApiToken: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
      gatewayBindHost: '127.0.0.1',
      gatewayPort: 18789,
      mainWindowWebPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
        webSecurity: true,
      },
      env: {},
    });

    expect(result.ok).toBe(true);
    expect(findCheck(result.checks, 'host-api-loopback-bind')).toMatchObject({
      status: 'pass',
      message: expect.stringContaining('allowed by Developer Mode'),
    });
  });

  it('shows Developer Mode LAN access as normal in the startup overlay', () => {
    const result = buildStartupSecurityDisplayChecks({
      hostApiBindHost: '0.0.0.0',
      hostApiPort: 13210,
      allowExternalHostApiBind: true,
      hostApiToken: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
      gatewayBindHost: '127.0.0.1',
      gatewayPort: 18789,
      mainWindowWebPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
        webSecurity: true,
      },
      preloadApiWhitelistEnforced: true,
      externalLinkPolicyEnabled: true,
      fileAccessPaths: ['C:/Users/test/AppData/Roaming/clawx'],
      logProtectionEnabled: true,
      unauthorizedHostApiRejected: true,
      env: {},
    });

    expect(result.ok).toBe(true);
    expect(findCheck(result.checks, 'local-connection')).toMatchObject({
      status: 'pass',
      message: '开发者模式局域网访问已启用',
    });
  });

  it('warns for environment variables that weaken security posture', () => {
    const result = runStartupSecuritySelfCheck({
      hostApiBindHost: '::1',
      hostApiPort: 13210,
      hostApiToken: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
      gatewayBindHost: '[::1]',
      gatewayPort: 18789,
      mainWindowWebPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
      },
      env: {
        ELECTRON_DISABLE_SECURITY_WARNINGS: 'true',
        NODE_TLS_REJECT_UNAUTHORIZED: '0',
      },
    });

    expect(result.ok).toBe(true);
    expect(findCheck(result.checks, 'dangerous-security-env')).toMatchObject({
      status: 'warn',
      message: expect.stringContaining('NODE_TLS_REJECT_UNAUTHORIZED=0'),
    });
  });

  it('builds user-facing checks for the startup overlay', () => {
    const result = buildStartupSecurityDisplayChecks({
      hostApiBindHost: '127.0.0.1',
      hostApiPort: 13210,
      hostApiToken: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
      gatewayBindHost: '127.0.0.1',
      gatewayPort: 18789,
      mainWindowWebPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
      },
      preloadApiWhitelistEnforced: true,
      externalLinkPolicyEnabled: true,
      fileAccessPaths: ['C:/Users/test/AppData/Roaming/clawx'],
      logProtectionEnabled: true,
      unauthorizedHostApiRejected: true,
      env: {},
    });

    expect(result.ok).toBe(true);
    expect(result.checks.map((check) => check.message)).toEqual([
      '应用隔离正常',
      '本地连接受保护',
      '通信通道正常',
      '外部链接受限制',
      '文件访问正常',
      '日志保护已启用',
    ]);
    expect(result.checks.map((check) => check.id)).not.toContain('exec-permission');
  });
});

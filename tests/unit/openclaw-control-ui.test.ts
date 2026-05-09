import { describe, expect, it } from 'vitest';

import { buildOpenClawControlUiUrl } from '@electron/utils/openclaw-control-ui';
import { applyOpenClawControlUiEnabled } from '@electron/utils/openclaw-auth';

describe('buildOpenClawControlUiUrl', () => {
  it('uses the URL fragment for one-time token bootstrap', () => {
    expect(buildOpenClawControlUiUrl(18789, 'clawx-test-token')).toBe(
      'http://127.0.0.1:18789/#token=clawx-test-token',
    );
  });

  it('omits the fragment when the token is blank', () => {
    expect(buildOpenClawControlUiUrl(18789, '   ')).toBe('http://127.0.0.1:18789/');
  });
});

describe('applyOpenClawControlUiEnabled', () => {
  it('disables the OpenClaw Control UI without removing existing gateway settings', () => {
    const result = applyOpenClawControlUiEnabled({
      gateway: {
        mode: 'local',
        auth: { mode: 'token', token: 'secret' },
        controlUi: {
          allowedOrigins: ['file://'],
          basePath: '/console',
        },
      },
    }, false);

    expect(result).toEqual({
      gateway: {
        mode: 'local',
        auth: { mode: 'token', token: 'secret' },
        controlUi: {
          allowedOrigins: ['file://'],
          basePath: '/console',
          enabled: false,
        },
      },
    });
  });

  it('creates gateway.controlUi.enabled for new OpenClaw configs', () => {
    expect(applyOpenClawControlUiEnabled({}, true)).toEqual({
      gateway: {
        mode: 'local',
        controlUi: { enabled: true },
      },
    });
  });
});

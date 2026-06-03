import { describe, expect, it, vi } from 'vitest';
import type { IncomingMessage, ServerResponse } from 'http';

const gateMocks = vi.hoisted(() => {
  class MockLicenseGateError extends Error {
    code = 'not_activated';
    licenseStatus: { status: string; features: Record<string, unknown>; message?: string };

    constructor(state: { status: string; message?: string; features?: Record<string, unknown> }) {
      super(state.message || '未激活');
      this.name = 'LicenseGateError';
      this.licenseStatus = {
        status: state.status,
        features: state.features ?? {},
        message: state.message,
      };
    }
  }

  return {
    MockLicenseGateError,
    assertLicenseActive: vi.fn(async (feature?: string) => {
      if (feature === 'aiChat') {
        return { status: 'active', features: { aiChat: true } };
      }
      throw new MockLicenseGateError({ status: 'not_activated', message: '未激活' });
    }),
  };
});

vi.mock('@electron/services/license/guard', () => ({
  isLicenseEnforcementEnabled: () => true,
  assertLicenseActive: gateMocks.assertLicenseActive,
  LicenseGateError: gateMocks.MockLicenseGateError,
}));

import { enforceLicenseGate } from '@electron/api/license-gate';

function mockResponse() {
  let statusCode = 200;
  let body = '';
  const res = {
    statusCode: 0,
    setHeader: vi.fn(),
    end: (chunk: string) => {
      body = chunk;
    },
  } as unknown as ServerResponse & { _body: string };
  Object.defineProperty(res, 'statusCode', {
    get: () => statusCode,
    set: (v: number) => { statusCode = v; },
  });
  (res as { _getBody: () => string })._getBody = () => body;
  (res as { _getStatus: () => number })._getStatus = () => statusCode;
  return res as ServerResponse & { _getBody: () => string; _getStatus: () => number };
}

describe('license gate', () => {
  it('allows license status without calling assert', async () => {
    gateMocks.assertLicenseActive.mockClear();
    const req = { method: 'GET' } as IncomingMessage;
    const res = mockResponse();
    const blocked = await enforceLicenseGate(req, res, '/api/license/status');
    expect(blocked).toBe(false);
    expect(gateMocks.assertLicenseActive).not.toHaveBeenCalled();
  });

  it('blocks gateway start when license inactive', async () => {
    const req = { method: 'POST' } as IncomingMessage;
    const res = mockResponse();
    const blocked = await enforceLicenseGate(req, res, '/api/gateway/start');
    expect(blocked).toBe(true);
    expect(res._getStatus()).toBe(403);
    const json = JSON.parse(res._getBody()) as { success: boolean; code?: string };
    expect(json.success).toBe(false);
    expect(json.code).toBe('not_activated');
  });

  it('allows chat send when aiChat feature passes', async () => {
    gateMocks.assertLicenseActive.mockResolvedValueOnce({
      status: 'active',
      features: { aiChat: true },
    });
    const req = { method: 'POST' } as IncomingMessage;
    const res = mockResponse();
    const blocked = await enforceLicenseGate(req, res, '/api/chat/send-with-media');
    expect(blocked).toBe(false);
  });
});

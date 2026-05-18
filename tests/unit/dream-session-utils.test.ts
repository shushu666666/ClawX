import { describe, expect, it } from 'vitest';
import {
  buildDreamSessionKey,
  isDreamSessionKey,
  parseDreamSessionKey,
} from '@/stores/chat/dream-session-utils';

describe('dream session utils', () => {
  it('builds and recognizes canonical dream session keys', () => {
    const sessionKey = buildDreamSessionKey('main');

    expect(sessionKey).toBe('agent:main:dream:main');
    expect(isDreamSessionKey(sessionKey)).toBe(true);
    expect(parseDreamSessionKey(sessionKey)).toEqual({
      agentId: 'main',
      sessionId: 'main',
    });
  });

  it('falls back to main when no agent id is provided', () => {
    expect(buildDreamSessionKey('')).toBe('agent:main:dream:main');
    expect(buildDreamSessionKey(undefined)).toBe('agent:main:dream:main');
  });
});

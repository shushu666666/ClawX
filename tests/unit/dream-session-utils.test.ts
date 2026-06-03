import { describe, expect, it } from 'vitest';
import {
  buildDreamSessionKey,
  isDreamSessionKey,
  isDreamSidebarSession,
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

  it('recognizes OpenClaw dream narrative session keys and labels', () => {
    const narrativeKey = 'agent:main:dreaming-narrative-rem-2352e97903aa-1779994992381';
    expect(isDreamSessionKey(narrativeKey)).toBe(true);
    expect(isDreamSidebarSession('agent:main:session-1779995035979', 'Write a dream diary entry from')).toBe(true);
    expect(isDreamSidebarSession('agent:main:session-1779995035979', 'Deep AI Worker')).toBe(false);
  });

  it('falls back to main when no agent id is provided', () => {
    expect(buildDreamSessionKey('')).toBe('agent:main:dream:main');
    expect(buildDreamSessionKey(undefined)).toBe('agent:main:dream:main');
  });
});

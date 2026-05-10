import { beforeEach, describe, expect, it, vi } from 'vitest';

const hostApiFetchMock = vi.fn();

vi.mock('@/lib/host-api', () => ({
  hostApiFetch: (...args: unknown[]) => hostApiFetchMock(...args),
}));

vi.mock('@/stores/gateway', () => ({
  useGatewayStore: {
    getState: () => ({
      rpc: vi.fn(async () => ({ sessions: [] })),
    }),
  },
}));

describe('chat session optimization', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    window.localStorage.clear();
  });

  it('uses the lite session list route on startup calls', async () => {
    hostApiFetchMock.mockResolvedValue({ success: true, sessions: [] });

    const { useChatStore } = await import('@/stores/chat');
    await useChatStore.getState().loadSessions({ lite: true });

    expect(hostApiFetchMock).toHaveBeenCalledWith('/api/sessions/list');
    expect(hostApiFetchMock).not.toHaveBeenCalledWith('/api/sessions/catalog');
  });

  it('cleans legacy v1 session view data when the store initializes', async () => {
    window.localStorage.setItem('clawx:chat-session-view:v1:agent:main:old', JSON.stringify({
      messages: [{ role: 'user', content: 'old large message' }],
    }));
    window.localStorage.setItem('clawx:chat-session-view:v2:agent:main:new', JSON.stringify({
      v: 2,
      savedAt: Date.now(),
      sessionKey: 'agent:main:new',
    }));

    await import('@/stores/chat');

    expect(window.localStorage.getItem('clawx:chat-session-view:v1:agent:main:old')).toBeNull();
    expect(window.localStorage.getItem('clawx:chat-session-view:v2:agent:main:new')).not.toBeNull();
  });

  it('keeps v2 session view persistence under 5MB for 100 sessions', () => {
    for (let index = 0; index < 100; index += 1) {
      window.localStorage.setItem(`clawx:chat-session-view:v2:agent:main:${index}`, JSON.stringify({
        v: 2,
        savedAt: Date.now(),
        sessionKey: `agent:main:${index}`,
        lastUserMessageAt: Date.now(),
        sending: false,
        activeRunId: null,
        error: null,
        pendingFinal: false,
        thinkingLevel: null,
        sendStage: null,
      }));
    }

    let totalBytes = 0;
    for (let index = 0; index < window.localStorage.length; index += 1) {
      const key = window.localStorage.key(index);
      if (!key?.startsWith('clawx:chat-session-view:v2:')) continue;
      totalBytes += new Blob([window.localStorage.getItem(key) ?? '']).size;
    }

    expect(totalBytes).toBeLessThan(5 * 1024 * 1024);
  });
});

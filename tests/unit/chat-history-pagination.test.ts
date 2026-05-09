import { describe, expect, it } from 'vitest';
import { normalizeGatewayHistoryResult } from '@electron/utils/chat-history-payload';
import { dedupeMessagePipeline } from '@/utils/messagePipeline';

const makeMessages = (count: number) => Array.from({ length: count }, (_, index) => ({
  id: `m-${index + 1}`,
  role: index % 2 === 0 ? 'user' : 'assistant',
  content: `message ${index + 1}`,
  timestamp: index + 1,
}));

describe('chat history pagination', () => {
  it('loads the latest 30 messages first when gateway returns full history', () => {
    const page = normalizeGatewayHistoryResult(
      { messages: makeMessages(75) },
      { sessionKey: 'agent:main:main', limit: 30 },
    );

    expect(page.messages).toHaveLength(30);
    expect(page.messages[0]?.id).toBe('m-46');
    expect(page.messages[29]?.id).toBe('m-75');
    expect(page.hasMore).toBe(true);
  });

  it('loads the page before a cursor', () => {
    const firstPage = normalizeGatewayHistoryResult(
      { messages: makeMessages(120) },
      { sessionKey: 'agent:main:main', limit: 30 },
    );
    const previousPage = normalizeGatewayHistoryResult(
      { messages: makeMessages(120) },
      { sessionKey: 'agent:main:main', limit: 30, cursor: firstPage.cursor, direction: 'before' },
    );

    expect(previousPage.messages.map((message) => message.id)).toEqual(
      Array.from({ length: 30 }, (_, index) => `m-${index + 61}`),
    );
    expect(previousPage.hasMore).toBe(true);
  });

  it('does not fabricate extra pages for an empty session', () => {
    const page = normalizeGatewayHistoryResult(
      { messages: [] },
      { sessionKey: 'agent:main:empty', limit: 30 },
    );

    expect(page.messages).toEqual([]);
    expect(page.cursor).toBeNull();
    expect(page.hasMore).toBe(false);
  });

  it('supports deduping prepended messages by id', () => {
    const older = [
      { id: 'm-1', role: 'user' as const, content: 'hello', timestamp: 1 },
      { id: 'm-2', role: 'assistant' as const, content: 'hi there', timestamp: 2 },
    ];
    const newer = [
      { id: 'm-2', role: 'assistant' as const, content: 'hi there', timestamp: 2 },
      { id: 'm-3', role: 'user' as const, content: 'next', timestamp: 3 },
    ];
    const merged = dedupeMessagePipeline([...older, ...newer]);

    expect(merged.map((message) => message.id)).toEqual(['m-1', 'm-2', 'm-3']);
  });
});

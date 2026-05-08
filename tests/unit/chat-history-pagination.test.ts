import { describe, expect, it } from 'vitest';
import { normalizeGatewayHistoryResult } from '@electron/utils/chat-history-payload';

const makeMessages = (count: number) => Array.from({ length: count }, (_, index) => ({
  id: `m-${index + 1}`,
  role: index % 2 === 0 ? 'user' : 'assistant',
  content: `message ${index + 1}`,
  timestamp: index + 1,
}));

describe('chat history pagination', () => {
  it('loads the latest 50 messages first when gateway returns full history', () => {
    const page = normalizeGatewayHistoryResult(
      { messages: makeMessages(75) },
      { sessionKey: 'agent:main:main', limit: 50 },
    );

    expect(page.messages).toHaveLength(50);
    expect(page.messages[0]?.id).toBe('m-26');
    expect(page.messages[49]?.id).toBe('m-75');
    expect(page.hasMore).toBe(true);
  });

  it('loads the page before a cursor', () => {
    const firstPage = normalizeGatewayHistoryResult(
      { messages: makeMessages(120) },
      { sessionKey: 'agent:main:main', limit: 50 },
    );
    const previousPage = normalizeGatewayHistoryResult(
      { messages: makeMessages(120) },
      { sessionKey: 'agent:main:main', limit: 50, cursor: firstPage.cursor, direction: 'before' },
    );

    expect(previousPage.messages.map((message) => message.id)).toEqual(
      Array.from({ length: 50 }, (_, index) => `m-${index + 21}`),
    );
    expect(previousPage.hasMore).toBe(true);
  });

  it('does not fabricate extra pages for an empty session', () => {
    const page = normalizeGatewayHistoryResult(
      { messages: [] },
      { sessionKey: 'agent:main:empty', limit: 50 },
    );

    expect(page.messages).toEqual([]);
    expect(page.cursor).toBeNull();
    expect(page.hasMore).toBe(false);
  });

  it('supports deduping prepended messages by id', () => {
    const current = makeMessages(5).slice(2);
    const previous = makeMessages(3);
    const existingIds = new Set(current.map((message) => message.id));
    const prepended = previous.filter((message) => !existingIds.has(message.id));

    expect([...prepended, ...current].map((message) => message.id)).toEqual([
      'm-1',
      'm-2',
      'm-3',
      'm-4',
      'm-5',
    ]);
  });
});

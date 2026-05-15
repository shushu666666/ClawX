import { describe, expect, it } from 'vitest';
import { normalizeGatewayHistoryResult } from '@electron/utils/chat-history-payload';
import { dedupeMessagePipeline } from '@/utils/messagePipeline';

const makeMessages = (count: number) => Array.from({ length: count }, (_, index) => ({
  id: `m-${index + 1}`,
  role: index % 2 === 0 ? 'user' : 'assistant',
  content: `message ${index + 1}`,
  timestamp: index + 1,
}));

const makeUnevenTurns = () => [
  { id: 'u-1', role: 'user', content: 'user 1', timestamp: 1 },
  { id: 'a-1-1', role: 'assistant', content: 'process 1', timestamp: 2 },
  { id: 'a-1-2', role: 'assistant', content: 'final 1', timestamp: 3 },
  { id: 'u-2', role: 'user', content: 'user 2', timestamp: 4 },
  { id: 'a-2-1', role: 'assistant', content: 'process 2', timestamp: 5 },
  { id: 'u-3', role: 'user', content: 'user 3', timestamp: 6 },
  { id: 'a-3-1', role: 'assistant', content: 'process 3', timestamp: 7 },
  { id: 'a-3-2', role: 'assistant', content: 'process 3b', timestamp: 8 },
  { id: 'a-3-3', role: 'assistant', content: 'final 3', timestamp: 9 },
  { id: 'u-4', role: 'user', content: 'user 4', timestamp: 10 },
  { id: 'a-4-1', role: 'assistant', content: 'final 4', timestamp: 11 },
  { id: 'u-5', role: 'user', content: 'user 5', timestamp: 12 },
  { id: 'a-5-1', role: 'assistant', content: 'final 5', timestamp: 13 },
  { id: 'u-6', role: 'user', content: 'user 6', timestamp: 14 },
  { id: 'a-6-1', role: 'assistant', content: 'process 6', timestamp: 15 },
  { id: 'a-6-2', role: 'assistant', content: 'final 6', timestamp: 16 },
];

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

  it('loads complete turns when turnLimit is provided', () => {
    const page = normalizeGatewayHistoryResult(
      { messages: makeUnevenTurns() },
      { sessionKey: 'agent:main:main', limit: 1000, turnLimit: 5 },
    );

    expect(page.messages.map((message) => message.id)).toEqual([
      'u-2',
      'a-2-1',
      'u-3',
      'a-3-1',
      'a-3-2',
      'a-3-3',
      'u-4',
      'a-4-1',
      'u-5',
      'a-5-1',
      'u-6',
      'a-6-1',
      'a-6-2',
    ]);
    expect(page.cursor).toBe('4:u-2');
    expect(page.hasMore).toBe(true);
  });

  it('loads complete turns before a turn cursor', () => {
    const firstPage = normalizeGatewayHistoryResult(
      { messages: makeUnevenTurns() },
      { sessionKey: 'agent:main:main', limit: 1000, turnLimit: 3 },
    );
    const previousPage = normalizeGatewayHistoryResult(
      { messages: makeUnevenTurns() },
      { sessionKey: 'agent:main:main', limit: 1000, turnLimit: 2, cursor: firstPage.cursor, direction: 'before' },
    );

    expect(firstPage.messages[0]?.id).toBe('u-4');
    expect(previousPage.messages.map((message) => message.id)).toEqual([
      'u-2',
      'a-2-1',
      'u-3',
      'a-3-1',
      'a-3-2',
      'a-3-3',
    ]);
    expect(previousPage.cursor).toBe('4:u-2');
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

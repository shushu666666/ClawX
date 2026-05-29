import { describe, expect, it } from 'vitest';
import {
  CHAT_HISTORY_PAYLOAD_MAX_BYTES,
  estimateJsonBytes,
  normalizeGatewayHistoryResult,
  trimHistoryPageToPayload,
} from '@electron/utils/chat-history-payload';

function makeMessages(count: number) {
  return Array.from({ length: count }, (_, index) => ({
    id: `msg-${index + 1}`,
    role: index % 2 === 0 ? 'user' : 'assistant',
    content: `message ${index + 1}`,
    timestamp: index + 1,
  }));
}

describe('session route history pagination payload guard', () => {
  it('paginates gateway history locally when cursor support is absent', () => {
    const firstPage = normalizeGatewayHistoryResult(
      { messages: makeMessages(200), thinkingLevel: 'high' },
      { sessionKey: 'agent:main:main', limit: 30 },
    );

    expect(firstPage.messages).toHaveLength(30);
    expect(firstPage.messages[0]?.id).toBe('msg-171');
    expect(firstPage.messages[29]?.id).toBe('msg-200');
    expect(firstPage.cursor).toBe('171:msg-171');
    expect(firstPage.hasMore).toBe(true);

    const previousPage = normalizeGatewayHistoryResult(
      { messages: makeMessages(200), thinkingLevel: 'high' },
      { sessionKey: 'agent:main:main', limit: 30, cursor: firstPage.cursor, direction: 'before' },
    );

    expect(previousPage.messages).toHaveLength(30);
    expect(previousPage.messages[0]?.id).toBe('msg-141');
    expect(previousPage.messages[29]?.id).toBe('msg-170');
    expect(previousPage.cursor).toBe('141:msg-141');
    expect(previousPage.hasMore).toBe(true);
  });

  it('keeps history responses under 2MB and strips base64 image data', () => {
    const base64 = 'a'.repeat(256 * 1024);
    const page = trimHistoryPageToPayload(
      {
        messages: Array.from({ length: 50 }, (_, index) => ({
          id: `image-${index}`,
          role: 'user',
          timestamp: index,
          content: [
            {
              type: 'image',
              source: {
                type: 'base64',
                media_type: 'image/png',
                data: base64,
              },
            },
          ],
        })),
        thinkingLevel: null,
        cursor: '0:image-0',
        hasMore: false,
      },
      { success: true, resolved: true },
    );

    const response = {
      success: true,
      resolved: true,
      messages: page.messages,
      thinkingLevel: page.thinkingLevel,
      cursor: page.cursor,
      hasMore: page.hasMore,
    };

    expect(estimateJsonBytes(response)).toBeLessThanOrEqual(CHAT_HISTORY_PAYLOAD_MAX_BYTES);
    expect(JSON.stringify(response)).not.toContain(base64);
    expect(page.messages[0]?.content).toEqual([
      {
        type: 'image',
        source: {
          type: 'url',
          url: 'clawx-stripped-base64://image/png',
          media_type: 'image/png',
          stripped: true,
        },
      },
    ]);
  });

  it('preserves inline base64 image data when the page fits the budget', () => {
    const base64 = 'a'.repeat(80 * 1024); // ~80KB image, comfortably under 2MB
    const page = trimHistoryPageToPayload(
      {
        messages: [
          {
            id: 'image-flat',
            role: 'user',
            timestamp: 1,
            content: [
              { type: 'text', text: '识别下图片是什么内容' },
              { type: 'image', mimeType: 'image/jpeg', data: base64 },
            ],
          },
          {
            id: 'image-source',
            role: 'user',
            timestamp: 2,
            content: [
              { type: 'image', source: { type: 'base64', media_type: 'image/png', data: base64 } },
            ],
          },
        ],
        thinkingLevel: null,
        cursor: '1:image-flat',
        hasMore: false,
      },
      { success: true, resolved: true },
    );

    expect(page.payloadTruncated).toBe(false);
    // Both image payloads must survive intact so the UI can render thumbnails.
    expect(JSON.stringify(page.messages)).toContain(base64);
    const flat = page.messages[0]?.content as Array<Record<string, unknown>>;
    expect(flat[1]?.data).toBe(base64);
    const sourced = page.messages[1]?.content as Array<Record<string, unknown>>;
    expect((sourced[0]?.source as Record<string, unknown>)?.data).toBe(base64);
  });

  it('returns a cursor for the oldest retained message after payload trimming', () => {
    const page = trimHistoryPageToPayload(
      {
        messages: Array.from({ length: 6 }, (_, index) => ({
          id: `large-${index + 1}`,
          role: 'assistant',
          timestamp: index + 1,
          content: 'large message '.repeat(200),
        })),
        thinkingLevel: null,
        cursor: '1:large-1',
        hasMore: false,
      },
      { success: true },
      9_000,
    );

    expect(page.payloadTruncated).toBe(true);
    expect(page.hasMore).toBe(true);
    expect(page.messages.map((message) => message.id)).toEqual(['large-6']);
    expect(page.messages[0]?._payloadOmitted).toBe(true);
    expect(page.cursor).toBe('6:large-6');
  });
});

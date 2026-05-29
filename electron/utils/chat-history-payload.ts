const HISTORY_PAYLOAD_MAX_BYTES = 2 * 1024 * 1024;
const HISTORY_PAYLOAD_HEADROOM_BYTES = 8 * 1024;
const LARGE_INLINE_STRING_CHARS = 32 * 1024;

export const CHAT_HISTORY_DEFAULT_LIMIT = 30;
export const CHAT_HISTORY_MAX_LIMIT = 1_000;
export const CHAT_HISTORY_DEFAULT_TURN_LIMIT = 5;
export const CHAT_HISTORY_PAYLOAD_MAX_BYTES = HISTORY_PAYLOAD_MAX_BYTES;

export type ChatHistoryDirection = 'tail' | 'before';

export type ChatHistoryPage = {
  messages: Array<Record<string, unknown>>;
  thinkingLevel: string | null;
  cursor: string | null;
  hasMore: boolean;
};

export type ChatHistoryRequest = {
  sessionKey?: string;
  limit?: number;
  turnLimit?: number;
  cursor?: string | null;
  direction?: ChatHistoryDirection;
};

export function normalizeChatHistoryLimit(value: unknown): number {
  const requested = typeof value === 'number' && Number.isFinite(value)
    ? Math.trunc(value)
    : CHAT_HISTORY_DEFAULT_LIMIT;
  return Math.min(Math.max(requested, 1), CHAT_HISTORY_MAX_LIMIT);
}

export function normalizeChatHistoryTurnLimit(value: unknown): number | null {
  if (value == null) return null;
  const requested = typeof value === 'number' && Number.isFinite(value)
    ? Math.trunc(value)
    : CHAT_HISTORY_DEFAULT_TURN_LIMIT;
  return Math.min(Math.max(requested, 1), 50);
}

export function buildHistoryCursor(message: Record<string, unknown>): string {
  const ts = message.timestamp;
  const id = message.id;
  return `${ts ?? 0}:${id ?? ''}`;
}

export function parseHistoryCursor(cursor: string): { timestamp: number; id: string } | null {
  const separatorIndex = cursor.indexOf(':');
  if (separatorIndex < 0) return null;
  const tsPart = cursor.slice(0, separatorIndex);
  const idPart = cursor.slice(separatorIndex + 1);
  const timestamp = Number(tsPart);
  if (!Number.isFinite(timestamp)) return null;
  return { timestamp, id: idPart };
}

export function estimateJsonBytes(value: unknown): number {
  try {
    return Buffer.byteLength(JSON.stringify(value), 'utf8');
  } catch {
    return 1024;
  }
}

function looksLikeBase64Payload(value: string): boolean {
  if (value.startsWith('data:') && value.includes(';base64,')) return true;
  if (value.length < 512) return false;
  return /^[A-Za-z0-9+/=\r\n]+$/.test(value);
}

function trimLargeString(value: string): string {
  if (value.length <= LARGE_INLINE_STRING_CHARS && !looksLikeBase64Payload(value)) {
    return value;
  }
  if (looksLikeBase64Payload(value)) {
    return `[base64 payload omitted: ${value.length} chars]`;
  }
  return `${value.slice(0, LARGE_INLINE_STRING_CHARS)}\n[message content truncated: ${value.length} chars]`;
}

function sanitizeContentBlock(block: Record<string, unknown>): Record<string, unknown> {
  if (block.type === 'image') {
    const source = block.source && typeof block.source === 'object' && !Array.isArray(block.source)
      ? block.source as Record<string, unknown>
      : null;
    if (source?.type === 'base64') {
      return {
        ...block,
        source: {
          type: 'url',
          url: `clawx-stripped-base64://${source.media_type || block.mimeType || 'image/jpeg'}`,
          media_type: source.media_type,
          stripped: true,
        },
      };
    }
    if (typeof block.data === 'string' && looksLikeBase64Payload(block.data)) {
      const { data: _data, ...rest } = block;
      return {
        ...rest,
        _strippedBase64: true,
        _strippedMimeType: block.mimeType || 'image/jpeg',
      };
    }
  }

  return sanitizeLargeFields(block) as Record<string, unknown>;
}

function sanitizeLargeFields(value: unknown): unknown {
  if (typeof value === 'string') {
    return trimLargeString(value);
  }
  if (Array.isArray(value)) {
    return value.map((entry) => {
      if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
        return sanitizeContentBlock(entry as Record<string, unknown>);
      }
      return sanitizeLargeFields(entry);
    });
  }
  if (!value || typeof value !== 'object') {
    return value;
  }

  const output: Record<string, unknown> = {};
  for (const [key, fieldValue] of Object.entries(value as Record<string, unknown>)) {
    if (
      typeof fieldValue === 'string'
      && (key === 'data' || key.toLowerCase().includes('base64'))
      && looksLikeBase64Payload(fieldValue)
    ) {
      output[key] = `[base64 payload omitted: ${fieldValue.length} chars]`;
      continue;
    }
    output[key] = sanitizeLargeFields(fieldValue);
  }
  return output;
}

export function sanitizeHistoryMessage(message: Record<string, unknown>): Record<string, unknown> {
  return sanitizeLargeFields(message) as Record<string, unknown>;
}

function makeTinyMessage(message: Record<string, unknown>): Record<string, unknown> {
  return {
    id: message.id,
    role: message.role,
    timestamp: message.timestamp,
    content: '[message omitted because it exceeds the history payload limit]',
    _payloadOmitted: true,
  };
}

export function trimHistoryPageToPayload(
  page: ChatHistoryPage,
  envelope?: Record<string, unknown>,
  maxBytes = HISTORY_PAYLOAD_MAX_BYTES,
): ChatHistoryPage & { payloadBytes: number; payloadTruncated: boolean } {
  const budget = Math.max(1024, maxBytes - HISTORY_PAYLOAD_HEADROOM_BYTES);
  const messages: Array<Record<string, unknown>> = [];
  let payloadTruncated = false;

  const buildPayload = (candidateMessages: Array<Record<string, unknown>>, cursor = page.cursor) => ({
    ...(envelope ?? {}),
    messages: candidateMessages,
    thinkingLevel: page.thinkingLevel,
    cursor,
    hasMore: page.hasMore || payloadTruncated,
  });

  // Fast path: if the full, unmodified page already fits the budget, return it
  // verbatim. Stripping base64 image data is purely a last resort for oversized
  // payloads — applying it unconditionally destroyed inline image previews
  // (the data is gone with no on-disk path to recover from), so normal-sized
  // chats with a few images would lose their thumbnails on history reload.
  const fullCursor = page.messages.length > 0 ? buildHistoryCursor(page.messages[0]) : null;
  const fullPayloadBytes = estimateJsonBytes(buildPayload(page.messages, fullCursor));
  if (fullPayloadBytes <= budget) {
    return {
      messages: page.messages,
      thinkingLevel: page.thinkingLevel,
      cursor: fullCursor,
      hasMore: page.hasMore,
      payloadBytes: fullPayloadBytes,
      payloadTruncated: false,
    };
  }

  // Oversized: iterate from newest to oldest so that when the budget is exceeded,
  // older messages are dropped rather than newer ones.  Dropped older
  // messages remain reachable via load-more pagination.
  for (let index = page.messages.length - 1; index >= 0; index -= 1) {
    const message = page.messages[index];
    const sanitized = sanitizeHistoryMessage(message);
    let candidate = [sanitized, ...messages];
    if (estimateJsonBytes(buildPayload(candidate)) <= budget) {
      messages.unshift(sanitized);
      continue;
    }

    const tiny = makeTinyMessage(message);
    candidate = [tiny, ...messages];
    if (estimateJsonBytes(buildPayload(candidate)) <= budget) {
      messages.unshift(tiny);
    }
    payloadTruncated = true;
    break;
  }

  const nextCursor = messages.length > 0 ? buildHistoryCursor(messages[0]) : null;
  const payload = buildPayload(messages, nextCursor);
  return {
    messages,
    thinkingLevel: page.thinkingLevel,
    cursor: nextCursor,
    hasMore: page.hasMore || payloadTruncated,
    payloadBytes: estimateJsonBytes(payload),
    payloadTruncated,
  };
}

export function paginateHistoryMessages(
  allMessages: Array<Record<string, unknown>>,
  request: ChatHistoryRequest,
  thinkingLevel: string | null,
): ChatHistoryPage {
  const limit = normalizeChatHistoryLimit(request.limit);
  const cursor = typeof request.cursor === 'string' && request.cursor.length > 0 ? request.cursor : null;
  const direction = request.direction === 'before' ? 'before' : 'tail';
  const cursorTarget = cursor ? parseHistoryCursor(cursor) : null;

  let endExclusive = allMessages.length;
  if (cursorTarget && direction === 'before') {
    const cursorIndex = allMessages.findIndex((message) => {
      const ts = typeof message.timestamp === 'number' ? message.timestamp : 0;
      const id = typeof message.id === 'string' ? message.id : '';
      return ts === cursorTarget.timestamp && id === cursorTarget.id;
    });
    if (cursorIndex >= 0) {
      endExclusive = cursorIndex;
    }
  }

  const start = Math.max(0, endExclusive - limit);
  const messages = allMessages.slice(start, endExclusive);
  return {
    messages,
    thinkingLevel,
    cursor: messages.length > 0 ? buildHistoryCursor(messages[0]) : null,
    hasMore: start > 0,
  };
}

function isUserHistoryMessage(message: Record<string, unknown> | undefined): boolean {
  return message?.role === 'user';
}

export function paginateHistoryTurns(
  allMessages: Array<Record<string, unknown>>,
  request: ChatHistoryRequest,
  thinkingLevel: string | null,
): ChatHistoryPage {
  const turnLimit = normalizeChatHistoryTurnLimit(request.turnLimit);
  if (turnLimit == null) {
    return paginateHistoryMessages(allMessages, request, thinkingLevel);
  }

  const cursor = typeof request.cursor === 'string' && request.cursor.length > 0 ? request.cursor : null;
  const direction = request.direction === 'before' ? 'before' : 'tail';
  const cursorTarget = cursor ? parseHistoryCursor(cursor) : null;

  let endExclusive = allMessages.length;
  if (cursorTarget && direction === 'before') {
    const cursorIndex = allMessages.findIndex((message) => {
      const ts = typeof message.timestamp === 'number' ? message.timestamp : 0;
      const id = typeof message.id === 'string' ? message.id : '';
      return ts === cursorTarget.timestamp && id === cursorTarget.id;
    });
    if (cursorIndex >= 0) {
      endExclusive = cursorIndex;
    }
  }

  const userIndexes: number[] = [];
  for (let index = 0; index < endExclusive; index += 1) {
    if (isUserHistoryMessage(allMessages[index])) {
      userIndexes.push(index);
    }
  }

  if (userIndexes.length === 0) {
    return paginateHistoryMessages(allMessages.slice(0, endExclusive), { ...request, cursor: null }, thinkingLevel);
  }

  const startUserCursor = Math.max(0, userIndexes.length - turnLimit);
  const start = userIndexes[startUserCursor];
  const messages = allMessages.slice(start, endExclusive);

  return {
    messages,
    thinkingLevel,
    cursor: messages.length > 0 ? buildHistoryCursor(messages[0]) : null,
    hasMore: start > 0,
  };
}

export function normalizeGatewayHistoryResult(
  result: unknown,
  request: ChatHistoryRequest,
): ChatHistoryPage {
  const data = result && typeof result === 'object' && !Array.isArray(result)
    ? result as Record<string, unknown>
    : {};
  const rawMessages = Array.isArray(data.messages)
    ? data.messages.filter((message): message is Record<string, unknown> => (
        !!message && typeof message === 'object' && !Array.isArray(message)
      ))
    : [];
  const thinkingLevel = typeof data.thinkingLevel === 'string' ? data.thinkingLevel : null;
  const gatewayCursor = typeof data.cursor === 'string' ? data.cursor : null;
  const gatewayHasMore = data.hasMore === true;
  const gatewayProvidedPaging = 'cursor' in data || 'hasMore' in data;

  if (gatewayProvidedPaging) {
    if (request.turnLimit != null) {
      const page = paginateHistoryTurns(rawMessages, { ...request, cursor: null }, thinkingLevel);
      return {
        ...page,
        hasMore: gatewayHasMore || page.hasMore,
      };
    }
    return {
      messages: rawMessages,
      thinkingLevel,
      cursor: gatewayCursor,
      hasMore: gatewayHasMore,
    };
  }

  return request.turnLimit != null
    ? paginateHistoryTurns(rawMessages, request, thinkingLevel)
    : paginateHistoryMessages(rawMessages, request, thinkingLevel);
}

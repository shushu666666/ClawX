import type { RawMessage } from '@/stores/chat';
import { extractText } from './message-utils';
import type { ActiveTurnViewModel, ChatListItem } from './transcript-types';

export type ChatSearchMatch = {
  itemKey: string;
  itemIndex: number;
  messageIds: string[];
  matchOrdinal: number;
  text: string;
};

function normalizeSearchText(value: string): string {
  return value.trim().toLocaleLowerCase();
}

function countSearchOccurrences(text: string, normalizedQuery: string): number {
  if (!normalizedQuery) return 0;
  const normalizedText = normalizeSearchText(text);
  let count = 0;
  let cursor = 0;

  while (cursor < normalizedText.length) {
    const nextIndex = normalizedText.indexOf(normalizedQuery, cursor);
    if (nextIndex < 0) break;
    count += 1;
    cursor = nextIndex + normalizedQuery.length;
  }

  return count;
}

export function buildMessageSearchText(message: RawMessage | null | undefined): string {
  if (!message) return '';
  if (message.role !== 'user' && message.role !== 'assistant') return '';

  return extractText(message).trim();
}

function buildActiveTurnSearchText(activeTurn: ActiveTurnViewModel | null): string {
  if (!activeTurn) return '';

  const parts = [
    buildMessageSearchText(activeTurn.userMessage),
    buildMessageSearchText(activeTurn.finalMessage),
    buildMessageSearchText(activeTurn.finalStreamingMessage),
  ];

  return parts.filter(Boolean).join('\n');
}

function getMessageId(message: RawMessage | null | undefined): string | null {
  return typeof message?.id === 'string' && message.id.trim() ? message.id : null;
}

function getActiveTurnMessageIds(activeTurn: ActiveTurnViewModel | null): string[] {
  if (!activeTurn) return [];
  return [
    getMessageId(activeTurn.userMessage),
    getMessageId(activeTurn.finalMessage),
    getMessageId(activeTurn.finalStreamingMessage),
  ].filter((id): id is string => !!id);
}

function buildItemSearchPayload(item: ChatListItem, activeTurn: ActiveTurnViewModel | null): { text: string; messageIds: string[] } {
  if (item.type === 'history') {
    if (item.item.type === 'message') {
      return {
        text: buildMessageSearchText(item.item.message),
        messageIds: [getMessageId(item.item.message)].filter((id): id is string => !!id),
      };
    }

    return {
      text: [
        buildMessageSearchText(item.item.userMessage),
        buildMessageSearchText(item.item.finalMessage),
      ].filter(Boolean).join('\n'),
      messageIds: [
        getMessageId(item.item.userMessage),
        getMessageId(item.item.finalMessage),
      ].filter((id): id is string => !!id),
    };
  }

  if (item.type === 'active-turn') {
    return {
      text: buildActiveTurnSearchText(activeTurn),
      messageIds: getActiveTurnMessageIds(activeTurn),
    };
  }

  if (item.type === 'streaming-final') {
    return {
      text: buildMessageSearchText(item.message),
      messageIds: [getMessageId(item.message)].filter((id): id is string => !!id),
    };
  }

  return { text: '', messageIds: [] };
}

export function buildChatSearchMatches(
  chatListItems: ChatListItem[],
  activeTurn: ActiveTurnViewModel | null,
  query: string,
): ChatSearchMatch[] {
  const normalizedQuery = normalizeSearchText(query);
  if (!normalizedQuery) return [];

  const matches: ChatSearchMatch[] = [];
  chatListItems.forEach((item, itemIndex) => {
    const { text, messageIds } = buildItemSearchPayload(item, activeTurn);
    if (!text) return;

    const occurrenceCount = countSearchOccurrences(text, normalizedQuery);
    for (let occurrenceIndex = 0; occurrenceIndex < occurrenceCount; occurrenceIndex += 1) {
      matches.push({
        itemKey: item.key,
        itemIndex,
        messageIds,
        matchOrdinal: occurrenceIndex,
        text,
      });
    }
  });

  return matches;
}

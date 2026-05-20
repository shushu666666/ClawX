import { describe, expect, it } from 'vitest';
import {
  buildChatSearchMatches,
  buildMessageSearchText,
} from '@/pages/Chat/chat-search';
import type { ChatListItem } from '@/pages/Chat/transcript-types';
import type { RawMessage } from '@/stores/chat';

function userMessage(id: string, content: string): RawMessage {
  return {
    id,
    role: 'user',
    content,
    timestamp: 1_800_000_000,
  };
}

function assistantMessage(id: string, content: RawMessage['content']): RawMessage {
  return {
    id,
    role: 'assistant',
    content,
    timestamp: 1_800_000_001,
  };
}

describe('chat search', () => {
  it('matches regular user and assistant message text case-insensitively', () => {
    const items: ChatListItem[] = [
      {
        type: 'history',
        key: 'user-1',
        item: {
          type: 'message',
          key: 'user-1',
          message: userMessage('user-1', 'Please review the Launch checklist.'),
        },
      },
      {
        type: 'history',
        key: 'assistant-1',
        item: {
          type: 'message',
          key: 'assistant-1',
          message: assistantMessage('assistant-1', 'The release notes are ready.'),
        },
      },
    ];

    expect(buildChatSearchMatches(items, null, 'launch')).toMatchObject([
      { itemKey: 'user-1', itemIndex: 0 },
    ]);
    expect(buildChatSearchMatches(items, null, 'RELEASE')).toMatchObject([
      { itemKey: 'assistant-1', itemIndex: 1 },
    ]);
  });

  it('counts each keyword occurrence as a search match', () => {
    const items: ChatListItem[] = [
      {
        type: 'history',
        key: 'assistant-1',
        item: {
          type: 'message',
          key: 'assistant-1',
          message: assistantMessage('assistant-1', 'Needle appears, and needle appears again.'),
        },
      },
    ];

    expect(buildChatSearchMatches(items, null, 'needle')).toMatchObject([
      { itemKey: 'assistant-1', itemIndex: 0, matchOrdinal: 0 },
      { itemKey: 'assistant-1', itemIndex: 0, matchOrdinal: 1 },
    ]);
    expect(buildChatSearchMatches(items, null, 'needle')).toHaveLength(2);
  });

  it('excludes thinking text, attachment names, and tool names from the search text', () => {
    const message = assistantMessage('assistant-tools', [
      { type: 'thinking', thinking: 'Inspecting hidden reasoning trail.' },
      { type: 'tool_use', id: 'tool-1', name: 'read_file', input: { path: 'src/demo.ts' } },
      { type: 'text', text: 'Visible answer.' },
    ]);
    message._attachedFiles = [
      {
        fileName: 'quarterly-plan.pdf',
        mimeType: 'application/pdf',
        fileSize: 1234,
        preview: null,
      },
    ];

    const searchText = buildMessageSearchText(message);

    expect(searchText).toBe('Visible answer.');
    expect(searchText).not.toContain('Inspecting hidden reasoning trail.');
    expect(searchText).not.toContain('read_file');
    expect(searchText).not.toContain('quarterly-plan.pdf');
  });

  it('does not match non-rendered process text, tool details, or attachment metadata', () => {
    const message = assistantMessage('assistant-tools', [
      { type: 'thinking', thinking: 'Hidden nebula reasoning.' },
      { type: 'tool_use', id: 'tool-1', name: 'hidden_search_tool', input: { query: 'private comet' } },
      { type: 'text', text: 'Visible comet answer.' },
    ]);
    message._attachedFiles = [
      {
        fileName: 'hidden-nebula.pdf',
        mimeType: 'application/pdf',
        fileSize: 1234,
        preview: null,
      },
    ];

    const items: ChatListItem[] = [
      {
        type: 'history',
        key: 'assistant-tools',
        item: {
          type: 'message',
          key: 'assistant-tools',
          message,
        },
      },
    ];

    expect(buildChatSearchMatches(items, null, 'visible comet')).toMatchObject([
      { itemKey: 'assistant-tools', itemIndex: 0 },
    ]);
    expect(buildChatSearchMatches(items, null, 'hidden nebula')).toEqual([]);
    expect(buildChatSearchMatches(items, null, 'hidden_search_tool')).toEqual([]);
    expect(buildChatSearchMatches(items, null, 'private comet')).toEqual([]);
  });

  it('returns no matches for empty queries and missing text', () => {
    const items: ChatListItem[] = [
      {
        type: 'typing',
        key: 'typing:agent:main:main',
      },
    ];

    expect(buildChatSearchMatches(items, null, '')).toEqual([]);
    expect(buildChatSearchMatches(items, null, 'anything')).toEqual([]);
  });

  it('matches grouped turn content as a single searchable list item', () => {
    const items: ChatListItem[] = [
      {
        type: 'history',
        key: 'turn-1',
        item: {
          type: 'turn',
          key: 'turn-1',
          userMessage: userMessage('turn-user', 'Start the deployment.'),
          intermediateMessages: [
            assistantMessage('turn-process', [
              { type: 'thinking', thinking: 'Checking deploy logs.' },
            ]),
          ],
          finalMessage: assistantMessage('turn-final', 'Deployment finished successfully.'),
        },
      },
    ];

    expect(buildChatSearchMatches(items, null, 'deployment finished')).toMatchObject([
      { itemKey: 'turn-1', itemIndex: 0 },
    ]);
    expect(buildChatSearchMatches(items, null, 'deploy logs')).toEqual([]);
  });
});

import { describe, expect, it } from 'vitest';
import {
  enrichToolResultAttachments,
  enrichCachedAttachments,
  filterMessages,
  dedupeAssistantMessages,
  normalizeAssistantStreamText,
  isInternalMessage,
  isPreCompactionMemoryFlushPrompt,
  normalizeToolResultMessages,
  normalizeMessagePipeline,
  normalizeDisplayHistoryPipeline,
  filterMessagePipeline,
  dedupeMessagePipeline,
  isSettledFinalAssistantMessage,
  extractMediaRefs,
  mergeEquivalentAttachedFiles,
} from '@/utils/messagePipeline';
import type { ContentBlock, RawMessage } from '@/stores/chat/types';

const VISIBLE_LYRICS_REPLY = '哈哈 好吧，我孤陋寡闻了 😂 哪首歌的？';
const LEAKED_ASSISTANT_REASONING_TEXT = [
  'The user said "当然是歌词" (of course it\'s lyrics), referring to the phrase "淋漓尽致为你失眠" that I asked about. They\'re confirming it\'s song lyrics. I should engage casually - maybe ask what song or artist it\'s from.',
  VISIBLE_LYRICS_REPLY,
].join('\n');
const LEAKED_ASSISTANT_NO_REPLY_TEXT =
  'The user just sent a simple "哦哦，可以" (oh, ok, that works). This is an acknowledgment response to my earlier message about the session JSONL file. There\'s no specific action needed. I should just reply briefly acknowledging their response or asking if they need anything else.NO_REPLY';
const NO_VISIBLE_ASSISTANT_REPLY_TEXT = '（无可显示回复）';

describe('normalizeAssistantStreamText', () => {
  it('removes markdown bold formatting', () => {
    expect(normalizeAssistantStreamText('**bold text**')).toBe('boldtext');
  });

  it('removes markdown italic formatting', () => {
    expect(normalizeAssistantStreamText('__italic text__')).toBe('italictext');
  });

  it('removes strikethrough', () => {
    expect(normalizeAssistantStreamText('~~strikethrough~~')).toBe('strikethrough');
  });

  it('removes inline code', () => {
    expect(normalizeAssistantStreamText('`inline code`')).toBe('inlinecode');
  });

  it('normalizes whitespace', () => {
    // The original function removes all whitespace
    expect(normalizeAssistantStreamText('hello    world')).toBe('helloworld');
    expect(normalizeAssistantStreamText('hello\n\n\n\nworld')).toBe('helloworld');
  });

  it('handles real streaming output', () => {
    const streaming = 'The deployment finished successfully: build →\n **release**, checksum A B C 123.';
    const final = 'The deployment finished successfully: build → release, checksum ABC123.';
    expect(normalizeAssistantStreamText(streaming)).toBe(normalizeAssistantStreamText(final));
  });
});

describe('isPreCompactionMemoryFlushPrompt', () => {
  it('returns true for memory flush prompts', () => {
    const text = 'Pre-compaction memory flush. Store durable memories only in memory/. reply with NO_REPLY.';
    expect(isPreCompactionMemoryFlushPrompt(text)).toBe(true);
  });

  it('returns false for regular messages', () => {
    expect(isPreCompactionMemoryFlushPrompt('Hello world')).toBe(false);
    expect(isPreCompactionMemoryFlushPrompt('')).toBe(false);
  });
});

describe('isInternalMessage', () => {
  it('marks system messages as internal', () => {
    expect(isInternalMessage({ role: 'system', content: 'any' })).toBe(true);
  });

  it('marks memory flush prompts as internal', () => {
    const text = 'Pre-compaction memory flush. Store durable memories only in memory/. reply with NO_REPLY.';
    expect(isInternalMessage({ role: 'user', content: text })).toBe(true);
  });

  it('marks approved async command completion prompts as internal', () => {
    const text = [
      'An async command the user already approved has completed.',
      'Do not run the command again.',
      'If the task requires more steps, continue from this result before replying to the user.',
      'Only ask the user for help if you are actually blocked.',
      '',
      'Exact completion details:',
      'Exec denied (gateway id=f6dfbccf-e220-4042-9cb1-706d03ef421a, approval-timeout (allowlist-miss)): npm install docx',
      '',
      'Continue the task if needed, then reply to the user in a helpful way.',
      'If it succeeded, share the relevant output.',
      'If it failed, explain what went wrong.',
    ].join('\n');

    expect(isInternalMessage({ role: 'user', content: text })).toBe(true);
  });

  it('marks HEARTBEAT_OK as internal', () => {
    expect(isInternalMessage({ role: 'assistant', content: 'HEARTBEAT_OK' })).toBe(true);
  });

  it('marks NO_REPLY as internal', () => {
    expect(isInternalMessage({ role: 'assistant', content: 'NO_REPLY' })).toBe(true);
  });

  it('marks leaked assistant reasoning ending in NO_REPLY as internal', () => {
    expect(isInternalMessage({ role: 'assistant', content: LEAKED_ASSISTANT_NO_REPLY_TEXT })).toBe(true);
  });

  it('does not mark regular messages as internal', () => {
    expect(isInternalMessage({ role: 'user', content: 'Hello world' })).toBe(false);
    expect(isInternalMessage({ role: 'assistant', content: 'I am an assistant' })).toBe(false);
  });

  it('keeps attachment-only user messages with media refs visible for later enrichment', () => {
    const text = [
      '[media attached 1/2: D:\\AI\\Deep AI Worker\\ClawX\\uploads\\first image.png (image/png)]',
      '[media attached 2/2: D:\\AI\\Deep AI Worker\\ClawX\\uploads\\report final.pdf (application/pdf)]',
    ].join('\n');

    expect(isInternalMessage({ role: 'user', content: text })).toBe(false);
  });
});

describe('filterMessages', () => {
  it('filters out system messages', () => {
    const messages: RawMessage[] = [
      { id: '1', role: 'system', content: 'System message' },
      { id: '2', role: 'user', content: 'User message' },
    ];
    const filtered = filterMessages(messages);
    expect(filtered.map((m) => m.id)).toEqual(['2']);
  });

  it('filters out toolresult messages', () => {
    const messages: RawMessage[] = [
      { id: '1', role: 'user', content: 'User message' },
      { id: '2', role: 'toolresult', content: 'Tool result' },
      { id: '3', role: 'assistant', content: 'Assistant message' },
    ];
    const filtered = filterMessages(messages);
    expect(filtered.map((m) => m.id)).toEqual(['1', '3']);
  });

  it('filters out memory flush prompts', () => {
    const text = 'Pre-compaction memory flush. Store durable memories only in memory/. reply with NO_REPLY.';
    const messages: RawMessage[] = [
      { id: '1', role: 'user', content: text },
      { id: '2', role: 'user', content: 'Real user message' },
    ];
    const filtered = filterMessages(messages);
    expect(filtered.map((m) => m.id)).toEqual(['2']);
  });

  it('filters out approved async command completion prompts', () => {
    const text = [
      'An async command the user already approved has completed.',
      'Do not run the command again.',
      'If the task requires more steps, continue from this result before replying to the user.',
      'Only ask the user for help if you are actually blocked.',
      '',
      'Exact completion details:',
      'Exec denied (gateway id=f6dfbccf-e220-4042-9cb1-706d03ef421a, approval-timeout (allowlist-miss)): npm install docx',
      '',
      'Continue the task if needed, then reply to the user in a helpful way.',
      'If it succeeded, share the relevant output.',
      'If it failed, explain what went wrong.',
    ].join('\n');
    const messages: RawMessage[] = [
      { id: '1', role: 'user', content: text },
      { id: '2', role: 'user', content: 'Real user message' },
    ];

    const filtered = filterMessages(messages);
    expect(filtered.map((m) => m.id)).toEqual(['2']);
  });
});

describe('dedupeAssistantMessages', () => {
  it('dedupes exact duplicates by text', () => {
    const messages: RawMessage[] = [
      { id: 'user-1', role: 'user', content: 'Hello' },
      { id: 'a1', role: 'assistant', content: 'Hello!' },
      { id: 'a2', role: 'assistant', content: 'Hello!' },
    ];
    const deduped = dedupeAssistantMessages(messages);
    expect(deduped).toHaveLength(2);
    // First message is kept (when text matches via normalizeAssistantStreamText)
    expect(deduped[1].id).toBe('a1');
  });

  it('dedupes whitespace-only differences', () => {
    const messages: RawMessage[] = [
      { id: 'user-1', role: 'user', content: 'Summarize deployment status.' },
      {
        id: 'assistant-history',
        role: 'assistant',
        content: [
          { type: 'text', text: 'The deployment finished successfully: build →' },
          { type: 'text', text: ' **release**, checksum A B C 123.' },
        ],
      },
      {
        id: 'assistant-live-final',
        role: 'assistant',
        content: 'The deployment finished successfully: build → release, checksum ABC123.',
      },
    ];
    const deduped = dedupeAssistantMessages(messages);
    expect(deduped).toHaveLength(2);
    // First message is kept (merges attachments from both)
    expect(deduped.map((m) => m.id)).toEqual(['user-1', 'assistant-history']);
  });

  it('dedupes prefix-only duplicates', () => {
    const messages: RawMessage[] = [
      { id: 'user-1', role: 'user', content: 'Tell me a story' },
      { id: 'a1', role: 'assistant', content: 'Once upon a time' },
      { id: 'a2', role: 'assistant', content: 'Once upon a time in a far away land...' },
    ];
    const deduped = dedupeAssistantMessages(messages);
    expect(deduped).toHaveLength(2);
    expect(deduped[1].id).toBe('a2'); // Should prefer the longer one
  });

  it('does not dedupe across user turns', () => {
    const messages: RawMessage[] = [
      { id: 'u1', role: 'user', content: 'First question' },
      { id: 'a1', role: 'assistant', content: 'Answer one' },
      { id: 'u2', role: 'user', content: 'Second question' },
      { id: 'a2', role: 'assistant', content: 'Answer one' }, // Same as a1 but after new user message
    ];
    const deduped = dedupeAssistantMessages(messages);
    expect(deduped).toHaveLength(4); // No deduplication across turns
  });

  it('merges attached files from duplicates', () => {
    const messages: RawMessage[] = [
      { id: 'user-1', role: 'user', content: 'Show me files' },
      {
        id: 'a1',
        role: 'assistant',
        content: 'Here is file 1',
        _attachedFiles: [{ fileName: 'file1.png', mimeType: 'image/png', fileSize: 100, preview: null }],
      },
      {
        id: 'a2',
        role: 'assistant',
        content: 'Here is file 1',
        _attachedFiles: [{ fileName: 'file2.pdf', mimeType: 'application/pdf', fileSize: 200, preview: null }],
      },
    ];
    const deduped = dedupeAssistantMessages(messages);
    expect(deduped).toHaveLength(2);
    expect(deduped[1]._attachedFiles).toHaveLength(2);
  });

  it('keeps candidate when existing is thinking-only and candidate has final text with the same id', () => {
    const messages: RawMessage[] = [
      { id: 'u1', role: 'user', content: 'hi' },
      { id: 'msg_abc', role: 'assistant', content: [{ type: 'thinking', thinking: '...' }] },
      {
        id: 'msg_abc',
        role: 'assistant',
        content: [
          { type: 'thinking', thinking: '...' },
          { type: 'text', text: 'Hello!' },
        ],
      },
    ];
    const deduped = dedupeAssistantMessages(messages);
    expect(deduped).toHaveLength(2);
    const blocks = deduped[1].content as ContentBlock[];
    expect(blocks.find((block) => block.type === 'text')?.text).toBe('Hello!');
  });

  it('keeps richer message when normalized text is equal but candidate has thinking', () => {
    const messages: RawMessage[] = [
      { id: 'u1', role: 'user', content: 'hi' },
      { id: 'a1', role: 'assistant', content: 'Hello world' },
      {
        id: 'a2',
        role: 'assistant',
        content: [
          { type: 'thinking', thinking: '...' },
          { type: 'text', text: 'Hello world' },
        ],
      },
    ];
    const deduped = dedupeAssistantMessages(messages);
    const blocks = deduped[1].content as ContentBlock[];
    expect(Array.isArray(deduped[1].content)).toBe(true);
    expect(blocks.some((block) => block.type === 'thinking')).toBe(true);
  });

  it('does not collapse tool_use-only intermediate messages into finals through empty-prefix matching', () => {
    const messages: RawMessage[] = [
      { id: 'u1', role: 'user', content: 'hi' },
      {
        id: 'a-tool',
        role: 'assistant',
        content: [{ type: 'tool_use', id: 't1', name: 'read', input: {} }],
      },
      {
        id: 'a-final',
        role: 'assistant',
        content: [
          { type: 'thinking', thinking: '...' },
          { type: 'text', text: 'The answer is 42' },
        ],
      },
    ];
    const deduped = dedupeAssistantMessages(messages);
    expect(deduped).toHaveLength(3);
    expect(deduped.map((message) => message.id)).toEqual(['u1', 'a-tool', 'a-final']);
  });
});

describe('mergeEquivalentAttachedFiles', () => {
  it('collapses Gateway internal media aliases into the original uploaded file card', () => {
    const preview = 'data:image/png;base64,abc123';
    const files = mergeEquivalentAttachedFiles([
      {
        fileName: 'image---3bc380e4-09ba-4381-aff6-2a33d22f62b4.png',
        mimeType: 'image/png',
        fileSize: 191_283,
        preview,
        filePath: 'C:\\Users\\Administrator\\.openclaw\\media\\inbound\\image---3bc380e4-09ba-4381-aff6-2a33d22f62b4.png',
      },
      {
        fileName: 'image.png',
        mimeType: 'image/png',
        fileSize: 191_283,
        preview,
        filePath: 'D:\\AI\\Deep AI Worker\\ClawX\\uploads\\image.png',
      },
    ]);

    expect(files).toHaveLength(1);
    expect(files[0]).toMatchObject({
      fileName: 'image.png',
      filePath: 'D:\\AI\\Deep AI Worker\\ClawX\\uploads\\image.png',
      preview,
    });
  });

  it('keeps distinct user files even when their metadata is similar', () => {
    const files = mergeEquivalentAttachedFiles([
      {
        fileName: 'first.png',
        mimeType: 'image/png',
        fileSize: 191_283,
        preview: 'data:image/png;base64,first',
        filePath: 'D:\\uploads\\first.png',
      },
      {
        fileName: 'second.png',
        mimeType: 'image/png',
        fileSize: 191_283,
        preview: 'data:image/png;base64,second',
        filePath: 'D:\\uploads\\second.png',
      },
    ]);

    expect(files.map((file) => file.fileName)).toEqual(['first.png', 'second.png']);
  });
});

describe('isSettledFinalAssistantMessage', () => {
  it('treats stream-delta-snapshot-* messages as unsettled', () => {
    const msg: RawMessage = {
      id: 'stream-delta-snapshot-7',
      role: 'assistant',
      content: 'partial',
    };
    expect(isSettledFinalAssistantMessage(msg)).toBe(false);
  });

  it('treats *-delta-snapshot suffix messages as unsettled', () => {
    const msg: RawMessage = {
      id: 'msg_abc-delta-snapshot',
      role: 'assistant',
      content: 'partial',
    };
    expect(isSettledFinalAssistantMessage(msg)).toBe(false);
  });

  it('treats tool-only content blocks as unsettled', () => {
    const msg: RawMessage = {
      id: 'a',
      role: 'assistant',
      content: [{ type: 'tool_use', id: 't', name: 'x', input: {} }],
    };
    expect(isSettledFinalAssistantMessage(msg)).toBe(false);
  });

  it('treats OpenAI tool_calls-only messages as unsettled', () => {
    const msg: RawMessage & { tool_calls: Array<{ id: string; function: { name: string } }> } = {
      id: 'a',
      role: 'assistant',
      content: '',
      tool_calls: [{ id: 'call-1', function: { name: 'x' } }],
    };
    expect(isSettledFinalAssistantMessage(msg)).toBe(false);
  });

  it('treats stop_reason=tool_use as unsettled even with text', () => {
    const msg: RawMessage = {
      id: 'a',
      role: 'assistant',
      stopReason: 'tool_use',
      content: [{ type: 'text', text: 'I will use a tool' }],
    };
    expect(isSettledFinalAssistantMessage(msg)).toBe(false);
  });

  it('treats snake_case stop_reason=tool_use as unsettled even with text', () => {
    const msg: RawMessage = {
      id: 'a',
      role: 'assistant',
      stop_reason: 'tool_use',
      content: [{ type: 'text', text: 'I will use a tool' }],
    };
    expect(isSettledFinalAssistantMessage(msg)).toBe(false);
  });

  it('treats text without stopReason but with tool blocks as unsettled', () => {
    const msg: RawMessage = {
      id: 'a',
      role: 'assistant',
      content: [
        { type: 'text', text: 'using tool' },
        { type: 'tool_use', id: 't', name: 'x', input: {} },
      ],
    };
    expect(isSettledFinalAssistantMessage(msg)).toBe(false);
  });

  it('treats internal control messages as unsettled', () => {
    expect(isSettledFinalAssistantMessage({ id: 'a', role: 'assistant', content: 'HEARTBEAT_OK' })).toBe(false);
    expect(isSettledFinalAssistantMessage({ id: 'a', role: 'assistant', content: 'NO_REPLY' })).toBe(false);
  });

  it('accepts thinking plus final text as settled', () => {
    const msg: RawMessage = {
      id: 'a',
      role: 'assistant',
      stopReason: 'end_turn',
      content: [
        { type: 'thinking', thinking: '...' },
        { type: 'text', text: 'Final' },
      ],
    };
    expect(isSettledFinalAssistantMessage(msg)).toBe(true);
  });
});

describe('enrichToolResultAttachments', () => {
  it('extracts images from tool_result content', () => {
    const messages: RawMessage[] = [
      {
        id: 'tool-1',
        role: 'toolresult',
        content: [
          {
            type: 'tool_result',
            name: 'read_image',
            content: 'base64data==',
            mimeType: 'image/png',
          },
        ],
      },
      {
        id: 'a1',
        role: 'assistant',
        content: 'Here is the image',
      },
    ];
    const { messages: enriched } = enrichToolResultAttachments(messages);
    expect(enriched[1]._attachedFiles).toBeDefined();
    expect(enriched[1]._attachedFiles).toHaveLength(1);
  });

  it('attaches the deliverable to the final answer, skipping an intermediate cleanup tool-step', () => {
    const messages: RawMessage[] = [
      { id: 'u1', role: 'user', content: 'generate the file' },
      {
        id: 'tr-write',
        role: 'toolresult',
        toolName: 'output_write',
        content: [{ type: 'text', text: 'Wrote output file to C:\\out\\报表.xlsx\nMEDIA:C:\\out\\报表.xlsx' }],
      },
      // intermediate cleanup step: thinking + tool call, NO text → must NOT grab the file
      {
        id: 'a-cleanup',
        role: 'assistant',
        content: [
          { type: 'thinking', thinking: 'clean temp files' },
          { type: 'tool_use', id: 't-rm', name: 'exec', input: {} },
        ] as unknown as ContentBlock[],
      },
      { id: 'tr-rm', role: 'toolresult', toolName: 'exec', content: [{ type: 'text', text: '(no output)' }] },
      // the visible final answer
      {
        id: 'a-final',
        role: 'assistant',
        content: [
          { type: 'thinking', thinking: '...' },
          { type: 'text', text: '文件已正式输出 ✅' },
        ] as unknown as ContentBlock[],
      },
    ];
    const { messages: enriched } = enrichToolResultAttachments(messages);
    const byId = (id: string) => enriched.find((m) => m.id === id)!;
    expect(byId('a-cleanup')._attachedFiles ?? []).toHaveLength(0);
    expect(byId('a-final')._attachedFiles).toHaveLength(1);
    expect(byId('a-final')._attachedFiles![0].fileName).toBe('报表.xlsx');
  });

  it('uses tool_result details for output files whose stored path has no extension', () => {
    const messages: RawMessage[] = [
      { id: 'u1', role: 'user', content: 'create a markdown deliverable' },
      {
        id: 'tr-write',
        role: 'toolresult',
        toolName: 'output_write',
        content: [{ type: 'text', text: 'Wrote output file to ~/.openclaw/media/tool-file-output/report---uuid\nMEDIA:~/.openclaw/media/tool-file-output/report---uuid' }],
        details: {
          path: '~/.openclaw/media/tool-file-output/report---uuid',
          filename: 'report.md',
          size: 1234,
          media: { mediaUrl: '~/.openclaw/media/tool-file-output/report---uuid' },
        },
      },
      { id: 'a-final', role: 'assistant', content: 'Done.' },
    ];

    const { messages: enriched } = enrichToolResultAttachments(messages);
    expect(enriched[2]._attachedFiles).toEqual([
      expect.objectContaining({
        fileName: 'report.md',
        filePath: '~/.openclaw/media/tool-file-output/report---uuid',
        fileSize: 1234,
        mimeType: 'text/markdown',
      }),
    ]);
  });

  it('falls back to the last assistant when a turn ends with only tool steps (no text answer)', () => {
    const messages: RawMessage[] = [
      { id: 'u1', role: 'user', content: 'make it' },
      {
        id: 'tr-write',
        role: 'toolresult',
        toolName: 'output_write',
        content: [{ type: 'text', text: 'MEDIA:C:\\out\\数据.xlsx' }],
      },
      // turn ends with a tool-only assistant and no final text reply
      {
        id: 'a-toolonly',
        role: 'assistant',
        content: [{ type: 'tool_use', id: 't1', name: 'exec', input: {} }] as unknown as ContentBlock[],
      },
    ];
    const { messages: enriched, pendingAttachments } = enrichToolResultAttachments(messages);
    // nothing dropped: anchored onto the only assistant available
    expect(pendingAttachments).toHaveLength(0);
    expect(enriched.find((m) => m.id === 'a-toolonly')!._attachedFiles).toHaveLength(1);
  });
});

describe('enrichCachedAttachments', () => {
  it('extracts every numbered media ref with spaced and parenthesized paths', () => {
    const refs = extractMediaRefs([
      '[media attached 1/2: D:\\AI\\Deep AI Worker\\ClawX\\uploads\\first image.png (image/png)]',
      '[media attached 2/2: C:\\Users\\Administrator\\Desktop\\slides (draft).pptx (application/vnd.openxmlformats-officedocument.presentationml.presentation) | C:\\Users\\Administrator\\Desktop\\slides (draft).pptx]',
    ].join('\n'));

    expect(refs).toEqual([
      {
        filePath: 'D:\\AI\\Deep AI Worker\\ClawX\\uploads\\first image.png',
        mimeType: 'image/png',
      },
      {
        filePath: 'C:\\Users\\Administrator\\Desktop\\slides (draft).pptx',
        mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      },
    ]);
  });

  it('extracts media refs from message text', () => {
    const messages: RawMessage[] = [
      {
        id: 'a1',
        role: 'assistant',
        content: 'Here is your file: [media attached: /path/to/file.pdf (application/pdf)]',
      },
    ];
    const enriched = enrichCachedAttachments(messages);
    expect(enriched[0]._attachedFiles).toBeDefined();
    expect(enriched[0]._attachedFiles).toHaveLength(1);
    expect(enriched[0]._attachedFiles![0].fileName).toBe('file.pdf');
  });

  it('restores every media attachment from numbered history refs', () => {
    const messages: RawMessage[] = [
      {
        id: 'u1',
        role: 'user',
        content: [
          'Please compare these media files.',
          '[media attached 1/2: D:\\AI\\Deep AI Worker\\ClawX\\uploads\\first image.png (image/png)]',
          '[media attached 2/2: D:\\AI\\Deep AI Worker\\ClawX\\uploads\\report final.pdf (application/pdf)]',
        ].join('\n'),
      },
    ];

    const enriched = enrichCachedAttachments(messages);
    expect(enriched[0]._attachedFiles?.map((file) => file.fileName)).toEqual([
      'first image.png',
      'report final.pdf',
    ]);
  });

  it('restores OpenClaw MediaPath fields from persisted user messages', () => {
    const messages: RawMessage[] = [
      {
        id: 'u-media',
        role: 'user',
        content: '这张图片内容是啥',
        timestamp: 1780104823492,
        MediaPath: '/Users/huochongbo/.openclaw/media/inbound/139bbe13-f253-4969-94e9-f4e7ae774539.png',
        MediaPaths: ['/Users/huochongbo/.openclaw/media/inbound/139bbe13-f253-4969-94e9-f4e7ae774539.png'],
        MediaType: 'image/png',
        MediaTypes: ['image/png'],
      },
    ];

    const enriched = enrichCachedAttachments(messages);
    expect(enriched[0]._attachedFiles).toEqual([
      {
        fileName: '139bbe13-f253-4969-94e9-f4e7ae774539.png',
        mimeType: 'image/png',
        fileSize: 0,
        preview: null,
        filePath: '/Users/huochongbo/.openclaw/media/inbound/139bbe13-f253-4969-94e9-f4e7ae774539.png',
      },
    ]);
  });

  it('uses cached previews for OpenClaw MediaPath fields', () => {
    const filePath = '/Users/test/.openclaw/media/inbound/example.jpg';
    const cache = new Map([
      [filePath, {
        fileName: 'original-name.jpg',
        mimeType: 'image/jpeg',
        fileSize: 42,
        preview: 'data:image/jpeg;base64,abc',
      }],
    ]);
    const messages: RawMessage[] = [
      {
        id: 'u-media',
        role: 'user',
        content: '这张图片内容是啥',
        MediaPaths: [filePath],
        MediaTypes: ['image/jpeg'],
      },
    ];

    const enriched = enrichCachedAttachments(messages, cache);
    expect(enriched[0]._attachedFiles).toEqual([
      {
        fileName: 'original-name.jpg',
        mimeType: 'image/jpeg',
        fileSize: 42,
        preview: 'data:image/jpeg;base64,abc',
        filePath,
      },
    ]);
  });

  it('restores non-image OpenClaw MediaPath fields as regular file attachments', () => {
    const filePath = '/Users/test/.openclaw/media/inbound/specification.pdf';
    const messages: RawMessage[] = [
      {
        id: 'u-document',
        role: 'user',
        content: '帮我看看这个 PDF',
        MediaPath: filePath,
        MediaType: 'application/pdf',
      },
    ];

    const enriched = enrichCachedAttachments(messages);
    expect(enriched[0]._attachedFiles).toEqual([
      {
        fileName: 'specification.pdf',
        mimeType: 'application/pdf',
        fileSize: 0,
        preview: null,
        filePath,
      },
    ]);
  });

  it('keeps legacy media refs compatible when OpenClaw MediaPath fields also exist', () => {
    const legacyPath = '/Users/test/.openclaw/media/legacy-upload.png';
    const openClawPath = '/Users/test/.openclaw/media/inbound/current-upload.jpg';
    const messages: RawMessage[] = [
      {
        id: 'u-mixed-media',
        role: 'user',
        content: [
          'Please compare these images.',
          `[media attached 1/1: ${legacyPath} (image/png) | ${legacyPath}]`,
        ].join('\n'),
        MediaPaths: [openClawPath],
        MediaTypes: ['image/jpeg'],
      },
    ];

    const enriched = enrichCachedAttachments(messages);
    expect(enriched[0]._attachedFiles?.map((file) => ({
      fileName: file.fileName,
      mimeType: file.mimeType,
      filePath: file.filePath,
    }))).toEqual([
      {
        fileName: 'legacy-upload.png',
        mimeType: 'image/png',
        filePath: legacyPath,
      },
      {
        fileName: 'current-upload.jpg',
        mimeType: 'image/jpeg',
        filePath: openClawPath,
      },
    ]);
  });

  it('keeps and restores attachment-only history messages before display filtering', () => {
    const messages: RawMessage[] = [
      {
        id: 'u1',
        role: 'user',
        content: [
          '[media attached 1/2: D:\\AI\\Deep AI Worker\\ClawX\\uploads\\first image.png (image/png)]',
          '[media attached 2/2: D:\\AI\\Deep AI Worker\\ClawX\\uploads\\report final.pdf (application/pdf)]',
        ].join('\n'),
      },
    ];

    const filtered = filterMessagePipeline(normalizeMessagePipeline(messages));
    const enriched = enrichCachedAttachments(filtered);

    expect(enriched).toHaveLength(1);
    expect(enriched[0]._attachedFiles?.map((file) => file.fileName)).toEqual([
      'first image.png',
      'report final.pdf',
    ]);
  });

  it('extracts a raw Windows path with a CJK filename from assistant text', () => {
    const messages: RawMessage[] = [
      {
        id: 'a1',
        role: 'assistant',
        content: [
          { type: 'text', text: '文件已正式输出 ✅\n\nMEDIA:C:\\Users\\test-user\\.openclaw\\media\\tool-file-output\\Top10美股数据---f6eb7444.xlsx\n\n包含 10 只美股的现价' },
        ] as unknown as ContentBlock[],
      },
    ];
    const enriched = enrichCachedAttachments(messages);
    expect(enriched[0]._attachedFiles).toHaveLength(1);
    const file = enriched[0]._attachedFiles![0];
    // Path must NOT be truncated at the first CJK char (was `…\Top10` before the fix)
    expect(file.filePath).toBe('C:\\Users\\test-user\\.openclaw\\media\\tool-file-output\\Top10美股数据---f6eb7444.xlsx');
    expect(file.fileName).toBe('Top10美股数据---f6eb7444.xlsx');
    expect(file.mimeType).toBe('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  });

  it('extracts a raw Unix path with a CJK filename from assistant text', () => {
    const messages: RawMessage[] = [
      {
        id: 'a1',
        role: 'assistant',
        content: 'Saved to /Users/test-user/.openclaw/media/月度报表.pdf',
      },
    ];
    const enriched = enrichCachedAttachments(messages);
    expect(enriched[0]._attachedFiles).toHaveLength(1);
    expect(enriched[0]._attachedFiles![0].filePath).toBe('/Users/test-user/.openclaw/media/月度报表.pdf');
    expect(enriched[0]._attachedFiles![0].mimeType).toBe('application/pdf');
  });

  it('extracts a Mac absolute path from a MEDIA directive', () => {
    const messages: RawMessage[] = [
      {
        id: 'a1',
        role: 'assistant',
        content: 'MEDIA:/Users/test-user/.openclaw/media/tool-file-output/DeepData_商业计划书_v7.0.pptx\n\nready',
      },
    ];

    const enriched = enrichCachedAttachments(messages);
    expect(enriched[0]._attachedFiles).toHaveLength(1);
    expect(enriched[0]._attachedFiles![0]).toEqual(expect.objectContaining({
      filePath: '/Users/test-user/.openclaw/media/tool-file-output/DeepData_商业计划书_v7.0.pptx',
      fileName: 'DeepData_商业计划书_v7.0.pptx',
      mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    }));
  });

  it('restores explicit MEDIA directives with Unix paths from assistant history', () => {
    const filePath = '/Users/huochongbo/.openclaw/workspace/算力市场洞察与趋势研判.pptx';
    const messages: RawMessage[] = [
      {
        id: 'a-media-directive',
        role: 'assistant',
        content: [
          'PPTX 已生成并检查过：',
          '',
          `MEDIA:${filePath}`,
        ].join('\n'),
      },
    ];

    const enriched = enrichCachedAttachments(messages);
    expect(enriched[0]._attachedFiles).toEqual([
      {
        fileName: '算力市场洞察与趋势研判.pptx',
        mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        fileSize: 0,
        preview: null,
        filePath,
      },
    ]);
  });

  it('keeps messages that already have attachments', () => {
    const messages: RawMessage[] = [
      {
        id: 'a1',
        role: 'assistant',
        content: 'Already attached',
        _attachedFiles: [{ fileName: 'existing.pdf', mimeType: 'application/pdf', fileSize: 100, preview: null }],
      },
    ];
    const enriched = enrichCachedAttachments(messages);
    expect(enriched[0]._attachedFiles).toHaveLength(1);
  });
});

describe('normalizeToolResultMessages', () => {
  it('converts toolresult to assistant process message', () => {
    const messages: RawMessage[] = [
      {
        id: 'tool-1',
        role: 'toolresult',
        toolCallId: 'call-123',
        toolName: 'read_file',
        content: 'File contents here',
      },
    ];
    const normalized = normalizeToolResultMessages(messages);
    expect(normalized).toHaveLength(1);
    expect(normalized[0].role).toBe('assistant');
    expect(normalized[0].id).toBe('tool-1-tool-result');
    expect(Array.isArray(normalized[0].content)).toBe(true);
    const block = normalized[0].content![0] as { type: string; name: string; status: string };
    expect(block.type).toBe('tool_result');
    expect(block.name).toBe('read_file');
    expect(block.status).toBe('completed');
  });

  it('converts official tool_result role to assistant process message', () => {
    const messages: RawMessage[] = [
      {
        id: 'tool-1',
        role: 'tool_result',
        toolCallId: 'call-123',
        toolName: 'read_file',
        content: 'File contents here',
      },
    ];
    const normalized = normalizeToolResultMessages(messages);
    expect(normalized).toHaveLength(1);
    expect(normalized[0].role).toBe('assistant');
    expect(normalized[0].id).toBe('tool-1-tool-result');
    const block = normalized[0].content![0] as { type: string; name: string; status: string };
    expect(block).toMatchObject({
      type: 'tool_result',
      name: 'read_file',
      status: 'completed',
    });
  });

  it('handles error status in toolresult', () => {
    const messages: RawMessage[] = [
      {
        id: 'tool-err',
        role: 'toolresult',
        toolCallId: 'call-err',
        toolName: 'failed_tool',
        content: '',
        error: 'Something went wrong',
      },
    ];
    const normalized = normalizeToolResultMessages(messages);
    expect(normalized).toHaveLength(1);
    const block = normalized[0].content![0] as { type: string; status: string };
    expect(block.status).toBe('error');
  });

  it('passes through non-toolresult messages unchanged', () => {
    const messages: RawMessage[] = [
      { id: 'u1', role: 'user', content: 'Hello' },
      { id: 'a1', role: 'assistant', content: 'Hi there' },
    ];
    const normalized = normalizeToolResultMessages(messages);
    expect(normalized).toHaveLength(2);
    expect(normalized[0].role).toBe('user');
    expect(normalized[1].role).toBe('assistant');
  });

  it('extracts aggregated output from details', () => {
    const messages: RawMessage[] = [
      {
        id: 'tool-agg',
        role: 'toolresult',
        toolCallId: 'call-agg',
        toolName: 'search',
        content: 'partial',
        details: { aggregated: 'Full aggregated result here' },
      },
    ];
    const normalized = normalizeToolResultMessages(messages);
    const block = normalized[0].content![0] as { type: string; text: string };
    expect(block.text).toBe('Full aggregated result here');
  });
});

describe('normalizeMessagePipeline', () => {
  it('enriches and normalizes raw messages', () => {
    const messages: RawMessage[] = [
      { id: 'u1', role: 'user', content: 'Run the tool' },
      {
        id: 'tool-1',
        role: 'toolresult',
        toolCallId: 'call-1',
        toolName: 'execute',
        content: 'Done',
      },
      { id: 'a1', role: 'assistant', content: 'Here is the result' },
    ];
    const result = normalizeMessagePipeline(messages);
    expect(result).toHaveLength(3);
    // toolresult is converted to assistant
    expect(result[1].role).toBe('assistant');
    expect(result[2].role).toBe('assistant');
  });

  it('sanitizes assistant text that leaked reasoning before the final answer', () => {
    const messages: RawMessage[] = [
      {
        id: 'assistant-leaked-reasoning',
        role: 'assistant',
        content: LEAKED_ASSISTANT_REASONING_TEXT,
      },
    ];

    const result = normalizeMessagePipeline(messages);
    expect(result[0].content).toBe(VISIBLE_LYRICS_REPLY);
  });
});

describe('normalizeDisplayHistoryPipeline', () => {
  it('keeps official display-normalized user metadata rows visible while removing assistant controls', () => {
    const messages: RawMessage[] = [
      { id: 'u1', role: 'user', content: 'Conversation info already summarized for display' },
      { id: 'a-control', role: 'assistant', content: 'NO_REPLY' },
      { id: 'a1', role: 'assistant', content: 'Visible answer' },
    ];

    const result = normalizeDisplayHistoryPipeline(messages);
    expect(result.map((message) => message.id)).toEqual(['u1', 'a1']);
  });

  it('still normalizes leaked official tool_result rows into process messages', () => {
    const messages: RawMessage[] = [
      {
        id: 'tool-1',
        role: 'tool_result',
        toolCallId: 'call-1',
        toolName: 'search',
        content: 'Done',
      },
    ];

    const result = normalizeDisplayHistoryPipeline(messages);
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      id: 'tool-1-tool-result',
      role: 'assistant',
    });
  });

  it('sanitizes leaked assistant reasoning from history text blocks', () => {
    const messages: RawMessage[] = [
      {
        id: 'assistant-history-leaked-reasoning',
        role: 'assistant',
        content: [
          {
            type: 'text',
            text: LEAKED_ASSISTANT_REASONING_TEXT,
          },
        ],
      },
    ];

    const result = normalizeDisplayHistoryPipeline(messages);
    const blocks = result[0].content as ContentBlock[];
    expect(blocks[0].text).toBe(VISIBLE_LYRICS_REPLY);
  });

  it('filters leaked assistant reasoning when it ends in a control reply', () => {
    const messages: RawMessage[] = [
      {
        id: 'assistant-history-leaked-no-reply',
        role: 'assistant',
        content: LEAKED_ASSISTANT_NO_REPLY_TEXT,
      },
    ];

    const result = normalizeDisplayHistoryPipeline(messages);
    expect(result).toEqual([]);
  });

  it('keeps a visible terminal placeholder for leaked control replies after a visible user turn', () => {
    const messages: RawMessage[] = [
      {
        id: 'user-before-leaked-no-reply',
        role: 'user',
        content: '哦哦，可以',
      },
      {
        id: 'assistant-history-leaked-no-reply',
        role: 'assistant',
        content: LEAKED_ASSISTANT_NO_REPLY_TEXT,
      },
    ];

    const result = normalizeDisplayHistoryPipeline(messages);
    expect(result.map((message) => message.id)).toEqual([
      'user-before-leaked-no-reply',
      'assistant-history-leaked-no-reply',
    ]);
    expect(result[1].content).toBe(NO_VISIBLE_ASSISTANT_REPLY_TEXT);
  });
});

describe('filterMessagePipeline', () => {
  it('filters tool_result and internal messages', () => {
    const messages: RawMessage[] = [
      { id: 'sys', role: 'system', content: 'System prompt' },
      { id: 'u1', role: 'user', content: 'Hello' },
      {
        id: 'tool-1',
        role: 'assistant', // Already normalized from toolresult
        content: [{ type: 'tool_result', name: 'tool', status: 'completed', text: 'result' }],
      },
    ];
    const filtered = filterMessagePipeline(messages);
    // Only user message remains (system filtered, tool_result role messages filtered)
    expect(filtered).toHaveLength(2);
    expect(filtered[0].id).toBe('u1');
  });
});

describe('dedupeMessagePipeline', () => {
  it('deduplicates assistant messages within same turn', () => {
    const messages: RawMessage[] = [
      { id: 'u1', role: 'user', content: 'Question' },
      { id: 'a1', role: 'assistant', content: 'Answer' },
      { id: 'a2', role: 'assistant', content: 'Answer' }, // duplicate
    ];
    const deduped = dedupeMessagePipeline(messages);
    expect(deduped).toHaveLength(2);
  });

  it('is equivalent to dedupeAssistantMessages', () => {
    const messages: RawMessage[] = [
      { id: 'u1', role: 'user', content: 'Q' },
      { id: 'a1', role: 'assistant', content: 'A' },
      { id: 'a2', role: 'assistant', content: 'A' },
    ];
    expect(dedupeMessagePipeline(messages)).toEqual(dedupeAssistantMessages(messages));
  });
});

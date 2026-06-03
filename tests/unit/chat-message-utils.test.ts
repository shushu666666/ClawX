import { describe, expect, it } from 'vitest';
import { extractText, formatTimestamp, isInternalMaintenanceTurnUserMessage } from '@/pages/Chat/message-utils';
import type { RawMessage } from '@/stores/chat';

const FULLY_INJECTED_VISIBLE_TEXT = 'Only this sentence should be shown in chat.';
const VISIBLE_LYRICS_REPLY = '哈哈 好吧，我孤陋寡闻了 😂 哪首歌的？';
const LEAKED_ASSISTANT_REASONING_TEXT = [
  'The user said "当然是歌词" (of course it\'s lyrics), referring to the phrase "淋漓尽致为你失眠" that I asked about. They\'re confirming it\'s song lyrics. I should engage casually - maybe ask what song or artist it\'s from.',
  VISIBLE_LYRICS_REPLY,
].join('\n');
const LEAKED_ASSISTANT_NO_REPLY_TEXT =
  'The user just sent a simple "哦哦，可以" (oh, ok, that works). This is an acknowledgment response to my earlier message about the session JSONL file. There\'s no specific action needed. I should just reply briefly acknowledging their response or asking if they need anything else.NO_REPLY';

describe('chat message utils', () => {
  it('formats chat timestamps by local calendar day with exact times', () => {
    const now = new Date(2026, 3, 28, 12, 0);

    expect(formatTimestamp(new Date(2026, 3, 28, 10, 30).getTime(), now)).toBe('今天 10:30');
    expect(formatTimestamp(Math.floor(new Date(2026, 3, 27, 10, 30).getTime() / 1000), now)).toBe('昨天 10:30');
    expect(formatTimestamp(new Date(2026, 3, 26, 10, 30).getTime(), now)).toBe('2026/4/26 10:30');
  });

  it('uses calendar days instead of elapsed hours for yesterday timestamps', () => {
    const now = new Date(2026, 3, 28, 0, 30);

    expect(formatTimestamp(new Date(2026, 3, 27, 23, 30).getTime(), now)).toBe('昨天 23:30');
  });

  it('surfaces runtime assistant errors that were persisted without content', () => {
    const message: RawMessage = {
      id: 'assistant-runtime-error-1',
      role: 'assistant',
      content: [],
      stopReason: 'error',
      errorMessage: 'Unknown error (no error details in response)',
      timestamp: 1777110442148,
    };

    expect(extractText(message)).toBe('Unknown error (no error details in response)');
  });

  it('keeps contentless assistant messages hidden when they are not runtime errors', () => {
    const message: RawMessage = {
      id: 'assistant-empty-1',
      role: 'assistant',
      content: [],
      timestamp: 1777110442148,
    };

    expect(extractText(message)).toBe('');
  });

  it('strips leaked assistant reasoning preludes from visible assistant text', () => {
    const message: RawMessage = {
      id: 'assistant-leaked-reasoning-1',
      role: 'assistant',
      content: [
        {
          type: 'text',
          text: LEAKED_ASSISTANT_REASONING_TEXT,
        },
      ],
      timestamp: 1777110442148,
    };

    expect(extractText(message)).toBe(VISIBLE_LYRICS_REPLY);
  });

  it('hides leaked assistant reasoning when it ends in a control reply', () => {
    const message: RawMessage = {
      id: 'assistant-leaked-no-reply-1',
      role: 'assistant',
      content: [
        {
          type: 'text',
          text: LEAKED_ASSISTANT_NO_REPLY_TEXT,
        },
      ],
      timestamp: 1777110442148,
    };

    expect(extractText(message)).toBe('');
  });

  it('keeps normal assistant explanations that quote similar wording', () => {
    const text = [
      'The user said "I should ask what song this is from" in the transcript.',
      'This is a visible summary of the conversation.',
    ].join('\n');
    const message: RawMessage = {
      id: 'assistant-visible-summary-1',
      role: 'assistant',
      content: text,
      timestamp: 1777110442148,
    };

    expect(extractText(message)).toBe(text);
  });

  it('hides heartbeat-only prompt injection from user-visible chat text', () => {
    const message: RawMessage = {
      id: 'heartbeat-only-1',
      role: 'user',
      content: [
        {
          type: 'text',
          text: [
            '如果存在 HEARTBEAT.md（工作区上下文），请读取并严格遵循。如果当前没有需要处理的事项，请回复 HEARTBEAT_OK。',
            '读取 HEARTBEAT.md 时，请使用工作区文件 /Users/example/.openclaw/workspace/HEARTBEAT.md。',
            '当前时间：Monday, April 13th, 2026 - 12:04（Asia/Shanghai）',
          ].join('\n'),
        },
      ],
      timestamp: 1713000000,
    };

    expect(extractText(message)).toBe('');
  });

  it('hides system exec and heartbeat maintenance noise in user messages', () => {
    const message: RawMessage = {
      id: 'system-noise-1b',
      role: 'user',
      content: [
        {
          type: 'text',
          text: [
            'System (untrusted): [2026-04-13 12:02:30 GMT+8] Exec completed (tidy-lob, code 0) :: long output here',
            'System (untrusted): [2026-04-13 12:03:01 GMT+8] Exec completed (nimble-d, code 1) :: stack trace here',
            '',
            'Read HEARTBEAT.md if it exists (workspace context). Follow it strictly. Do not infer or repeat old tasks from prior chats. If nothing needs attention, reply HEARTBEAT_OK.',
            'When reading HEARTBEAT.md, use workspace file /Users/example/.openclaw/workspace/HEARTBEAT.md (exact case). Do not read docs/heartbeat.md.',
            'Current time: Monday, April 13th, 2026 - 12:04 (Asia/Shanghai)',
          ].join('\n'),
        },
      ],
      timestamp: 1713000000,
    };

    expect(extractText(message)).toBe('');
    expect(isInternalMaintenanceTurnUserMessage(message)).toBe(true);
  });

  it('hides async command completion heartbeat turns from user-visible chat text', () => {
    const message: RawMessage = {
      id: 'async-exec-heartbeat-1',
      role: 'user',
      content: [
        {
          type: 'text',
          text: [
            'System (untrusted): [2026-04-24 11:42:02 GMT+8] Exec failed (amber-lo, signal SIGTERM) :: Resolved 24 packages in 4.22s Downloading onnxruntime (16.9MiB) Downloading magika (12.7MiB) Downloading numpy (5.0MiB)',
            '',
            'An async command you ran earlier has completed. The result is shown in the system messages above. Handle the result internally. Do not relay it to the user unless explicitly requested.',
            '',
            '\u5f53\u524d\u65f6\u95f4\uff1aFriday, April 24th, 2026 - 11:42\uff08Asia/Shanghai\uff09',
          ].join('\n'),
        },
      ],
      timestamp: 1713920522,
    };

    expect(extractText(message)).toBe('');
    expect(isInternalMaintenanceTurnUserMessage(message)).toBe(true);
  });

  it('hides approved async command completion turns from user-visible chat text', () => {
    const message: RawMessage = {
      id: 'async-exec-approved-completion-1',
      role: 'user',
      content: [
        {
          type: 'text',
          text: [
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
          ].join('\n'),
        },
      ],
      timestamp: 1777084036,
    };

    expect(extractText(message)).toBe('');
    expect(isInternalMaintenanceTurnUserMessage(message)).toBe(true);
  });

  it('hides compacted async command completion turns when system notices are on one line', () => {
    const message: RawMessage = {
      id: 'async-exec-heartbeat-compacted-1',
      role: 'user',
      content: [
        {
          type: 'text',
          text: 'System (untrusted): [2026-04-25 10:26:10 GMT+8] Exec completed (warm-wil, code 0) :: Folder SizeGB Windows 31.12 Users 16.31 System (untrusted): [2026-04-25 10:26:33 GMT+8] Exec completed (warm-nud, code 0) :: .cache 0.71 Downloads 0 An async command you ran earlier has completed. The result is shown in the system messages above. Handle the result internally. Do not relay it to the user unless explicitly requested. Current time: Saturday, April 25th, 2026 - 10:27 (Asia/Shanghai)',
        },
      ],
      timestamp: 1777084036,
    };

    expect(extractText(message)).toBe('');
    expect(isInternalMaintenanceTurnUserMessage(message)).toBe(true);
  });

  it('preserves normal user text that only happens to mention system wording', () => {
    const message: RawMessage = {
      id: 'normal-user-1',
      role: 'user',
      content: '请帮我解释一下 System (untrusted) 这个词是什么意思。',
      timestamp: 1713000001,
    };

    expect(extractText(message)).toBe('请帮我解释一下 System (untrusted) 这个词是什么意思。');
  });
  it('strips injected execution playbook metadata from user-visible text', () => {
    const message: RawMessage = {
      id: 'conversation-metadata-1',
      role: 'user',
      content: [
        {
          type: 'text',
          text: [
            'Sender (untrusted metadata):',
            '```json',
            '{"label":"Deep AI Worker","id":"gateway-client"}',
            '```',
            '',
            '[Wed 2026-04-15 15:43 GMT+8] Conversation info (untrusted metadata): ```json',
            '{"agent":{"id":"ops","name":"Operations","preferredModel":"custom/gpt-5.4"}}',
            '```',
            'Execution playbook:',
            '- You are currently acting as the Operations agent.',
            '- Preferred model: custom/gpt-5.4',
            '- If tools are unavailable, explain the block instead of fabricating.',
            '',
            'What can you do?',
          ].join('\n'),
        },
      ],
      timestamp: 1713000002,
    };

    expect(extractText(message)).toBe('What can you do?');
  });

  it('strips direct execution playbook metadata from user-visible text', () => {
    const message: RawMessage = {
      id: 'conversation-metadata-direct-1',
      role: 'user',
      content: [
        {
          type: 'text',
          text: [
            'Execution playbook:',
            '- 你当前扮演的智能体是 "运营专家"（ID: agent）。',
            '- 优先模型：custom-custombc/qwen3.5-plus',
            '- 如果现有技能、模型或渠道不足以完成流程，请明确指出卡点，不要伪造执行结果。',
            '',
            '你现在是什么模型',
          ].join('\n'),
        },
      ],
      timestamp: 1713000004,
    };

    expect(extractText(message)).toBe('你现在是什么模型');
  });

  it('strips AGENTS, environment, and attachment routing preludes from user-visible text', () => {
    const message: RawMessage = {
      id: 'conversation-metadata-full-prelude-1',
      role: 'user',
      content: [
        {
          type: 'text',
          text: [
            '[media attached 1/2: C:/Users/Administrator/.openclaw/media/inbound/test-image-a.png (image/png)]',
            '[media attached 2/2: C:/Users/Administrator/.openclaw/media/inbound/test-image-b.webp (image/webp)]',
            '# AGENTS.md instructions for D:/AI/Deep AI Worker/ClawX',
            '',
            '<INSTRUCTIONS>',
            'Use the repository playbook before responding.',
            '</INSTRUCTIONS>',
            '<environment_context>',
            '  <cwd>D:/AI/Deep AI Worker/ClawX</cwd>',
            '  <shell>powershell</shell>',
            '</environment_context>',
            'To send an image back, prefer the message tool (media/path/filePath). If you must inline, use MEDIA:https://example.com/image.jpg (spaces ok, quote if needed) or a safe relative path like MEDIA:./image.jpg. Absolute and ~ paths only work when they stay inside your allowed file-read boundary; host file:// URLs are blocked. Keep caption in the text body.',
            'Only the files listed in the current attachment note for this turn are newly uploaded inputs for this request. Do not automatically inspect older uploaded files, prior-turn attachments, or unrelated workspace files unless the user explicitly asks for them or the current file directly points to them.',
            'When the current turn includes uploaded attachments, resolve references like "this", "this file", "this output", "这个", "这个文件", and "这个输出" against the current turn attachment set first. Do not default those references to prior assistant outputs, earlier uploaded files, or historical workspace artifacts.',
            'This turn has 2 uploaded attachments, so stay within that current attachment set unless the user explicitly names an earlier file. Do not summarize prior assistant outputs when the current turn attachment set is present unless the user explicitly asks for that earlier output.',
            'Sender (untrusted metadata):',
            '```json',
            '{"label":"Deep AI Worker","id":"gateway-client","name":"Deep AI Worker"}',
            '```',
            '',
            '[Wed 2026-04-22 19:54 GMT+8] Conversation info (untrusted metadata): ```json',
            '{"agent":{"id":"main","name":"Main Role","preferredModel":"custom-custombc/qwen3.5-plus"}}',
            '```',
            'Execution playbook:',
            '- You are currently acting as "Main Role" (ID: main).',
            '- Preferred model: custom-custombc/qwen3.5-plus',
            '- If tools are unavailable, explain the block instead of fabricating.',
            '',
            FULLY_INJECTED_VISIBLE_TEXT,
          ].join('\n'),
        },
      ],
      timestamp: 1713000008,
    };

    expect(extractText(message)).toBe(FULLY_INJECTED_VISIBLE_TEXT);
  });

  it('keeps attachment-only user turns visible after stripping transport notes', () => {
    const message: RawMessage = {
      id: 'attachment-only-user-turn-1',
      role: 'user',
      content: '[media attached 1/1: C:/Users/Administrator/.openclaw/media/inbound/test-image-a.png (image/png)]',
      _attachedFiles: [
        {
          fileName: 'test-image-a.png',
          mimeType: 'image/png',
          fileSize: 1024,
          preview: null,
          filePath: 'C:/Users/Administrator/.openclaw/media/inbound/test-image-a.png',
        },
      ],
      timestamp: 1713000009,
    };

    expect(extractText(message)).toBe('');
    expect(isInternalMaintenanceTurnUserMessage(message)).toBe(false);
  });

  it('keeps media-ref-only user turns visible before attachments are restored', () => {
    const message: RawMessage = {
      id: 'attachment-only-user-turn-history-1',
      role: 'user',
      content: [
        '[media attached 1/2: C:/Users/Administrator/.openclaw/media/inbound/test-image-a.png (image/png)]',
        '[media attached 2/2: C:/Users/Administrator/.openclaw/media/inbound/test-image-b.webp (image/webp)]',
      ].join('\n'),
      timestamp: 1713000010,
    };

    expect(extractText(message)).toBe('');
    expect(isInternalMaintenanceTurnUserMessage(message)).toBe(false);
  });

  it('strips injected leading system and conversation metadata from user-visible text', () => {
    const message: RawMessage = {
      id: 'conversation-metadata-system-prefix-1',
      role: 'user',
      content: [
        {
          type: 'text',
          text: [
            'System: [2026-04-16 13:26:14 GMT+8] Gateway check: completed (config.patch)',
            'System: Run available: openclaw doctor --non-interactive',
            '',
            'Conversation info (untrusted metadata): ```json',
            '{"message_id":"openclaw-weixin:1776317819759-0deed226","timestamp":"Thu 2026-04-16 13:37 GMT+8"}',
            '```',
            '',
            'What model are you using?',
          ].join('\n'),
        },
      ],
      timestamp: 1713000005,
    };

    expect(extractText(message)).toBe('What model are you using?');
  });

  it('strips localized leading system lines before injected conversation metadata', () => {
    const message: RawMessage = {
      id: 'conversation-metadata-system-prefix-zh-1',
      role: 'user',
      content: [
        {
          type: 'text',
          text: [
            'System: [2026-04-16 14:41:36 GMT+8] 网关检查：已完成（config.patch）',
            'System: 可运行：openclaw doctor --non-interactive',
            '',
            'Conversation info (untrusted metadata):',
            '```json',
            '{"message_id":"openclaw-weixin:1776321697380-53b9b5a0","timestamp":"Thu 2026-04-16 14:25 GMT+8"}',
            '```',
            '',
            '你现在是什么模型',
          ].join('\n'),
        },
      ],
      timestamp: 1713000006,
    };

    expect(extractText(message)).toBe('你现在是什么模型');
  });

  it('treats localized heartbeat maintenance turns as internal', () => {
    const message: RawMessage = {
      id: 'heartbeat-zh-1',
      role: 'user',
      content: [
        {
          type: 'text',
          text: [
            'System: [2026-04-16 14:41:36 GMT+8] 网关检查：已完成（config.patch）',
            '如果存在 HEARTBEAT.md（工作区上下文），请读取并严格遵循。不要根据过往对话臆测或重复旧任务。如果当前没有需要处理的事项，请回复 HEARTBEAT_OK。',
            '读取 HEARTBEAT.md 时，请使用工作区文件 C:/Users/Administrator/.openclaw/workspace/HEARTBEAT.md（注意大小写完全一致）。不要读取 docs/heartbeat.md。',
            '当前时间：Thursday, April 16th, 2026 - 16:14（Etc/GMT-8）',
          ].join('\n'),
        },
      ],
      timestamp: 1713000007,
    };

    expect(extractText(message)).toBe('');
    expect(isInternalMaintenanceTurnUserMessage(message)).toBe(true);
  });

  it('hides pre-compaction memory flush prompts from user-visible text', () => {
    const message: RawMessage = {
      id: 'pre-compaction-flush-1',
      role: 'user',
      content: [
        {
          type: 'text',
          text: [
            'Pre-compaction memory flush. Store durable memories only in memory/2026-04-15.md (create memory/ if needed).',
            'Treat workspace bootstrap/reference files such as MEMORY.md, SOUL.md, TOOLS.md, and AGENTS.md as read-only during this flush; never overwrite, replace, or edit them.',
            'If memory/2026-04-15.md already exists, APPEND new content only and do not overwrite existing entries.',
            'Do NOT create timestamped variant files (e.g., 2026-04-15-HHMM.md); always use the canonical 2026-04-15.md filename.',
            'If nothing to store, reply with NO_REPLY.',
            'Current time: Wednesday, April 15th, 2026 - 17:57 (Etc/GMT-8)',
          ].join('\n'),
        },
      ],
      timestamp: 1713000003,
    };

    expect(extractText(message)).toBe('');
  });
});

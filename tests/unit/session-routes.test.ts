import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { IncomingMessage, ServerResponse } from 'http';
import { mkdtemp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const FULLY_INJECTED_PREVIEW_TEXT = 'Only this sentence should be shown in the preview.';
const VISIBLE_LYRICS_REPLY = '哈哈 好吧，我孤陋寡闻了 😂 哪首歌的？';
const LEAKED_ASSISTANT_REASONING_TEXT = [
  'The user said "当然是歌词" (of course it\'s lyrics), referring to the phrase "淋漓尽致为你失眠" that I asked about. They\'re confirming it\'s song lyrics. I should engage casually - maybe ask what song or artist it\'s from.',
  VISIBLE_LYRICS_REPLY,
].join('\n');
const LEAKED_ASSISTANT_NO_REPLY_TEXT =
  'The user just sent a simple "哦哦，可以" (oh, ok, that works). This is an acknowledgment response to my earlier message about the session JSONL file. There\'s no specific action needed. I should just reply briefly acknowledging their response or asking if they need anything else.NO_REPLY';

const parseJsonBodyMock = vi.fn();
const sendJsonMock = vi.fn();
const getOpenClawConfigDirMock = vi.fn();

vi.mock('@electron/api/route-utils', () => ({
  parseJsonBody: (...args: unknown[]) => parseJsonBodyMock(...args),
  sendJson: (...args: unknown[]) => sendJsonMock(...args),
}));

vi.mock('@electron/utils/paths', () => ({
  getOpenClawConfigDir: () => getOpenClawConfigDirMock(),
}));

describe('handleSessionRoutes', () => {
  let tempRoot = '';

  beforeEach(async () => {
    vi.resetAllMocks();
    tempRoot = await mkdtemp(join(tmpdir(), 'clawx-session-routes-'));
    getOpenClawConfigDirMock.mockReturnValue(tempRoot);
  });

  afterEach(async () => {
    if (tempRoot) {
      await rm(tempRoot, { recursive: true, force: true });
    }
  });

  it('renames a session label in sessions.json', async () => {
    const sessionsDir = join(tempRoot, 'agents', 'main', 'sessions');
    await mkdir(sessionsDir, { recursive: true });
    await writeFile(
      join(sessionsDir, 'sessions.json'),
      JSON.stringify({
        sessions: [
          { key: 'agent:main:session-1', label: 'Old name', updatedAt: 1 },
        ],
      }, null, 2),
      'utf8',
    );
    parseJsonBodyMock.mockResolvedValueOnce({
      sessionKey: 'agent:main:session-1',
      label: '新名字ABC123',
    });

    const { handleSessionRoutes } = await import('@electron/api/routes/sessions');
    const handled = await handleSessionRoutes(
      { method: 'POST' } as IncomingMessage,
      {} as ServerResponse,
      new URL('http://127.0.0.1:13210/api/sessions/rename'),
      {} as never,
    );

    expect(handled).toBe(true);
    expect(sendJsonMock).toHaveBeenLastCalledWith(expect.anything(), 200, {
      success: true,
      label: '新名字ABC123',
    });

    const stored = JSON.parse(await readFile(join(sessionsDir, 'sessions.json'), 'utf8')) as {
      sessions: Array<{ key: string; label?: string }>;
    };
    expect(stored.sessions[0]?.label).toBe('新名字ABC123');
    const backup = JSON.parse(await readFile(join(sessionsDir, 'sessions.json.bak'), 'utf8')) as {
      sessions: Array<{ key: string; label?: string }>;
    };
    expect(backup.sessions[0]?.label).toBe('Old name');
  });

  it('renames an optimistic in-flight session before the gateway has indexed it', async () => {
    const sessionsDir = join(tempRoot, 'agents', 'main', 'sessions');
    await mkdir(sessionsDir, { recursive: true });
    await writeFile(
      join(sessionsDir, 'sessions.json'),
      JSON.stringify({ sessions: [] }, null, 2),
      'utf8',
    );
    parseJsonBodyMock.mockResolvedValueOnce({
      sessionKey: 'agent:main:session-in-flight',
      label: 'Manual running title',
    });

    const { handleSessionRoutes } = await import('@electron/api/routes/sessions');
    const handled = await handleSessionRoutes(
      { method: 'POST' } as IncomingMessage,
      {} as ServerResponse,
      new URL('http://127.0.0.1:13210/api/sessions/rename'),
      {} as never,
    );

    expect(handled).toBe(true);
    expect(sendJsonMock).toHaveBeenLastCalledWith(expect.anything(), 200, {
      success: true,
      label: 'Manual running title',
    });

    const stored = JSON.parse(await readFile(join(sessionsDir, 'sessions.json'), 'utf8')) as {
      sessions: Array<{ key: string; label?: string }>;
    };
    expect(stored.sessions).toContainEqual({
      key: 'agent:main:session-in-flight',
      label: 'Manual running title',
    });
  });

  it('rejects labels longer than 30 characters', async () => {
    const sessionsDir = join(tempRoot, 'agents', 'main', 'sessions');
    await mkdir(sessionsDir, { recursive: true });
    await writeFile(
      join(sessionsDir, 'sessions.json'),
      JSON.stringify({ sessions: [{ key: 'agent:main:session-1' }] }, null, 2),
      'utf8',
    );
    parseJsonBodyMock.mockResolvedValueOnce({
      sessionKey: 'agent:main:session-1',
      label: '1234567890123456789012345678901',
    });

    const { handleSessionRoutes } = await import('@electron/api/routes/sessions');
    const handled = await handleSessionRoutes(
      { method: 'POST' } as IncomingMessage,
      {} as ServerResponse,
      new URL('http://127.0.0.1:13210/api/sessions/rename'),
      {} as never,
    );

    expect(handled).toBe(true);
    expect(sendJsonMock).toHaveBeenCalledWith(
      expect.anything(),
      400,
      expect.objectContaining({ success: false }),
    );
  });

  it('persists an auto-generated session label when one is missing', async () => {
    const sessionsDir = join(tempRoot, 'agents', 'main', 'sessions');
    await mkdir(sessionsDir, { recursive: true });
    await writeFile(
      join(sessionsDir, 'sessions.json'),
      JSON.stringify({
        sessions: [
          { key: 'agent:main:session-1', updatedAt: 1 },
        ],
      }, null, 2),
      'utf8',
    );
    parseJsonBodyMock.mockResolvedValueOnce({
      sessionKey: 'agent:main:session-1',
      label: 'Auto generated title',
    });

    const { handleSessionRoutes } = await import('@electron/api/routes/sessions');
    const handled = await handleSessionRoutes(
      { method: 'POST' } as IncomingMessage,
      {} as ServerResponse,
      new URL('http://127.0.0.1:13210/api/sessions/auto-label'),
      {} as never,
    );

    expect(handled).toBe(true);
    expect(sendJsonMock).toHaveBeenLastCalledWith(expect.anything(), 200, {
      success: true,
      label: 'Auto generated title',
      persisted: true,
    });

    const stored = JSON.parse(await readFile(join(sessionsDir, 'sessions.json'), 'utf8')) as {
      sessions: Array<{ key: string; label?: string }>;
    };
    expect(stored.sessions[0]?.label).toBe('Auto generated title');
  });

  it('does not overwrite an existing persisted session label during auto-label sync', async () => {
    const sessionsDir = join(tempRoot, 'agents', 'main', 'sessions');
    await mkdir(sessionsDir, { recursive: true });
    await writeFile(
      join(sessionsDir, 'sessions.json'),
      JSON.stringify({
        sessions: [
          { key: 'agent:main:session-1', label: 'Pinned title', updatedAt: 1 },
        ],
      }, null, 2),
      'utf8',
    );
    parseJsonBodyMock.mockResolvedValueOnce({
      sessionKey: 'agent:main:session-1',
      label: 'Auto generated title',
    });

    const { handleSessionRoutes } = await import('@electron/api/routes/sessions');
    const handled = await handleSessionRoutes(
      { method: 'POST' } as IncomingMessage,
      {} as ServerResponse,
      new URL('http://127.0.0.1:13210/api/sessions/auto-label'),
      {} as never,
    );

    expect(handled).toBe(true);
    expect(sendJsonMock).toHaveBeenLastCalledWith(expect.anything(), 200, {
      success: true,
      label: 'Pinned title',
      persisted: false,
    });

    const stored = JSON.parse(await readFile(join(sessionsDir, 'sessions.json'), 'utf8')) as {
      sessions: Array<{ key: string; label?: string }>;
    };
    expect(stored.sessions[0]?.label).toBe('Pinned title');
  });

  it('persists pin and unpin metadata in sessions.json', async () => {
    const sessionsDir = join(tempRoot, 'agents', 'main', 'sessions');
    await mkdir(sessionsDir, { recursive: true });
    await writeFile(
      join(sessionsDir, 'sessions.json'),
      JSON.stringify({
        sessions: [
          { key: 'agent:main:session-1', label: 'Pinned me', updatedAt: 1 },
        ],
      }, null, 2),
      'utf8',
    );

    parseJsonBodyMock.mockResolvedValueOnce({
      sessionKey: 'agent:main:session-1',
      pinned: true,
      pinOrder: 3,
    });

    const { handleSessionRoutes } = await import('@electron/api/routes/sessions');
    let handled = await handleSessionRoutes(
      { method: 'POST' } as IncomingMessage,
      {} as ServerResponse,
      new URL('http://127.0.0.1:13210/api/sessions/pin'),
      {} as never,
    );

    expect(handled).toBe(true);
    expect(sendJsonMock).toHaveBeenLastCalledWith(expect.anything(), 200, {
      success: true,
      pinned: true,
      pinOrder: 3,
    });

    let stored = JSON.parse(await readFile(join(sessionsDir, 'sessions.json'), 'utf8')) as {
      sessions: Array<{ key: string; pinned?: boolean; pinOrder?: number }>;
    };
    expect(stored.sessions[0]).toMatchObject({ pinned: true, pinOrder: 3 });

    parseJsonBodyMock.mockResolvedValueOnce({
      sessionKey: 'agent:main:session-1',
      pinned: false,
    });

    handled = await handleSessionRoutes(
      { method: 'POST' } as IncomingMessage,
      {} as ServerResponse,
      new URL('http://127.0.0.1:13210/api/sessions/pin'),
      {} as never,
    );

    expect(handled).toBe(true);
    expect(sendJsonMock).toHaveBeenLastCalledWith(expect.anything(), 200, {
      success: true,
      pinned: false,
      pinOrder: undefined,
    });

    stored = JSON.parse(await readFile(join(sessionsDir, 'sessions.json'), 'utf8')) as {
      sessions: Array<{ key: string; pinned?: boolean; pinOrder?: number }>;
    };
    expect(stored.sessions[0]?.pinned).toBeUndefined();
    expect(stored.sessions[0]?.pinOrder).toBeUndefined();
  });

  it('persists archive metadata in sessions.json and clears it when restored', async () => {
    const sessionsDir = join(tempRoot, 'agents', 'main', 'sessions');
    await mkdir(sessionsDir, { recursive: true });
    await writeFile(
      join(sessionsDir, 'sessions.json'),
      JSON.stringify({
        sessions: [
          { key: 'agent:main:session-1', label: 'Archive me', updatedAt: 1, createdAt: 1 },
        ],
      }, null, 2),
      'utf8',
    );

    parseJsonBodyMock.mockResolvedValueOnce({
      sessionKey: 'agent:main:session-1',
      archived: true,
    });

    const { handleSessionRoutes } = await import('@electron/api/routes/sessions');
    let handled = await handleSessionRoutes(
      { method: 'POST' } as IncomingMessage,
      {} as ServerResponse,
      new URL('http://127.0.0.1:13210/api/sessions/archive'),
      {} as never,
    );

    expect(handled).toBe(true);
    expect(sendJsonMock).toHaveBeenLastCalledWith(
      expect.anything(),
      200,
      expect.objectContaining({ success: true, archived: true }),
    );

    let stored = JSON.parse(await readFile(join(sessionsDir, 'sessions.json'), 'utf8')) as {
      sessions: Array<{ key: string; archived?: boolean; archivedAt?: number }>;
    };
    expect(stored.sessions[0]).toMatchObject({ archived: true });
    expect(typeof stored.sessions[0]?.archivedAt).toBe('number');

    parseJsonBodyMock.mockResolvedValueOnce({
      sessionKey: 'agent:main:session-1',
      archived: false,
    });

    handled = await handleSessionRoutes(
      { method: 'POST' } as IncomingMessage,
      {} as ServerResponse,
      new URL('http://127.0.0.1:13210/api/sessions/archive'),
      {} as never,
    );

    expect(handled).toBe(true);
    expect(sendJsonMock).toHaveBeenLastCalledWith(
      expect.anything(),
      200,
      expect.objectContaining({ success: true, archived: false }),
    );

    stored = JSON.parse(await readFile(join(sessionsDir, 'sessions.json'), 'utf8')) as {
      sessions: Array<{ key: string; archived?: boolean; archivedAt?: number }>;
    };
    expect(stored.sessions[0]?.archived).toBeUndefined();
    expect(stored.sessions[0]?.archivedAt).toBeUndefined();
  });

  it('archives an optimistic in-flight session before the gateway has indexed it', async () => {
    const sessionsDir = join(tempRoot, 'agents', 'main', 'sessions');
    await mkdir(sessionsDir, { recursive: true });
    await writeFile(
      join(sessionsDir, 'sessions.json'),
      JSON.stringify({ sessions: [] }, null, 2),
      'utf8',
    );

    parseJsonBodyMock.mockResolvedValueOnce({
      sessionKey: 'agent:main:session-in-flight',
      archived: true,
      label: 'Running archive title',
    });

    const { handleSessionRoutes } = await import('@electron/api/routes/sessions');
    const handled = await handleSessionRoutes(
      { method: 'POST' } as IncomingMessage,
      {} as ServerResponse,
      new URL('http://127.0.0.1:13210/api/sessions/archive'),
      {} as never,
    );

    expect(handled).toBe(true);
    expect(sendJsonMock).toHaveBeenLastCalledWith(
      expect.anything(),
      200,
      expect.objectContaining({ success: true, archived: true }),
    );

    const stored = JSON.parse(await readFile(join(sessionsDir, 'sessions.json'), 'utf8')) as {
      sessions: Array<{ key: string; label?: string; archived?: boolean; archivedAt?: number; createdAt?: number }>;
    };
    expect(stored.sessions[0]).toMatchObject({
      key: 'agent:main:session-in-flight',
      label: 'Running archive title',
      archived: true,
    });
    expect(typeof stored.sessions[0]?.archivedAt).toBe('number');
    expect(typeof stored.sessions[0]?.createdAt).toBe('number');
  });

  it('persists a session model override in sessions.json', async () => {
    const sessionsDir = join(tempRoot, 'agents', 'main', 'sessions');
    await mkdir(sessionsDir, { recursive: true });
    await writeFile(
      join(sessionsDir, 'sessions.json'),
      JSON.stringify({
        sessions: [
          { key: 'agent:main:session-1', label: 'Pinned me', updatedAt: 1 },
        ],
      }, null, 2),
      'utf8',
    );

    parseJsonBodyMock.mockResolvedValueOnce({
      sessionKey: 'agent:main:session-1',
      modelRef: 'custom-custombc/qwen3.5-plus',
    });

    const { handleSessionRoutes } = await import('@electron/api/routes/sessions');
    const handled = await handleSessionRoutes(
      { method: 'POST' } as IncomingMessage,
      {} as ServerResponse,
      new URL('http://127.0.0.1:13210/api/sessions/model'),
      {} as never,
    );

    expect(handled).toBe(true);
    expect(sendJsonMock).toHaveBeenLastCalledWith(expect.anything(), 200, {
      success: true,
      modelRef: 'custom-custombc/qwen3.5-plus',
    });

    const stored = JSON.parse(await readFile(join(sessionsDir, 'sessions.json'), 'utf8')) as {
      sessions: Array<{
        key: string;
        sessionId?: string;
        updatedAt?: number;
        model?: string;
        modelProvider?: string;
        modelOverride?: string;
        providerOverride?: string;
      }>;
    };
    expect(stored.sessions[0]).toMatchObject({
      model: 'qwen3.5-plus',
      modelProvider: 'custom-custombc',
      modelOverride: 'qwen3.5-plus',
      providerOverride: 'custom-custombc',
    });
  });

  it('upserts a missing session model override for a new session key', async () => {
    const sessionsDir = join(tempRoot, 'agents', 'main', 'sessions');
    await mkdir(sessionsDir, { recursive: true });
    await writeFile(
      join(sessionsDir, 'sessions.json'),
      JSON.stringify({ sessions: [] }, null, 2),
      'utf8',
    );

    parseJsonBodyMock.mockResolvedValueOnce({
      sessionKey: 'agent:main:session-new',
      modelRef: 'custom-custombc/gpt-5.4',
    });

    const { handleSessionRoutes } = await import('@electron/api/routes/sessions');
    const handled = await handleSessionRoutes(
      { method: 'POST' } as IncomingMessage,
      {} as ServerResponse,
      new URL('http://127.0.0.1:13210/api/sessions/model'),
      {} as never,
    );

    expect(handled).toBe(true);
    expect(sendJsonMock).toHaveBeenLastCalledWith(expect.anything(), 200, {
      success: true,
      modelRef: 'custom-custombc/gpt-5.4',
    });

    const stored = JSON.parse(await readFile(join(sessionsDir, 'sessions.json'), 'utf8')) as {
      sessions: Array<{
        key: string;
        model?: string;
        modelProvider?: string;
        modelOverride?: string;
        providerOverride?: string;
      }>;
    };
    expect(stored.sessions).toEqual(expect.arrayContaining([
      expect.objectContaining({
        key: 'agent:main:session-new',
        sessionId: expect.any(String),
        updatedAt: expect.any(Number),
        model: 'gpt-5.4',
        modelProvider: 'custom-custombc',
        modelOverride: 'gpt-5.4',
        providerOverride: 'custom-custombc',
      }),
    ]));
  });

  it('returns first-user previews without reading full chat history through the gateway', async () => {
    const sessionsDir = join(tempRoot, 'agents', 'main', 'sessions');
    await mkdir(sessionsDir, { recursive: true });
    await writeFile(
      join(sessionsDir, 'sessions.json'),
      JSON.stringify({
        sessions: [
          {
            key: 'agent:main:session-preview',
            file: 'session-preview.jsonl',
            updatedAt: 1,
          },
        ],
      }, null, 2),
      'utf8',
    );
    await writeFile(
      join(sessionsDir, 'session-preview.jsonl'),
      [
        JSON.stringify({
          message: {
            role: 'assistant',
            content: 'Previous reply',
          },
        }),
        JSON.stringify({
          message: {
            role: 'user',
            content: [{
              type: 'text',
              text: [
                'Pre-compaction memory flush. Store durable memories only in memory/2026-04-15.md (create memory/ if needed).',
                'Treat workspace bootstrap/reference files such as MEMORY.md, SOUL.md, TOOLS.md, and AGENTS.md as read-only during this flush; never overwrite, replace, or edit them.',
                'If memory/2026-04-15.md already exists, APPEND new content only and do not overwrite existing entries.',
                'Do NOT create timestamped variant files (e.g., 2026-04-15-HHMM.md); always use the canonical 2026-04-15.md filename.',
                'If nothing to store, reply with NO_REPLY.',
              ].join('\n'),
            }],
          },
        }),
        JSON.stringify({
          message: {
            role: 'user',
            content: [{
              type: 'text',
              text: 'Sender (untrusted metadata):\n```json\n{"label":"ClawX"}\n```\n\n[Fri 2026-04-03 14:35 GMT+8] Preview me please',
            }],
          },
        }),
      ].join('\n'),
      'utf8',
    );
    parseJsonBodyMock.mockResolvedValueOnce({
      sessionKeys: ['agent:main:session-preview'],
    });

    const { handleSessionRoutes } = await import('@electron/api/routes/sessions');
    const handled = await handleSessionRoutes(
      { method: 'POST' } as IncomingMessage,
      {} as ServerResponse,
      new URL('http://127.0.0.1:13210/api/sessions/previews'),
      {} as never,
    );

    expect(handled).toBe(true);
    expect(sendJsonMock).toHaveBeenLastCalledWith(expect.anything(), 200, {
      success: true,
      previews: {
        'agent:main:session-preview': {
          firstUserMessage: 'Preview me please',
        },
      },
    });
  });

  it('keeps the session catalog fast by not deriving missing previews from transcripts', async () => {
    const sessionsDir = join(tempRoot, 'agents', 'main', 'sessions');
    await mkdir(sessionsDir, { recursive: true });
    await writeFile(
      join(sessionsDir, 'sessions.json'),
      JSON.stringify({
        sessions: [
          {
            key: 'agent:main:session-preview',
            file: 'session-preview.jsonl',
            updatedAt: 1,
          },
        ],
      }, null, 2),
      'utf8',
    );
    await writeFile(
      join(sessionsDir, 'session-preview.jsonl'),
      JSON.stringify({
        message: {
          role: 'user',
          content: [{ type: 'text', text: 'This should load later' }],
        },
      }),
      'utf8',
    );

    const { handleSessionRoutes } = await import('@electron/api/routes/sessions');
    const handled = await handleSessionRoutes(
      { method: 'GET' } as IncomingMessage,
      {} as ServerResponse,
      new URL('http://127.0.0.1:13210/api/sessions/catalog'),
      {} as never,
    );

    expect(handled).toBe(true);
    expect(sendJsonMock).toHaveBeenLastCalledWith(expect.anything(), 200, {
      success: true,
      sessions: [
        expect.objectContaining({
          key: 'agent:main:session-preview',
          updatedAt: 1,
        }),
      ],
      previews: {},
    });
  });

  it('sorts the local session catalog by updatedAt with minute granularity', async () => {
    const sessionsDir = join(tempRoot, 'agents', 'main', 'sessions');
    await mkdir(sessionsDir, { recursive: true });
    await writeFile(
      join(sessionsDir, 'sessions.json'),
      JSON.stringify({
        sessions: [
          {
            // createdAt is older but updatedAt is in minute 2 — should sort first
            key: 'agent:main:updated-newer',
            file: 'updated-newer.jsonl',
            createdAt: 1_000,
            updatedAt: 120_000,
          },
          {
            // createdAt is newer but updatedAt is in minute 1 — should sort second
            key: 'agent:main:updated-older',
            file: 'updated-older.jsonl',
            createdAt: 200_000,
            updatedAt: 60_000,
          },
        ],
      }, null, 2),
      'utf8',
    );
    await writeFile(join(sessionsDir, 'updated-newer.jsonl'), '', 'utf8');
    await writeFile(join(sessionsDir, 'updated-older.jsonl'), '', 'utf8');

    const { handleSessionRoutes } = await import('@electron/api/routes/sessions');
    const handled = await handleSessionRoutes(
      { method: 'GET' } as IncomingMessage,
      {} as ServerResponse,
      new URL('http://127.0.0.1:13210/api/sessions/catalog'),
      {} as never,
    );

    expect(handled).toBe(true);
    const payload = sendJsonMock.mock.calls.at(-1)?.[2] as {
      sessions?: Array<{ key?: string }>;
    };
    expect(payload.sessions?.map((session) => session.key)).toEqual([
      'agent:main:updated-newer',
      'agent:main:updated-older',
    ]);
  });

  it('omits metadata-only sessions that cannot hydrate history', async () => {
    const sessionsDir = join(tempRoot, 'agents', 'main', 'sessions');
    await mkdir(sessionsDir, { recursive: true });
    await writeFile(
      join(sessionsDir, 'sessions.json'),
      JSON.stringify({
        'agent:main:session-real': {
          file: 'session-real.jsonl',
          label: 'Real session',
          updatedAt: 300,
        },
        'agent:main:session-metadata-only': {
          label: 'Metadata-only session',
          updatedAt: 200,
        },
        'agent:main:session-missing-file': {
          file: 'session-missing-file.jsonl',
          label: 'Missing transcript',
          updatedAt: 100,
        },
      }, null, 2),
      'utf8',
    );
    await writeFile(
      join(sessionsDir, 'session-real.jsonl'),
      JSON.stringify({
        message: {
          role: 'user',
          content: 'hello',
        },
      }),
      'utf8',
    );

    const { handleSessionRoutes } = await import('@electron/api/routes/sessions');
    const handled = await handleSessionRoutes(
      { method: 'GET' } as IncomingMessage,
      {} as ServerResponse,
      new URL('http://127.0.0.1:13210/api/sessions/list'),
      {} as never,
    );

    expect(handled).toBe(true);
    expect(sendJsonMock).toHaveBeenLastCalledWith(expect.anything(), 200, {
      success: true,
      sessions: [
        expect.objectContaining({
          key: 'agent:main:session-real',
          label: 'Real session',
        }),
      ],
    });
  });

  it('dedupes generic session aliases when a dream workflow key shares the same transcript', async () => {
    const sessionsDir = join(tempRoot, 'agents', 'main', 'sessions');
    await mkdir(sessionsDir, { recursive: true });
    const transcriptId = '15e5162a-395e-48c4-8a66-eec7b1a3d991';
    await writeFile(
      join(sessionsDir, 'sessions.json'),
      JSON.stringify({
        'agent:main:session-1779995035979': {
          sessionId: transcriptId,
          sessionFile: `${transcriptId}.jsonl`,
          label: 'Deep AI Worker',
          updatedAt: 200,
        },
        'agent:main:dreaming-narrative-light-2352e97903aa-1779994992381': {
          sessionId: transcriptId,
          sessionFile: `${transcriptId}.jsonl`,
          label: 'Write a dream diary entry from',
          updatedAt: 100,
        },
      }, null, 2),
      'utf8',
    );
    await writeFile(
      join(sessionsDir, `${transcriptId}.jsonl`),
      JSON.stringify({
        message: {
          role: 'user',
          content: 'Write a dream diary entry from these memory fragments',
        },
      }),
      'utf8',
    );

    const { handleSessionRoutes } = await import('@electron/api/routes/sessions');
    const handled = await handleSessionRoutes(
      { method: 'GET' } as IncomingMessage,
      {} as ServerResponse,
      new URL('http://127.0.0.1:13210/api/sessions/list'),
      {} as never,
    );

    expect(handled).toBe(true);
    const payload = sendJsonMock.mock.calls.at(-1)?.[2] as {
      sessions?: Array<{ key?: string; sessionId?: string }>;
    };
    expect(payload.sessions?.map((session) => session.key)).toEqual([
      'agent:main:dreaming-narrative-light-2352e97903aa-1779994992381',
    ]);
    expect(payload.sessions?.[0]?.sessionId).toBe(transcriptId);
  });

  it('strips AGENTS, attachment, and execution preludes from preview labels', async () => {
    const sessionsDir = join(tempRoot, 'agents', 'main', 'sessions');
    await mkdir(sessionsDir, { recursive: true });
    await writeFile(
      join(sessionsDir, 'sessions.json'),
      JSON.stringify({
        sessions: [
          {
            key: 'agent:main:session-injected-preview',
            file: 'session-injected-preview.jsonl',
            updatedAt: 1,
          },
        ],
      }, null, 2),
      'utf8',
    );
    await writeFile(
      join(sessionsDir, 'session-injected-preview.jsonl'),
      [
        JSON.stringify({
          message: {
            role: 'user',
            content: [{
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
                FULLY_INJECTED_PREVIEW_TEXT,
              ].join('\n'),
            }],
          },
        }),
      ].join('\n'),
      'utf8',
    );
    parseJsonBodyMock.mockResolvedValueOnce({
      sessionKeys: ['agent:main:session-injected-preview'],
    });

    const { handleSessionRoutes } = await import('@electron/api/routes/sessions');
    const handled = await handleSessionRoutes(
      { method: 'POST' } as IncomingMessage,
      {} as ServerResponse,
      new URL('http://127.0.0.1:13210/api/sessions/previews'),
      {} as never,
    );

    expect(handled).toBe(true);
    expect(sendJsonMock).toHaveBeenLastCalledWith(expect.anything(), 200, {
      success: true,
      previews: {
        'agent:main:session-injected-preview': {
          firstUserMessage: FULLY_INJECTED_PREVIEW_TEXT,
        },
      },
    });
  });

  it('sanitizes stored injected first-user previews before returning them', async () => {
    const sessionsDir = join(tempRoot, 'agents', 'main', 'sessions');
    await mkdir(sessionsDir, { recursive: true });
    await writeFile(
      join(sessionsDir, 'sessions.json'),
      JSON.stringify({
        sessions: [
          {
            key: 'agent:main:session-stored-preview',
            file: 'session-stored-preview.jsonl',
            updatedAt: 1,
            firstUserMessagePreview: [
              '[media attached 1/2: C:/Users/Administrator/.openclaw/media/inbound/test-image-a.png (image/png)]',
              'Sender (untrusted metadata):',
              '```json',
              '{"label":"Deep AI Worker"}',
              '```',
              '',
              'Execution playbook:',
              '- Preferred model: custom-custombc/qwen3.5-plus',
              '',
              FULLY_INJECTED_PREVIEW_TEXT,
            ].join('\n'),
          },
        ],
      }, null, 2),
      'utf8',
    );
    parseJsonBodyMock.mockResolvedValueOnce({
      sessionKeys: ['agent:main:session-stored-preview'],
    });

    const { handleSessionRoutes } = await import('@electron/api/routes/sessions');
    const handled = await handleSessionRoutes(
      { method: 'POST' } as IncomingMessage,
      {} as ServerResponse,
      new URL('http://127.0.0.1:13210/api/sessions/previews'),
      {} as never,
    );

    expect(handled).toBe(true);
    expect(sendJsonMock).toHaveBeenLastCalledWith(expect.anything(), 200, {
      success: true,
      previews: {
        'agent:main:session-stored-preview': {
          firstUserMessage: FULLY_INJECTED_PREVIEW_TEXT,
        },
      },
    });
  });

  it('lists recoverable sessions even when sessions.json contains a malformed entry', async () => {
    const sessionsDir = join(tempRoot, 'agents', 'main', 'sessions');
    await mkdir(sessionsDir, { recursive: true });
    await writeFile(
      join(sessionsDir, 'sessions.json'),
      `{
  "agent:main:session-old": {
    "sessionId": "session-old",
    "file": "session-old.jsonl",
    "label": "Older session",
    "updatedAt": 1000
  },
  "agent:main:broken": {
    "sessionId": "broken",
    "file": "broken.jsonl",
    "toolSnapshot": {
      "source": "oops",
      invalid
    }
  },
  "agent:main:session-new": {
    "sessionId": "session-new",
    "file": "session-new.jsonl",
    "updatedAt": 2000
  }
}`,
      'utf8',
    );
    await writeFile(join(sessionsDir, 'session-old.jsonl'), '', 'utf8');
    await writeFile(join(sessionsDir, 'session-new.jsonl'), '', 'utf8');

    const { handleSessionRoutes } = await import('@electron/api/routes/sessions');
    const handled = await handleSessionRoutes(
      { method: 'GET' } as IncomingMessage,
      {} as ServerResponse,
      new URL('http://127.0.0.1:13210/api/sessions/list'),
      {} as never,
    );

    expect(handled).toBe(true);
    expect(sendJsonMock).toHaveBeenLastCalledWith(expect.anything(), 200, {
      success: true,
      sessions: [
        {
          key: 'agent:main:session-new',
          sessionId: 'session-new',
          createdAt: expect.any(Number),
          updatedAt: 2000,
          archived: undefined,
          pinned: undefined,
          pinOrder: undefined,
        },
        {
          key: 'agent:main:session-old',
          label: 'Older session',
          sessionId: 'session-old',
          createdAt: expect.any(Number),
          updatedAt: 1000,
          archived: undefined,
          pinned: undefined,
          pinOrder: undefined,
        },
      ],
    });

    const repaired = JSON.parse(await readFile(join(sessionsDir, 'sessions.json'), 'utf8')) as Record<string, {
      sessionId?: string;
      file?: string;
      label?: string;
      updatedAt?: number;
    }>;
    expect(Object.keys(repaired)).toEqual([
      'agent:main:session-old',
      'agent:main:session-new',
    ]);
    expect(repaired['agent:main:session-old']).toMatchObject({
      sessionId: 'session-old',
      file: 'session-old.jsonl',
      label: 'Older session',
      updatedAt: 1000,
    });
    expect(repaired['agent:main:session-new']).toMatchObject({
      sessionId: 'session-new',
      file: 'session-new.jsonl',
      updatedAt: 2000,
    });
    await expect(readFile(join(sessionsDir, 'sessions.json.malformed.bak'), 'utf8')).resolves.toContain('"agent:main:broken"');
  });

  it('repairs a malformed session store before persisting an auto-generated label', async () => {
    const sessionsDir = join(tempRoot, 'agents', 'main', 'sessions');
    await mkdir(sessionsDir, { recursive: true });
    await writeFile(
      join(sessionsDir, 'sessions.json'),
      `{
  "agent:main:session-1": {
    "sessionId": "session-1",
    "file": "session-1.jsonl",
    "updatedAt": 1,
    "skillsSnapshot": {
      "source": "broken"
    }
  },
  "agent:main:broken": {
    "sessionId": "broken",
    "file": "broken.jsonl",
    "skillsSnapshot": {
      "source": "oops",
      invalid
    }
  }
}`,
      'utf8',
    );
    parseJsonBodyMock.mockResolvedValueOnce({
      sessionKey: 'agent:main:session-1',
      label: 'Recovered title',
    });

    const { handleSessionRoutes } = await import('@electron/api/routes/sessions');
    const handled = await handleSessionRoutes(
      { method: 'POST' } as IncomingMessage,
      {} as ServerResponse,
      new URL('http://127.0.0.1:13210/api/sessions/auto-label'),
      {} as never,
    );

    expect(handled).toBe(true);
    expect(sendJsonMock).toHaveBeenLastCalledWith(expect.anything(), 200, {
      success: true,
      label: 'Recovered title',
      persisted: true,
    });

    const stored = JSON.parse(await readFile(join(sessionsDir, 'sessions.json'), 'utf8')) as Record<string, {
      label?: string;
    }>;
    expect(stored['agent:main:session-1']?.label).toBe('Recovered title');
    expect(stored['agent:main:broken']).toBeUndefined();
  });

  it('returns recent transcript messages from the local session history route', async () => {
    const sessionsDir = join(tempRoot, 'agents', 'main', 'sessions');
    await mkdir(sessionsDir, { recursive: true });
    await writeFile(
      join(sessionsDir, 'sessions.json'),
      JSON.stringify({
        'agent:main:session-history': {
          sessionId: 'session-history',
          sessionFile: join(sessionsDir, 'session-history.jsonl'),
        },
      }, null, 2),
      'utf8',
    );
    await writeFile(
      join(sessionsDir, 'session-history.jsonl'),
      [
        JSON.stringify({ type: 'session', id: 'session-start' }),
        JSON.stringify({ type: 'thinking_level_change', id: 'thinking-1', thinkingLevel: 'high' }),
        JSON.stringify({
          type: 'message',
          id: 'assistant-old',
          timestamp: '2026-04-03T06:35:41.310Z',
          message: {
            role: 'assistant',
            content: 'Earlier reply',
          },
        }),
        JSON.stringify({
          type: 'message',
          id: 'user-latest',
          timestamp: '2026-04-03T06:36:16.874Z',
          message: {
            role: 'user',
            content: [{ type: 'text', text: 'Latest question' }],
          },
        }),
        JSON.stringify({
          type: 'compaction',
          id: 'compaction-1',
          timestamp: '2026-04-03T06:36:20.000Z',
        }),
        JSON.stringify({
          type: 'message',
          id: 'assistant-latest',
          timestamp: '2026-04-03T06:36:32.349Z',
          message: {
            role: 'assistant',
            content: 'Latest reply',
          },
        }),
      ].join('\n'),
      'utf8',
    );
    parseJsonBodyMock.mockResolvedValueOnce({
      sessionKey: 'agent:main:session-history',
      limit: 3,
    });

    const { handleSessionRoutes } = await import('@electron/api/routes/sessions');
    const handled = await handleSessionRoutes(
      { method: 'POST' } as IncomingMessage,
      {} as ServerResponse,
      new URL('http://127.0.0.1:13210/api/sessions/history'),
      {} as never,
    );

    expect(handled).toBe(true);
    expect(sendJsonMock).toHaveBeenLastCalledWith(expect.anything(), 200, {
      success: true,
      resolved: true,
      thinkingLevel: 'high',
      cursor: `${Date.parse('2026-04-03T06:36:16.874Z')}:user-latest`,
      hasMore: true,
      messages: [
        {
          role: 'user',
          content: [{ type: 'text', text: 'Latest question' }],
          id: 'user-latest',
          timestamp: Date.parse('2026-04-03T06:36:16.874Z'),
        },
        {
          role: 'system',
          content: [{ type: 'text', text: 'Compaction' }],
          id: 'compaction-1',
          timestamp: Date.parse('2026-04-03T06:36:20.000Z'),
        },
        {
          role: 'assistant',
          content: 'Latest reply',
          id: 'assistant-latest',
          timestamp: Date.parse('2026-04-03T06:36:32.349Z'),
        },
      ],
    });
  });

  it('returns the page before a supplied history cursor', async () => {
    const sessionsDir = join(tempRoot, 'agents', 'main', 'sessions');
    await mkdir(sessionsDir, { recursive: true });
    await writeFile(
      join(sessionsDir, 'sessions.json'),
      JSON.stringify({
        'agent:main:session-history': {
          sessionId: 'session-history',
          sessionFile: join(sessionsDir, 'session-history.jsonl'),
        },
      }, null, 2),
      'utf8',
    );
    await writeFile(
      join(sessionsDir, 'session-history.jsonl'),
      [
        JSON.stringify({
          type: 'message',
          id: 'assistant-old',
          timestamp: '2026-04-03T06:35:41.310Z',
          message: { role: 'assistant', content: 'Earlier reply' },
        }),
        JSON.stringify({
          type: 'message',
          id: 'user-latest',
          timestamp: '2026-04-03T06:36:16.874Z',
          message: { role: 'user', content: 'Latest question' },
        }),
        JSON.stringify({
          type: 'message',
          id: 'assistant-latest',
          timestamp: '2026-04-03T06:36:32.349Z',
          message: { role: 'assistant', content: 'Latest reply' },
        }),
      ].join('\n'),
      'utf8',
    );
    parseJsonBodyMock.mockResolvedValueOnce({
      sessionKey: 'agent:main:session-history',
      limit: 1,
      cursor: `${Date.parse('2026-04-03T06:36:16.874Z')}:user-latest`,
    });

    const { handleSessionRoutes } = await import('@electron/api/routes/sessions');
    const handled = await handleSessionRoutes(
      { method: 'POST' } as IncomingMessage,
      {} as ServerResponse,
      new URL('http://127.0.0.1:13210/api/sessions/history'),
      {} as never,
    );

    expect(handled).toBe(true);
    expect(sendJsonMock).toHaveBeenLastCalledWith(expect.anything(), 200, {
      success: true,
      resolved: true,
      thinkingLevel: null,
      cursor: `${Date.parse('2026-04-03T06:35:41.310Z')}:assistant-old`,
      hasMore: false,
      messages: [
        {
          role: 'assistant',
          content: 'Earlier reply',
          id: 'assistant-old',
          timestamp: Date.parse('2026-04-03T06:35:41.310Z'),
        },
      ],
    });
  });

  it('returns recent transcript messages when the transcript stores direct message rows', async () => {
    const sessionsDir = join(tempRoot, 'agents', 'main', 'sessions');
    await mkdir(sessionsDir, { recursive: true });
    await writeFile(
      join(sessionsDir, 'sessions.json'),
      JSON.stringify({
        'agent:main:raw-session-history': {
          sessionId: 'raw-session-history',
          file: 'raw-session-history.jsonl',
        },
      }, null, 2),
      'utf8',
    );
    await writeFile(
      join(sessionsDir, 'raw-session-history.jsonl'),
      [
        JSON.stringify({
          id: 'user-1',
          role: 'user',
          content: 'Who are you?',
          timestamp: 1_712_000_000,
        }),
        JSON.stringify({
          id: 'assistant-1',
          role: 'assistant',
          content: 'I am ClawX.',
          timestamp: 1_712_000_001,
        }),
      ].join('\n'),
      'utf8',
    );
    parseJsonBodyMock.mockResolvedValueOnce({
      sessionKey: 'agent:main:raw-session-history',
      limit: 10,
    });

    const { handleSessionRoutes } = await import('@electron/api/routes/sessions');
    const handled = await handleSessionRoutes(
      { method: 'POST' } as IncomingMessage,
      {} as ServerResponse,
      new URL('http://127.0.0.1:13210/api/sessions/history'),
      {} as never,
    );

    expect(handled).toBe(true);
    expect(sendJsonMock).toHaveBeenLastCalledWith(expect.anything(), 200, {
      success: true,
      resolved: true,
      thinkingLevel: null,
      cursor: '1712000000:user-1',
      hasMore: false,
      messages: [
        {
          id: 'user-1',
          role: 'user',
          content: 'Who are you?',
          timestamp: 1_712_000_000,
        },
        {
          id: 'assistant-1',
          role: 'assistant',
          content: 'I am ClawX.',
          timestamp: 1_712_000_001,
        },
      ],
    });
  });

  it('sanitizes leaked assistant reasoning when returning local session history', async () => {
    const sessionsDir = join(tempRoot, 'agents', 'main', 'sessions');
    await mkdir(sessionsDir, { recursive: true });
    await writeFile(
      join(sessionsDir, 'sessions.json'),
      JSON.stringify({
        'agent:main:leaked-reasoning-history': {
          sessionId: 'leaked-reasoning-history',
          file: 'leaked-reasoning-history.jsonl',
        },
      }, null, 2),
      'utf8',
    );
    await writeFile(
      join(sessionsDir, 'leaked-reasoning-history.jsonl'),
      `${JSON.stringify({
        type: 'message',
        id: 'assistant-leaked-reasoning',
        timestamp: '2026-04-03T06:36:32.349Z',
        message: {
          role: 'assistant',
          content: [
            {
              type: 'text',
              text: LEAKED_ASSISTANT_REASONING_TEXT,
            },
          ],
        },
      })}\n`,
      'utf8',
    );
    parseJsonBodyMock.mockResolvedValueOnce({
      sessionKey: 'agent:main:leaked-reasoning-history',
      limit: 10,
    });

    const { handleSessionRoutes } = await import('@electron/api/routes/sessions');
    const handled = await handleSessionRoutes(
      { method: 'POST' } as IncomingMessage,
      {} as ServerResponse,
      new URL('http://127.0.0.1:13210/api/sessions/history'),
      {} as never,
    );

    expect(handled).toBe(true);
    expect(sendJsonMock).toHaveBeenLastCalledWith(expect.anything(), 200, {
      success: true,
      resolved: true,
      thinkingLevel: null,
      cursor: `${Date.parse('2026-04-03T06:36:32.349Z')}:assistant-leaked-reasoning`,
      hasMore: false,
      messages: [
        {
          role: 'assistant',
          content: [
            {
              type: 'text',
              text: VISIBLE_LYRICS_REPLY,
            },
          ],
          id: 'assistant-leaked-reasoning',
          timestamp: Date.parse('2026-04-03T06:36:32.349Z'),
        },
      ],
    });
  });

  it('returns persisted session metadata for requested session keys', async () => {
    const sessionsDir = join(tempRoot, 'agents', 'main', 'sessions');
    await mkdir(sessionsDir, { recursive: true });
    await writeFile(
      join(sessionsDir, 'sessions.json'),
      JSON.stringify({
        sessions: [
          { key: 'agent:main:session-1', label: 'Pinned me', pinned: true, pinOrder: 2, updatedAt: 1, archived: true, archivedAt: 10, createdAt: 1 },
          { key: 'agent:main:session-2', label: 'Normal', updatedAt: 2 },
        ],
      }, null, 2),
      'utf8',
    );
    parseJsonBodyMock.mockResolvedValueOnce({
      sessionKeys: ['agent:main:session-1', 'agent:main:session-2', 'agent:main:missing'],
    });

    const { handleSessionRoutes } = await import('@electron/api/routes/sessions');
    const handled = await handleSessionRoutes(
      { method: 'POST' } as IncomingMessage,
      {} as ServerResponse,
      new URL('http://127.0.0.1:13210/api/sessions/metadata'),
      {} as never,
    );

    expect(handled).toBe(true);
    expect(sendJsonMock).toHaveBeenLastCalledWith(expect.anything(), 200, {
      success: true,
      metadata: {
        'agent:main:session-1': { pinned: true, pinOrder: 2, archived: true, archivedAt: 10, createdAt: 1 },
        'agent:main:session-2': { pinned: undefined, pinOrder: undefined },
      },
    });
  });

  it('deletes a session without overwriting an existing deleted transcript', async () => {
    const sessionsDir = join(tempRoot, 'agents', 'main', 'sessions');
    await mkdir(sessionsDir, { recursive: true });
    await writeFile(
      join(sessionsDir, 'sessions.json'),
      JSON.stringify({
        'agent:main:session-delete': {
          sessionId: 'session-delete',
          sessionFile: join(sessionsDir, 'session-delete.jsonl'),
        },
      }, null, 2),
      'utf8',
    );
    await writeFile(join(sessionsDir, 'session-delete.jsonl'), 'live transcript', 'utf8');
    await writeFile(join(sessionsDir, 'session-delete.deleted.jsonl'), 'older delete', 'utf8');
    parseJsonBodyMock.mockResolvedValueOnce({
      sessionKey: 'agent:main:session-delete',
    });

    const { handleSessionRoutes } = await import('@electron/api/routes/sessions');
    const handled = await handleSessionRoutes(
      { method: 'POST' } as IncomingMessage,
      {} as ServerResponse,
      new URL('http://127.0.0.1:13210/api/sessions/delete'),
      {} as never,
    );

    expect(handled).toBe(true);
    expect(sendJsonMock).toHaveBeenLastCalledWith(expect.anything(), 200, { success: true });
    const stored = JSON.parse(await readFile(join(sessionsDir, 'sessions.json'), 'utf8')) as Record<string, unknown>;
    expect(stored['agent:main:session-delete']).toBeUndefined();
    const backup = JSON.parse(await readFile(join(sessionsDir, 'sessions.json.bak'), 'utf8')) as Record<string, unknown>;
    expect(backup['agent:main:session-delete']).toBeDefined();
    await expect(readFile(join(sessionsDir, 'session-delete.deleted.jsonl'), 'utf8')).resolves.toBe('older delete');
    await expect(readFile(join(sessionsDir, 'session-delete.jsonl'), 'utf8')).rejects.toThrow();

    const deletedFiles = (await readdir(sessionsDir))
      .filter((fileName) => fileName.startsWith('session-delete.jsonl.deleted.'));
    expect(deletedFiles).toHaveLength(1);
    await expect(readFile(join(sessionsDir, deletedFiles[0]!), 'utf8')).resolves.toBe('live transcript');
  });

  it('refuses to delete transcripts outside the session directory', async () => {
    const sessionsDir = join(tempRoot, 'agents', 'main', 'sessions');
    const outsideTranscriptPath = join(tempRoot, 'outside.jsonl');
    await mkdir(sessionsDir, { recursive: true });
    await writeFile(
      join(sessionsDir, 'sessions.json'),
      JSON.stringify({
        'agent:main:session-outside': {
          sessionId: 'session-outside',
          sessionFile: outsideTranscriptPath,
        },
      }, null, 2),
      'utf8',
    );
    await writeFile(outsideTranscriptPath, 'outside transcript', 'utf8');
    parseJsonBodyMock.mockResolvedValueOnce({
      sessionKey: 'agent:main:session-outside',
    });

    const { handleSessionRoutes } = await import('@electron/api/routes/sessions');
    const handled = await handleSessionRoutes(
      { method: 'POST' } as IncomingMessage,
      {} as ServerResponse,
      new URL('http://127.0.0.1:13210/api/sessions/delete'),
      {} as never,
    );

    expect(handled).toBe(true);
    expect(sendJsonMock).toHaveBeenLastCalledWith(expect.anything(), 400, expect.objectContaining({
      success: false,
    }));
    const stored = JSON.parse(await readFile(join(sessionsDir, 'sessions.json'), 'utf8')) as Record<string, unknown>;
    expect(stored['agent:main:session-outside']).toBeDefined();
    await expect(readFile(outsideTranscriptPath, 'utf8')).resolves.toBe('outside transcript');
  });

  it('removes a session index entry when its transcript is already missing', async () => {
    const sessionsDir = join(tempRoot, 'agents', 'main', 'sessions');
    await mkdir(sessionsDir, { recursive: true });
    await writeFile(
      join(sessionsDir, 'sessions.json'),
      JSON.stringify({
        'agent:main:session-missing-file': {
          sessionId: 'session-missing-file',
          sessionFile: join(sessionsDir, 'session-missing-file.jsonl'),
        },
      }, null, 2),
      'utf8',
    );
    parseJsonBodyMock.mockResolvedValueOnce({
      sessionKey: 'agent:main:session-missing-file',
    });

    const { handleSessionRoutes } = await import('@electron/api/routes/sessions');
    const handled = await handleSessionRoutes(
      { method: 'POST' } as IncomingMessage,
      {} as ServerResponse,
      new URL('http://127.0.0.1:13210/api/sessions/delete'),
      {} as never,
    );

    expect(handled).toBe(true);
    expect(sendJsonMock).toHaveBeenLastCalledWith(expect.anything(), 200, { success: true });
    const stored = JSON.parse(await readFile(join(sessionsDir, 'sessions.json'), 'utf8')) as Record<string, unknown>;
    expect(stored['agent:main:session-missing-file']).toBeUndefined();
  });

  it('lists archived sessions from the dedicated archive route', async () => {
    const sessionsDir = join(tempRoot, 'agents', 'main', 'sessions');
    await mkdir(sessionsDir, { recursive: true });
    await writeFile(
      join(sessionsDir, 'sessions.json'),
      JSON.stringify({
        sessions: [
          {
            key: 'agent:main:session-archived',
            file: 'session-archived.jsonl',
            label: 'Archived session',
            archived: true,
            archivedAt: 200,
            createdAt: 100,
          },
          {
            key: 'agent:main:session-active',
            file: 'session-active.jsonl',
            label: 'Active session',
            updatedAt: 300,
          },
        ],
      }, null, 2),
      'utf8',
    );
    await writeFile(join(sessionsDir, 'session-archived.jsonl'), '', 'utf8');
    await writeFile(join(sessionsDir, 'session-active.jsonl'), '', 'utf8');

    const { handleSessionRoutes } = await import('@electron/api/routes/sessions');
    const handled = await handleSessionRoutes(
      { method: 'GET' } as IncomingMessage,
      {} as ServerResponse,
      new URL('http://127.0.0.1:13210/api/sessions/archived'),
      {} as never,
    );

    expect(handled).toBe(true);
    expect(sendJsonMock).toHaveBeenLastCalledWith(expect.anything(), 200, expect.objectContaining({
      success: true,
      sessions: [
        expect.objectContaining({
          key: 'agent:main:session-archived',
          label: 'Archived session',
          archived: true,
          archivedAt: 200,
          createdAt: 100,
        }),
      ],
    }));
  });

  it('searches active and archived session transcripts', async () => {
    const sessionsDir = join(tempRoot, 'agents', 'main', 'sessions');
    await mkdir(sessionsDir, { recursive: true });
    await writeFile(
      join(sessionsDir, 'sessions.json'),
      JSON.stringify({
        sessions: [
          {
            key: 'agent:main:session-active-search',
            file: 'session-active-search.jsonl',
            label: 'Active Search',
            updatedAt: 300,
          },
          {
            key: 'agent:main:session-archived-search',
            file: 'session-archived-search.jsonl',
            label: 'Archived Search',
            archived: true,
            archivedAt: 200,
            updatedAt: 200,
          },
        ],
      }, null, 2),
      'utf8',
    );
    await writeFile(
      join(sessionsDir, 'session-active-search.jsonl'),
      `${JSON.stringify({
        message: {
          id: 'active-message',
          role: 'user',
          content: 'Find the lunar keyword in active chat',
          timestamp: 300,
        },
      })}\n`,
      'utf8',
    );
    await writeFile(
      join(sessionsDir, 'session-archived-search.jsonl'),
      `${JSON.stringify({
        message: {
          id: 'archived-message',
          role: 'assistant',
          content: [
            { type: 'thinking', thinking: 'The hidden-only phrase lives in archived thinking' },
            { type: 'text', text: 'The lunar keyword lives in archived visible text' },
          ],
          timestamp: 200,
        },
      })}\n`,
      'utf8',
    );
    parseJsonBodyMock.mockResolvedValueOnce({
      query: 'lunar keyword',
      includeArchived: true,
      limit: 10,
    });

    const { handleSessionRoutes } = await import('@electron/api/routes/sessions');
    const handled = await handleSessionRoutes(
      { method: 'POST' } as IncomingMessage,
      {} as ServerResponse,
      new URL('http://127.0.0.1:13210/api/sessions/search'),
      {} as never,
    );

    expect(handled).toBe(true);
    expect(sendJsonMock).toHaveBeenLastCalledWith(expect.anything(), 200, {
      success: true,
      results: [
        expect.objectContaining({
          sessionKey: 'agent:main:session-active-search',
          sessionLabel: 'Active Search',
          archived: false,
          messageId: 'active-message',
          snippet: expect.stringContaining('lunar keyword'),
        }),
        expect.objectContaining({
          sessionKey: 'agent:main:session-archived-search',
          sessionLabel: 'Archived Search',
          archived: true,
          messageId: 'archived-message',
          snippet: expect.stringContaining('lunar keyword'),
        }),
      ],
    });
  });

  it('excludes hidden transcript content from global session search', async () => {
    const sessionsDir = join(tempRoot, 'agents', 'main', 'sessions');
    await mkdir(sessionsDir, { recursive: true });
    await writeFile(
      join(sessionsDir, 'sessions.json'),
      JSON.stringify({
        sessions: [
          {
            key: 'agent:main:hidden-search',
            file: 'hidden-search.jsonl',
            label: 'Hidden Search',
            updatedAt: 300,
          },
        ],
      }, null, 2),
      'utf8',
    );
    await writeFile(
      join(sessionsDir, 'hidden-search.jsonl'),
      [
        JSON.stringify({
          message: {
            id: 'hidden-thinking',
            role: 'assistant',
            content: [
              { type: 'thinking', thinking: 'Hidden-only galaxy phrase' },
              { type: 'tool_use', id: 'tool-1', name: 'hidden_tool_name', input: { query: 'secret moon' } },
              { type: 'text', text: 'Visible assistant response' },
            ],
            toolName: 'hidden_top_level_tool',
            timestamp: 300,
          },
        }),
        JSON.stringify({
          type: 'compaction',
          id: 'hidden-compaction',
          timestamp: 301,
        }),
      ].join('\n'),
      'utf8',
    );
    parseJsonBodyMock.mockResolvedValueOnce({
      query: 'Hidden-only galaxy phrase',
      includeArchived: true,
      limit: 10,
    });

    const { handleSessionRoutes } = await import('@electron/api/routes/sessions');
    const handled = await handleSessionRoutes(
      { method: 'POST' } as IncomingMessage,
      {} as ServerResponse,
      new URL('http://127.0.0.1:13210/api/sessions/search'),
      {} as never,
    );

    expect(handled).toBe(true);
    expect(sendJsonMock).toHaveBeenLastCalledWith(expect.anything(), 200, {
      success: true,
      results: [],
    });
  });

  it('does not leak unknown assistant content blocks into global session search', async () => {
    const sessionsDir = join(tempRoot, 'agents', 'main', 'sessions');
    await mkdir(sessionsDir, { recursive: true });
    await writeFile(
      join(sessionsDir, 'sessions.json'),
      JSON.stringify({
        sessions: [
          {
            key: 'agent:main:unknown-block-search',
            file: 'unknown-block-search.jsonl',
            label: 'Unknown Block Search',
            updatedAt: 300,
          },
        ],
      }, null, 2),
      'utf8',
    );
    await writeFile(
      join(sessionsDir, 'unknown-block-search.jsonl'),
      `${JSON.stringify({
        message: {
          id: 'unknown-content-block',
          role: 'assistant',
          content: [
            { type: 'internal_status', content: 'Hidden-only nebula phrase' },
          ],
          timestamp: 300,
        },
      })}\n`,
      'utf8',
    );
    parseJsonBodyMock.mockResolvedValueOnce({
      query: 'Hidden-only nebula phrase',
      includeArchived: true,
      limit: 10,
    });

    const { handleSessionRoutes } = await import('@electron/api/routes/sessions');
    const handled = await handleSessionRoutes(
      { method: 'POST' } as IncomingMessage,
      {} as ServerResponse,
      new URL('http://127.0.0.1:13210/api/sessions/search'),
      {} as never,
    );

    expect(handled).toBe(true);
    expect(sendJsonMock).toHaveBeenLastCalledWith(expect.anything(), 200, {
      success: true,
      results: [],
    });
  });

  it('excludes leaked assistant reasoning ending in NO_REPLY from global session search', async () => {
    const sessionsDir = join(tempRoot, 'agents', 'main', 'sessions');
    await mkdir(sessionsDir, { recursive: true });
    await writeFile(
      join(sessionsDir, 'sessions.json'),
      JSON.stringify({
        sessions: [
          {
            key: 'agent:main:leaked-no-reply-search',
            file: 'leaked-no-reply-search.jsonl',
            label: 'Leaked No Reply Search',
            updatedAt: 300,
          },
        ],
      }, null, 2),
      'utf8',
    );
    await writeFile(
      join(sessionsDir, 'leaked-no-reply-search.jsonl'),
      `${JSON.stringify({
        message: {
          id: 'leaked-no-reply',
          role: 'assistant',
          content: LEAKED_ASSISTANT_NO_REPLY_TEXT,
          timestamp: 300,
        },
      })}\n`,
      'utf8',
    );
    parseJsonBodyMock.mockResolvedValueOnce({
      query: 'NO_REPLY',
      includeArchived: true,
      limit: 10,
    });

    const { handleSessionRoutes } = await import('@electron/api/routes/sessions');
    const handled = await handleSessionRoutes(
      { method: 'POST' } as IncomingMessage,
      {} as ServerResponse,
      new URL('http://127.0.0.1:13210/api/sessions/search'),
      {} as never,
    );

    expect(handled).toBe(true);
    expect(sendJsonMock).toHaveBeenLastCalledWith(expect.anything(), 200, {
      success: true,
      results: [],
    });
  });

  it('builds global search snippets from Unicode-safe match offsets', async () => {
    const sessionsDir = join(tempRoot, 'agents', 'main', 'sessions');
    await mkdir(sessionsDir, { recursive: true });
    await writeFile(
      join(sessionsDir, 'sessions.json'),
      JSON.stringify({
        sessions: [
          {
            key: 'agent:main:unicode-search',
            file: 'unicode-search.jsonl',
            label: 'Unicode Search',
            updatedAt: 300,
          },
        ],
      }, null, 2),
      'utf8',
    );
    await writeFile(
      join(sessionsDir, 'unicode-search.jsonl'),
      `${JSON.stringify({
        message: {
          id: 'unicode-message',
          role: 'assistant',
          content: `${'İ'.repeat(100)} lunar keyword after expanded lowercase chars`,
          timestamp: 300,
        },
      })}\n`,
      'utf8',
    );
    parseJsonBodyMock.mockResolvedValueOnce({
      query: 'lunar keyword',
      includeArchived: true,
      limit: 10,
    });

    const { handleSessionRoutes } = await import('@electron/api/routes/sessions');
    const handled = await handleSessionRoutes(
      { method: 'POST' } as IncomingMessage,
      {} as ServerResponse,
      new URL('http://127.0.0.1:13210/api/sessions/search'),
      {} as never,
    );

    expect(handled).toBe(true);
    expect(sendJsonMock).toHaveBeenLastCalledWith(expect.anything(), 200, {
      success: true,
      results: [
        expect.objectContaining({
          messageId: 'unicode-message',
          snippet: expect.stringContaining('lunar keyword'),
        }),
      ],
    });
  });

  it('returns an empty global session search result for blank queries', async () => {
    parseJsonBodyMock.mockResolvedValueOnce({
      query: '   ',
    });

    const { handleSessionRoutes } = await import('@electron/api/routes/sessions');
    const handled = await handleSessionRoutes(
      { method: 'POST' } as IncomingMessage,
      {} as ServerResponse,
      new URL('http://127.0.0.1:13210/api/sessions/search'),
      {} as never,
    );

    expect(handled).toBe(true);
    expect(sendJsonMock).toHaveBeenLastCalledWith(expect.anything(), 200, {
      success: true,
      results: [],
    });
  });
});

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { reconcileOrphanTranscriptsForSessionsDir } from '@electron/utils/session-store-reconcile';

describe('session-store-reconcile', () => {
  let tempRoot = '';

  beforeEach(async () => {
    tempRoot = join(await import('node:os').then((os) => os.tmpdir()), `clawx-reconcile-${Date.now()}`);
    await mkdir(join(tempRoot, 'sessions'), { recursive: true });
  });

  afterEach(async () => {
    if (!tempRoot) return;
    await import('node:fs/promises').then(({ rm }) => rm(tempRoot, { recursive: true, force: true }));
  });

  it('registers uuid transcript files missing from sessions.json', async () => {
    const sessionsDir = join(tempRoot, 'sessions');
    const sessionId = '4797b7ea-f9ac-46f2-98ee-2c573dfe2d9e';
    const transcriptPath = join(sessionsDir, `${sessionId}.jsonl`);

    await writeFile(
      join(sessionsDir, 'sessions.json'),
      JSON.stringify({
        'agent:main:session-existing': {
          sessionId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
          updatedAt: 1,
          sessionFile: join(sessionsDir, 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee.jsonl'),
        },
      }, null, 2),
      'utf8',
    );

    await writeFile(
      transcriptPath,
      [
        JSON.stringify({
          type: 'session',
          version: 3,
          id: sessionId,
          timestamp: '2026-05-27T02:15:56.169Z',
        }),
        JSON.stringify({
          type: 'message',
          message: {
            role: 'user',
            content: [{ type: 'text', text: '财务报销 skill 测试' }],
            timestamp: 1779865594391,
          },
        }),
      ].join('\n') + '\n',
      'utf8',
    );

    const result = await reconcileOrphanTranscriptsForSessionsDir('main', sessionsDir);
    expect(result.added).toBe(1);
    expect(result.sessionKeys[0]).toBe('agent:main:session-1779848156169');

    const stored = JSON.parse(await readFile(join(sessionsDir, 'sessions.json'), 'utf8')) as Record<string, {
      sessionId?: string;
      label?: string;
      sessionFile?: string;
    }>;
    const restored = stored[result.sessionKeys[0]!];
    expect(restored?.sessionId).toBe(sessionId);
    expect(restored?.label).toContain('财务报销');
    expect(restored?.sessionFile).toBe(transcriptPath);
  });

  it('is idempotent when transcript is already indexed', async () => {
    const sessionsDir = join(tempRoot, 'sessions');
    const sessionId = '59919a15-9aba-4590-9b70-fc892c2a4035';
    const transcriptPath = join(sessionsDir, `${sessionId}.jsonl`);

    await writeFile(transcriptPath, `${JSON.stringify({
      type: 'session',
      version: 3,
      id: sessionId,
      timestamp: '2026-05-27T05:40:56.547Z',
    })}\n`, 'utf8');

    await writeFile(
      join(sessionsDir, 'sessions.json'),
      JSON.stringify({
        'agent:main:session-1779860456547': {
          sessionId,
          updatedAt: 1,
          sessionFile: transcriptPath,
        },
      }, null, 2),
      'utf8',
    );

    const result = await reconcileOrphanTranscriptsForSessionsDir('main', sessionsDir);
    expect(result.added).toBe(0);
  });
});

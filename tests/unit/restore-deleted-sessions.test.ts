import { promisify } from 'node:util';
import { execFile as execFileCb } from 'node:child_process';
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, describe, expect, it } from 'vitest';

const execFile = promisify(execFileCb);
const scriptPath = resolve(process.cwd(), 'scripts/restore-deleted-sessions.js');

async function runRestore(homeDir: string, args: string[] = ['--yes']) {
  return await execFile(process.execPath, [scriptPath, ...args], {
    env: {
      ...process.env,
      HOME: homeDir,
      USERPROFILE: homeDir,
    },
  });
}

describe('restore-deleted-sessions script', () => {
  let tempRoot = '';

  afterEach(async () => {
    if (tempRoot) {
      await chmod(join(tempRoot, '.openclaw', 'agents', 'main', 'sessions', 'sessions.json'), 0o644).catch(() => undefined);
      await rm(tempRoot, { recursive: true, force: true });
    }
  });

  async function createSessionsDir() {
    tempRoot = await mkdtemp(join(tmpdir(), 'clawx-restore-sessions-'));
    const sessionsDir = join(tempRoot, '.openclaw', 'agents', 'main', 'sessions');
    await mkdir(sessionsDir, { recursive: true });
    return sessionsDir;
  }

  it('restores non-UUID transcripts and keeps timestamped delete collisions separate', async () => {
    const sessionsDir = await createSessionsDir();
    await writeFile(join(sessionsDir, 'sessions.json'), '{}', 'utf8');
    await writeFile(join(sessionsDir, 'main.deleted.jsonl'), '{"timestamp":"2026-01-01T00:00:00.000Z"}\n', 'utf8');
    await writeFile(join(sessionsDir, 'main.jsonl.deleted.2026-01-02T00-00-00-000Z'), '{"timestamp":"2026-01-02T00:00:00.000Z"}\n', 'utf8');

    const { stdout } = await runRestore(tempRoot);

    expect(stdout).toContain('Restored: 2');
    expect(await readFile(join(sessionsDir, 'main.jsonl'), 'utf8')).toContain('2026-01-01');
    expect(await readFile(join(sessionsDir, 'main.restored-2.jsonl'), 'utf8')).toContain('2026-01-02');
    expect(existsSync(join(sessionsDir, 'main.deleted.jsonl'))).toBe(false);
    expect(existsSync(join(sessionsDir, 'main.jsonl.deleted.2026-01-02T00-00-00-000Z'))).toBe(false);

    const stored = JSON.parse(await readFile(join(sessionsDir, 'sessions.json'), 'utf8')) as Record<string, {
      sessionId: string;
      sessionFile: string;
    }>;
    expect(stored['agent:main:restored-main']).toMatchObject({
      sessionId: 'main',
      sessionFile: join(sessionsDir, 'main.jsonl'),
    });
    expect(stored['agent:main:restored-main.restored-2']).toMatchObject({
      sessionId: 'main.restored-2',
      sessionFile: join(sessionsDir, 'main.restored-2.jsonl'),
    });
  });

  it('preserves sessions array store shape when adding restored entries', async () => {
    const sessionsDir = await createSessionsDir();
    await writeFile(join(sessionsDir, 'sessions.json'), JSON.stringify({ sessions: [] }, null, 2), 'utf8');
    await writeFile(join(sessionsDir, 'session-a.deleted.jsonl'), '{"timestamp":"2026-01-01T00:00:00.000Z"}\n', 'utf8');

    await runRestore(tempRoot);

    const stored = JSON.parse(await readFile(join(sessionsDir, 'sessions.json'), 'utf8')) as {
      sessions: Array<{ key: string; sessionId: string; sessionFile: string }>;
      [key: string]: unknown;
    };
    expect(stored.sessions).toHaveLength(1);
    expect(stored.sessions[0]).toMatchObject({
      key: 'agent:main:restored-session-a',
      sessionId: 'session-a',
      sessionFile: join(sessionsDir, 'session-a.jsonl'),
    });
    expect(stored['agent:main:restored-session-a']).toBeUndefined();
  });

  it('rolls back renamed transcripts when sessions.json cannot be written', async () => {
    const sessionsDir = await createSessionsDir();
    await writeFile(join(sessionsDir, 'sessions.json'), '{}', 'utf8');
    await writeFile(join(sessionsDir, 'locked.deleted.jsonl'), '{"timestamp":"2026-01-01T00:00:00.000Z"}\n', 'utf8');
    await chmod(join(sessionsDir, 'sessions.json'), 0o444);

    const { stdout } = await runRestore(tempRoot);

    expect(stdout).toContain('failed to write sessions.json');
    expect(stdout).toContain('ROLLBACK: reverting 1 rename(s)');
    expect(existsSync(join(sessionsDir, 'locked.deleted.jsonl'))).toBe(true);
    expect(existsSync(join(sessionsDir, 'locked.jsonl'))).toBe(false);
  });

  it('skips deleted transcripts whose sessionId is already indexed', async () => {
    const sessionsDir = await createSessionsDir();
    await writeFile(join(sessionsDir, 'sessions.json'), JSON.stringify({
      'agent:main:existing': {
        sessionId: 'existing',
        sessionFile: join(sessionsDir, 'existing.jsonl'),
      },
    }, null, 2), 'utf8');
    await writeFile(join(sessionsDir, 'existing.deleted.jsonl'), '{"timestamp":"2026-01-01T00:00:00.000Z"}\n', 'utf8');

    const { stdout } = await runRestore(tempRoot);

    expect(stdout).toContain('Restored: 0');
    expect(stdout).toContain('Skipped: 1');
    expect(stdout).toContain('sessionId existing already in sessions.json');
    expect(existsSync(join(sessionsDir, 'existing.deleted.jsonl'))).toBe(true);
    expect(existsSync(join(sessionsDir, 'existing.jsonl'))).toBe(false);
  });

  it('limits restore work to the requested agent filter', async () => {
    const mainSessionsDir = await createSessionsDir();
    const workSessionsDir = join(tempRoot, '.openclaw', 'agents', 'work', 'sessions');
    await mkdir(workSessionsDir, { recursive: true });
    await writeFile(join(mainSessionsDir, 'sessions.json'), '{}', 'utf8');
    await writeFile(join(workSessionsDir, 'sessions.json'), '{}', 'utf8');
    await writeFile(join(mainSessionsDir, 'main-only.deleted.jsonl'), '{"timestamp":"2026-01-01T00:00:00.000Z"}\n', 'utf8');
    await writeFile(join(workSessionsDir, 'work-only.deleted.jsonl'), '{"timestamp":"2026-01-02T00:00:00.000Z"}\n', 'utf8');

    const { stdout } = await runRestore(tempRoot, ['--yes', '--agent', 'work']);

    expect(stdout).toContain('Agent filter: work');
    expect(stdout).toContain('Found 1 deleted session file(s)');
    expect(existsSync(join(mainSessionsDir, 'main-only.deleted.jsonl'))).toBe(true);
    expect(existsSync(join(mainSessionsDir, 'main-only.jsonl'))).toBe(false);
    expect(existsSync(join(workSessionsDir, 'work-only.deleted.jsonl'))).toBe(false);
    expect(existsSync(join(workSessionsDir, 'work-only.jsonl'))).toBe(true);
  });
});

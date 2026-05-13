import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { atomicWriteJsonWithBackup } from '@electron/utils/atomic-json-file';

describe('atomicWriteJsonWithBackup', () => {
  let tempRoot = '';

  beforeEach(async () => {
    tempRoot = await mkdtemp(join(tmpdir(), 'clawx-atomic-json-'));
  });

  afterEach(async () => {
    if (tempRoot) {
      await rm(tempRoot, { recursive: true, force: true });
    }
  });

  it('writes JSON atomically and keeps a backup of the previous file', async () => {
    const filePath = join(tempRoot, 'sessions.json');
    await writeFile(filePath, '{"sessions":[{"key":"old"}]}\n', 'utf8');

    await atomicWriteJsonWithBackup(filePath, {
      sessions: [{ key: 'new' }],
    }, { backupCurrent: true });

    await expect(readFile(filePath, 'utf8')).resolves.toBe('{\n  "sessions": [\n    {\n      "key": "new"\n    }\n  ]\n}\n');
    await expect(readFile(`${filePath}.bak`, 'utf8')).resolves.toBe('{"sessions":[{"key":"old"}]}\n');
  });

  it('does not create a backup when the target does not exist yet', async () => {
    const filePath = join(tempRoot, 'nested', 'sessions.json');

    await atomicWriteJsonWithBackup(filePath, { sessions: [] }, { backupCurrent: true });

    await expect(readFile(filePath, 'utf8')).resolves.toBe('{\n  "sessions": []\n}\n');
    await expect(readFile(`${filePath}.bak`, 'utf8')).rejects.toThrow();
  });
});

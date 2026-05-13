import { describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { isPathInsideDirectory, isSessionTranscriptPath } from '@electron/utils/session-transcript-path';

describe('session transcript path guards', () => {
  const sessionsDir = join('/tmp', 'openclaw', 'agents', 'main', 'sessions');

  it('accepts jsonl transcripts inside the session directory', () => {
    expect(isSessionTranscriptPath(sessionsDir, join(sessionsDir, 'session-a.jsonl'))).toBe(true);
    expect(isSessionTranscriptPath(sessionsDir, join(sessionsDir, 'archive', 'session-b.deleted.jsonl'))).toBe(true);
  });

  it('rejects paths outside the session directory', () => {
    expect(isSessionTranscriptPath(sessionsDir, join(sessionsDir, '..', 'outside.jsonl'))).toBe(false);
    expect(isSessionTranscriptPath(sessionsDir, join('/tmp', 'openclaw', 'outside.jsonl'))).toBe(false);
  });

  it('rejects non-jsonl files even when they are inside the session directory', () => {
    expect(isSessionTranscriptPath(sessionsDir, join(sessionsDir, 'session-a.txt'))).toBe(false);
  });

  it('does not reject inside filenames that merely start with two dots', () => {
    expect(isPathInsideDirectory(sessionsDir, join(sessionsDir, '..valid-name.jsonl'))).toBe(true);
  });
});

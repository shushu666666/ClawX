import { isAbsolute, relative, resolve, sep } from 'node:path';

export function isPathInsideDirectory(parentDir: string, candidatePath: string): boolean {
  const relativePath = relative(resolve(parentDir), resolve(candidatePath));
  return relativePath === ''
    || (!isAbsolute(relativePath) && relativePath !== '..' && !relativePath.startsWith(`..${sep}`));
}

export function isSessionTranscriptPath(sessionsDir: string, candidatePath: string): boolean {
  return /\.jsonl$/i.test(candidatePath) && isPathInsideDirectory(sessionsDir, candidatePath);
}

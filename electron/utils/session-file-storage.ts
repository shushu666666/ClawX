import { access } from 'node:fs/promises';
import crypto from 'node:crypto';
import { homedir } from 'node:os';
import { basename, extname, join } from 'node:path';

const LEGACY_USER_UPLOAD_DIR = join(homedir(), '.openclaw', 'media', 'outbound');
const SESSION_UPLOADS_DIR_NAME = 'uploads';
const MAX_SAFE_SEGMENT_LENGTH = 48;

type ParsedSessionKey = {
  agentId: string;
  sessionSuffix: string;
};

function sanitizePathSegment(value: string, fallback: string): string {
  const sanitized = value
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^[.-]+|[.-]+$/g, '')
    .slice(0, MAX_SAFE_SEGMENT_LENGTH);

  return sanitized || fallback;
}

function parseSessionKey(sessionKey?: string | null): ParsedSessionKey | null {
  if (typeof sessionKey !== 'string' || !sessionKey.startsWith('agent:')) {
    return null;
  }

  const parts = sessionKey.split(':');
  if (parts.length < 3) {
    return null;
  }

  const agentId = parts[1]?.trim();
  const sessionSuffix = parts.slice(2).join(':').trim();
  if (!agentId || !sessionSuffix) {
    return null;
  }

  return { agentId, sessionSuffix };
}

function buildSessionDirectoryName(sessionSuffix: string): string {
  const safeLabel = sanitizePathSegment(sessionSuffix, 'session');
  const hash = crypto
    .createHash('sha1')
    .update(sessionSuffix)
    .digest('hex')
    .slice(0, 8);

  return `${safeLabel}-${hash}`;
}

export function getDefaultUserUploadDir(): string {
  return LEGACY_USER_UPLOAD_DIR;
}

export function resolveUserUploadStorageDirForBase(
  baseDir: string,
  sessionKey?: string | null,
): string {
  const normalizedBaseDir = baseDir.trim();
  if (!normalizedBaseDir) {
    return LEGACY_USER_UPLOAD_DIR;
  }

  const parsed = parseSessionKey(sessionKey);
  if (!parsed) {
    return join(normalizedBaseDir, 'shared', SESSION_UPLOADS_DIR_NAME);
  }

  const safeAgentId = sanitizePathSegment(parsed.agentId, 'agent');
  const safeSessionDir = buildSessionDirectoryName(parsed.sessionSuffix);
  return join(normalizedBaseDir, safeAgentId, safeSessionDir, SESSION_UPLOADS_DIR_NAME);
}

export async function resolveUserUploadStorageDir(sessionKey?: string | null): Promise<string> {
  return resolveUserUploadStorageDirForBase('', sessionKey);
}

function sanitizeUploadFileName(originalFileName: string): string {
  const rawName = basename(originalFileName).trim();
  const sanitizedName = Array.from(rawName)
    .map((char) => {
      const code = char.charCodeAt(0);
      if (code <= 31 || '\\/:*?"<>|'.includes(char)) {
        return '-';
      }
      return char;
    })
    .join('')
    .replace(/\s+/g, ' ')
    .replace(/^\.+$/, '')
    .trim();

  return sanitizedName || `file-${crypto.randomUUID().slice(0, 8)}`;
}

export async function resolveStagedUploadFilePath(
  targetDir: string,
  originalFileName: string,
): Promise<string> {
  const sanitizedName = sanitizeUploadFileName(originalFileName);
  const extension = extname(sanitizedName);
  const baseName = basename(sanitizedName, extension) || 'file';

  let candidateName = sanitizedName;
  let suffixIndex = 1;
  while (true) {
    const candidatePath = join(targetDir, candidateName);
    try {
      await access(candidatePath);
      candidateName = `${baseName} (${suffixIndex})${extension}`;
      suffixIndex += 1;
    } catch {
      return candidatePath;
    }
  }
}

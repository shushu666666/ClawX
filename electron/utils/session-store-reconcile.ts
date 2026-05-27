import { readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { sanitizeInboundUserText } from '../../shared/inbound-user-text';
import { atomicWriteJsonWithBackup } from './atomic-json-file';
import { getOpenClawConfigDir } from './paths';

const UUID_JSONL_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jsonl$/i;

export type OrphanReconcileResult = {
  agentId: string;
  added: number;
  sessionKeys: string[];
  skipped: number;
};

function isValidSessionKey(sessionKey: string): boolean {
  return !!sessionKey && sessionKey.startsWith('agent:');
}

function indexSessionIds(entries: Record<string, Record<string, unknown>>): Set<string> {
  const ids = new Set<string>();
  for (const entry of Object.values(entries)) {
    const sessionId = typeof entry.sessionId === 'string'
      ? entry.sessionId.trim()
      : (typeof entry.id === 'string' ? entry.id.trim() : '');
    if (sessionId) {
      ids.add(sessionId.replace(/\.jsonl$/i, ''));
    }
  }
  return ids;
}

function indexSessionEntries(document: Record<string, unknown>): Record<string, Record<string, unknown>> {
  const entries: Record<string, Record<string, unknown>> = {};

  if (Array.isArray(document.sessions)) {
    for (const session of document.sessions as Array<Record<string, unknown>>) {
      const sessionKey = typeof session.key === 'string'
        ? session.key
        : (typeof session.sessionKey === 'string' ? session.sessionKey : '');
      if (!isValidSessionKey(sessionKey)) continue;
      entries[sessionKey] = { ...session, key: sessionKey };
    }
    return entries;
  }

  for (const [sessionKey, entry] of Object.entries(document)) {
    if (!isValidSessionKey(sessionKey)) continue;
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    entries[sessionKey] = { ...(entry as Record<string, unknown>), key: sessionKey };
  }

  return entries;
}

function buildObjectMapDocument(entries: Record<string, Record<string, unknown>>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(entries).map(([sessionKey, entry]) => {
      const normalized = { ...entry };
      if (normalized.key === sessionKey) {
        delete normalized.key;
      }
      return [sessionKey, normalized];
    }),
  );
}

async function readSessionStoreDocument(sessionsJsonPath: string): Promise<Record<string, unknown>> {
  try {
    const raw = await readFile(sessionsJsonPath, 'utf8');
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // 无索引文件时从空文档开始
  }
  return {};
}

function parseTimestampMs(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === 'string' && value.trim()) {
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }
  return undefined;
}

async function readTranscriptSessionHeader(filePath: string): Promise<{ sessionId: string; createdAtMs: number } | null> {
  try {
    const raw = await readFile(filePath, 'utf8');
    const firstLine = raw.split('\n').find((line) => line.trim());
    if (!firstLine) return null;
    const parsed = JSON.parse(firstLine) as Record<string, unknown>;
    if (parsed.type !== 'session') return null;
    const sessionId = typeof parsed.id === 'string' && parsed.id.trim()
      ? parsed.id.trim()
      : '';
    if (!sessionId) return null;
    const createdAtMs = parseTimestampMs(parsed.timestamp) ?? Date.now();
    return { sessionId, createdAtMs };
  } catch {
    return null;
  }
}

function extractTextFromMessageContent(content: unknown): string {
  if (typeof content === 'string') {
    return content.trim();
  }
  if (!Array.isArray(content)) {
    return '';
  }
  const parts: string[] = [];
  for (const block of content) {
    if (!block || typeof block !== 'object') continue;
    const record = block as Record<string, unknown>;
    if (record.type === 'text' && typeof record.text === 'string' && record.text.trim()) {
      parts.push(record.text.trim());
    }
  }
  return parts.join('\n').trim();
}

async function readLastTranscriptTimestampMs(filePath: string): Promise<number | undefined> {
  try {
    const raw = await readFile(filePath, 'utf8');
    const lines = raw.split('\n').filter((line) => line.trim());
    for (let index = lines.length - 1; index >= 0; index -= 1) {
      try {
        const parsed = JSON.parse(lines[index] ?? '') as Record<string, unknown>;
        const message = parsed.message && typeof parsed.message === 'object'
          ? parsed.message as Record<string, unknown>
          : parsed;
        const timestamp = parseTimestampMs(message.timestamp ?? parsed.timestamp);
        if (timestamp !== undefined) {
          return timestamp;
        }
      } catch {
        // 忽略损坏行
      }
    }
  } catch {
    // ignore
  }
  return undefined;
}

async function readFirstUserMessageLabel(filePath: string): Promise<string | undefined> {
  try {
    const raw = await readFile(filePath, 'utf8');
    const lines = raw.split('\n').filter((line) => line.trim());
    for (const line of lines) {
      try {
        const parsed = JSON.parse(line) as Record<string, unknown>;
        const message = parsed.message && typeof parsed.message === 'object'
          ? parsed.message as Record<string, unknown>
          : parsed;
        if (message.role !== 'user') continue;
        const text = sanitizeInboundUserText(extractTextFromMessageContent(message.content));
        if (!text) continue;
        return text.length > 50 ? `${text.slice(0, 50)}...` : text;
      } catch {
        // ignore
      }
    }
  } catch {
    // ignore
  }
  return undefined;
}

function chooseAvailableSessionKey(
  agentId: string,
  createdAtMs: number,
  entries: Record<string, Record<string, unknown>>,
  reservedKeys: Set<string>,
): string {
  const base = `agent:${agentId}:session-${Math.trunc(createdAtMs)}`;
  let candidate = base;
  let attempt = 2;
  while (entries[candidate] || reservedKeys.has(candidate)) {
    candidate = `${base}-${attempt}`;
    attempt += 1;
  }
  reservedKeys.add(candidate);
  return candidate;
}

function buildReconciledSessionEntry(params: {
  sessionId: string;
  sessionFile: string;
  updatedAt: number;
  label?: string;
}): Record<string, unknown> {
  const entry: Record<string, unknown> = {
    sessionId: params.sessionId,
    updatedAt: params.updatedAt,
    chatType: 'direct',
    deliveryContext: { channel: 'webchat' },
    lastChannel: 'webchat',
    origin: {
      label: 'Deep AI Worker',
      provider: 'webchat',
      surface: 'webchat',
      chatType: 'direct',
    },
    sessionFile: params.sessionFile,
    systemSent: false,
    abortedLastRun: false,
  };
  if (params.label) {
    entry.label = params.label;
    entry.firstUserMessagePreview = params.label;
  }
  return entry;
}

/**
 * 将 sessions 目录下存在 transcript、但 sessions.json 未登记的 UUID 会话补回索引。
 */
export async function reconcileOrphanTranscriptsForSessionsDir(
  agentId: string,
  sessionsDir: string,
  options?: { dryRun?: boolean },
): Promise<OrphanReconcileResult> {
  const sessionsJsonPath = join(sessionsDir, 'sessions.json');
  const document = await readSessionStoreDocument(sessionsJsonPath);
  const entries = indexSessionEntries(document);
  const indexedSessionIds = indexSessionIds(entries);
  const reservedKeys = new Set<string>();
  const addedSessionKeys: string[] = [];
  let skipped = 0;

  const dirEntries = await readdir(sessionsDir).catch(() => null);
  if (!dirEntries) {
    return { agentId, added: 0, sessionKeys: [], skipped: 0 };
  }

  for (const fileName of dirEntries) {
    if (!UUID_JSONL_PATTERN.test(fileName)) continue;
    const sessionId = fileName.replace(/\.jsonl$/i, '');
    if (indexedSessionIds.has(sessionId)) {
      skipped += 1;
      continue;
    }

    const transcriptPath = join(sessionsDir, fileName);
    // 单个 transcript 的任何 I/O 错误（被并发删除/权限问题等）都不应中断整轮 reconcile
    try {
      const header = await readTranscriptSessionHeader(transcriptPath);
      if (!header || header.sessionId !== sessionId) {
        skipped += 1;
        continue;
      }

      const fileStat = await stat(transcriptPath);
      const lastTranscriptTs = await readLastTranscriptTimestampMs(transcriptPath);
      const updatedAt = Math.max(
        lastTranscriptTs ?? 0,
        fileStat.mtimeMs,
        header.createdAtMs,
      );
      const label = await readFirstUserMessageLabel(transcriptPath);
      const sessionKey = chooseAvailableSessionKey(agentId, header.createdAtMs, entries, reservedKeys);
      entries[sessionKey] = buildReconciledSessionEntry({
        sessionId,
        sessionFile: transcriptPath,
        updatedAt,
        label,
      });
      indexedSessionIds.add(sessionId);
      addedSessionKeys.push(sessionKey);
    } catch {
      skipped += 1;
    }
  }

  if (addedSessionKeys.length === 0 || options?.dryRun === true) {
    return { agentId, added: addedSessionKeys.length, sessionKeys: addedSessionKeys, skipped };
  }

  const nextDocument = Array.isArray(document.sessions)
    ? {
        ...document,
        sessions: [
          ...(document.sessions as Array<Record<string, unknown>>),
          ...addedSessionKeys.map((sessionKey) => ({
            ...entries[sessionKey],
            key: sessionKey,
          })),
        ],
      }
    : buildObjectMapDocument(entries);

  await atomicWriteJsonWithBackup(sessionsJsonPath, nextDocument, { backupCurrent: true });
  return { agentId, added: addedSessionKeys.length, sessionKeys: addedSessionKeys, skipped };
}

export async function reconcileAllAgentOrphanTranscripts(options?: {
  dryRun?: boolean;
  configDir?: string;
}): Promise<OrphanReconcileResult[]> {
  const agentsRoot = join(options?.configDir ?? getOpenClawConfigDir(), 'agents');
  const results: OrphanReconcileResult[] = [];

  const agentNames = await readdir(agentsRoot, { withFileTypes: true })
    .then((entries) => entries
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name))
    .catch(() => null);
  if (!agentNames) {
    return results;
  }

  for (const agentId of agentNames) {
    const sessionsDir = join(agentsRoot, agentId, 'sessions');
    try {
      results.push(await reconcileOrphanTranscriptsForSessionsDir(agentId, sessionsDir, options));
    } catch {
      results.push({ agentId, added: 0, sessionKeys: [], skipped: 0 });
    }
  }

  return results;
}

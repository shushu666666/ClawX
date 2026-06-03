import type { IncomingMessage, ServerResponse } from 'http';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import {
  normalizeSessionTranscriptId,
  shouldPreferWorkflowSessionKey,
} from '../../../shared/session-workflow-keys';
import { sanitizeInboundUserText } from '../../../shared/inbound-user-text';
import {
  isAssistantControlVisibleText,
  sanitizeAssistantMessageVisibleText,
  sanitizeAssistantVisibleText,
} from '../../../shared/assistant-visible-text';
import { getOpenClawConfigDir } from '../../utils/paths';
import { logger } from '../../utils/logger';
import { isSessionTranscriptPath } from '../../utils/session-transcript-path';
import { atomicWriteJsonWithBackup } from '../../utils/atomic-json-file';
import { reconcileOrphanTranscriptsForSessionsDir } from '../../utils/session-store-reconcile';
import {
  CHAT_HISTORY_MAX_LIMIT,
  buildHistoryCursor,
  parseHistoryCursor,
  normalizeChatHistoryLimit,
  normalizeChatHistoryTurnLimit,
  trimHistoryPageToPayload,
} from '../../utils/chat-history-payload';
import type { HostApiContext } from '../context';
import { parseJsonBody, sendJson } from '../route-utils';

const SESSION_NAME_MAX_CHARS = 30;
const TRANSCRIPT_TAIL_CHUNK_BYTES = 64 * 1024;
const SESSION_SEARCH_DEFAULT_LIMIT = 50;
const SESSION_SEARCH_MAX_LIMIT = 100;
const SESSION_SEARCH_MAX_MATCHES_PER_SESSION = 3;
function isPreCompactionMemoryFlushPrompt(text: string): boolean {
  const normalized = text.trim();
  return /^Pre-compaction memory flush\./i.test(normalized)
    && /Store durable memories only in memory\//i.test(normalized)
    && /reply with NO_REPLY\./i.test(normalized);
}

function countUnicodeChars(value: string): number {
  return Array.from(value).length;
}

function truncateUnicode(value: string, maxChars: number): string {
  return Array.from(value).slice(0, maxChars).join('');
}

function isValidSessionKey(sessionKey: string): boolean {
  return !!sessionKey && sessionKey.startsWith('agent:');
}

function getSessionPaths(sessionKey: string): { agentId: string; sessionsDir: string; sessionsJsonPath: string } | null {
  if (!isValidSessionKey(sessionKey)) return null;
  const parts = sessionKey.split(':');
  if (parts.length < 3) return null;
  const agentId = parts[1];
  const sessionsDir = join(getOpenClawConfigDir(), 'agents', agentId, 'sessions');
  const sessionsJsonPath = join(sessionsDir, 'sessions.json');
  return { agentId, sessionsDir, sessionsJsonPath };
}

type SessionStoreIndex = {
  document: Record<string, unknown>;
  entries: Record<string, Record<string, unknown>>;
  raw: string;
  recoveredFromMalformed: boolean;
};

type CacheCounter = {
  hits: number;
  misses: number;
  rebuilds: number;
};

type CatalogDependency = {
  path: string;
  mtimeMs: number | null;
};

type CatalogCacheEntry = {
  includeArchived: boolean;
  includePreviews: boolean;
  rootDependency: CatalogDependency;
  dependencies: CatalogDependency[];
  result: LocalSessionCatalog;
};

type HistoryTailCacheEntry = {
  transcriptPath: string;
  transcriptMtimeMs: number | null;
  limit: number;
  turnLimit: number | null;
  initialThinkingLevel: string | null;
  expiresAt: number;
  result: { messages: Array<Record<string, unknown>>; thinkingLevel: string | null; cursor: string | null; hasMore: boolean };
};

const SESSION_CATALOG_CACHE = new Map<string, CatalogCacheEntry>();
const SESSION_HISTORY_TAIL_CACHE = new Map<string, HistoryTailCacheEntry>();
const SESSION_HISTORY_TAIL_CACHE_TTL_MS = 15_000;
const SESSION_CACHE_STATS: Record<'catalog' | 'historyTail', CacheCounter> = {
  catalog: { hits: 0, misses: 0, rebuilds: 0 },
  historyTail: { hits: 0, misses: 0, rebuilds: 0 },
};

function getCacheHitRate(counter: CacheCounter): string {
  const total = counter.hits + counter.misses;
  if (total <= 0) return '0.0%';
  return `${((counter.hits / total) * 100).toFixed(1)}%`;
}

function logCacheHit(cacheName: 'catalog' | 'historyTail', detail: string): void {
  const counter = SESSION_CACHE_STATS[cacheName];
  counter.hits += 1;
  logger.info(
    `[SessionsCache] ${cacheName} hit (${detail}) hitRate=${getCacheHitRate(counter)} hits=${counter.hits} misses=${counter.misses} rebuilds=${counter.rebuilds}`,
  );
}

function logCacheMiss(cacheName: 'catalog' | 'historyTail', detail: string): void {
  const counter = SESSION_CACHE_STATS[cacheName];
  counter.misses += 1;
  logger.info(
    `[SessionsCache] ${cacheName} miss (${detail}) hitRate=${getCacheHitRate(counter)} hits=${counter.hits} misses=${counter.misses} rebuilds=${counter.rebuilds}`,
  );
}

function logCacheRebuild(cacheName: 'catalog' | 'historyTail', durationMs: number, detail: string): void {
  const counter = SESSION_CACHE_STATS[cacheName];
  counter.rebuilds += 1;
  logger.info(
    `[SessionsCache] ${cacheName} rebuilt (${detail}) durationMs=${durationMs} hitRate=${getCacheHitRate(counter)} hits=${counter.hits} misses=${counter.misses} rebuilds=${counter.rebuilds}`,
  );
}

async function getPathMtimeMs(path: string): Promise<number | null> {
  const fsP = await import('node:fs/promises');
  try {
    const stat = await fsP.stat(path);
    return stat.mtimeMs;
  } catch {
    return null;
  }
}

function invalidateSessionCatalogCache(reason: string): void {
  if (SESSION_CATALOG_CACHE.size > 0) {
    logger.info(`[SessionsCache] catalog invalidated (${reason}) entries=${SESSION_CATALOG_CACHE.size}`);
    SESSION_CATALOG_CACHE.clear();
  }
}

function invalidateHistoryTailCache(predicate: (entry: HistoryTailCacheEntry) => boolean, reason: string): void {
  let removed = 0;
  for (const [key, entry] of SESSION_HISTORY_TAIL_CACHE.entries()) {
    if (!predicate(entry)) continue;
    SESSION_HISTORY_TAIL_CACHE.delete(key);
    removed += 1;
  }
  if (removed > 0) {
    logger.info(`[SessionsCache] historyTail invalidated (${reason}) entries=${removed}`);
  }
}

function skipJsonWhitespace(raw: string, index: number): number {
  let cursor = index;
  while (cursor < raw.length && /\s/.test(raw[cursor] ?? '')) {
    cursor += 1;
  }
  return cursor;
}

function readJsonStringEnd(raw: string, start: number): number | null {
  if ((raw[start] ?? '') !== '"') return null;
  let escaped = false;
  for (let index = start + 1; index < raw.length; index += 1) {
    const char = raw[index] ?? '';
    if (escaped) {
      escaped = false;
      continue;
    }
    if (char === '\\') {
      escaped = true;
      continue;
    }
    if (char === '"') {
      return index + 1;
    }
  }
  return null;
}

function findJsonValueEnd(raw: string, start: number): number | null {
  const first = raw[start] ?? '';
  if (!first) return null;

  if (first === '"') {
    return readJsonStringEnd(raw, start);
  }

  if (first === '{' || first === '[') {
    let braceDepth = 0;
    let bracketDepth = 0;
    let inString = false;
    let escaped = false;

    for (let index = start; index < raw.length; index += 1) {
      const char = raw[index] ?? '';
      if (inString) {
        if (escaped) {
          escaped = false;
          continue;
        }
        if (char === '\\') {
          escaped = true;
          continue;
        }
        if (char === '"') {
          inString = false;
        }
        continue;
      }

      if (char === '"') {
        inString = true;
        continue;
      }
      if (char === '{') {
        braceDepth += 1;
        continue;
      }
      if (char === '}') {
        braceDepth -= 1;
      } else if (char === '[') {
        bracketDepth += 1;
        continue;
      } else if (char === ']') {
        bracketDepth -= 1;
      }

      if (braceDepth === 0 && bracketDepth === 0) {
        return index + 1;
      }
    }
    return null;
  }

  let cursor = start;
  while (cursor < raw.length) {
    const char = raw[cursor] ?? '';
    if (char === ',' || char === '}' || char === ']') {
      break;
    }
    cursor += 1;
  }
  return cursor;
}

function indexSessionEntriesFromParsedJson(sessionsJson: Record<string, unknown>): Record<string, Record<string, unknown>> {
  const entries: Record<string, Record<string, unknown>> = {};

  if (Array.isArray(sessionsJson.sessions)) {
    for (const session of sessionsJson.sessions as Array<Record<string, unknown>>) {
      const sessionKey = typeof session.key === 'string'
        ? session.key
        : (typeof session.sessionKey === 'string' ? session.sessionKey : '');
      if (!isValidSessionKey(sessionKey)) continue;
      entries[sessionKey] = {
        ...session,
        key: sessionKey,
      };
    }
    return entries;
  }

  for (const [sessionKey, entry] of Object.entries(sessionsJson)) {
    if (!isValidSessionKey(sessionKey)) continue;
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    entries[sessionKey] = {
      ...(entry as Record<string, unknown>),
      key: sessionKey,
    };
  }

  return entries;
}

function extractSessionEntriesFromMalformedStore(raw: string): Record<string, Record<string, unknown>> {
  const entries: Record<string, Record<string, unknown>> = {};
  let cursor = skipJsonWhitespace(raw, 0);
  if ((raw[cursor] ?? '') !== '{') return entries;
  cursor += 1;

  while (cursor < raw.length) {
    cursor = skipJsonWhitespace(raw, cursor);
    if ((raw[cursor] ?? '') === ',') {
      cursor += 1;
      continue;
    }
    if ((raw[cursor] ?? '') === '}') {
      break;
    }

    const keyStart = cursor;
    const keyEnd = readJsonStringEnd(raw, keyStart);
    if (keyEnd == null) {
      break;
    }

    const sessionKey = (() => {
      try {
        return JSON.parse(raw.slice(keyStart, keyEnd)) as string;
      } catch {
        return null;
      }
    })();
    if (sessionKey == null) {
      cursor = keyEnd;
      continue;
    }

    cursor = skipJsonWhitespace(raw, keyEnd);
    if ((raw[cursor] ?? '') !== ':') {
      cursor = keyEnd;
      continue;
    }

    cursor = skipJsonWhitespace(raw, cursor + 1);
    const valueStart = cursor;
    const valueEnd = findJsonValueEnd(raw, valueStart);
    if (valueEnd == null || valueEnd <= valueStart) {
      break;
    }

    if (isValidSessionKey(sessionKey)) {
      try {
        const parsedEntry = JSON.parse(raw.slice(valueStart, valueEnd)) as Record<string, unknown>;
        if (parsedEntry && typeof parsedEntry === 'object' && !Array.isArray(parsedEntry)) {
          entries[sessionKey] = {
            ...parsedEntry,
            key: sessionKey,
          };
        }
      } catch {
        // Skip malformed entries and keep recovering subsequent sessions.
      }
    }

    cursor = valueEnd;
  }

  return entries;
}

function sanitizeSessionStoreEntryForObjectMap(
  sessionKey: string,
  entry: Record<string, unknown>,
): Record<string, unknown> {
  const normalizedEntry = { ...entry };
  if (normalizedEntry.key === sessionKey) {
    delete normalizedEntry.key;
  }
  return normalizedEntry;
}

function buildSessionStoreDocumentFromEntries(
  entries: Record<string, Record<string, unknown>>,
): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(entries).map(([sessionKey, entry]) => [
      sessionKey,
      sanitizeSessionStoreEntryForObjectMap(sessionKey, entry),
    ]),
  );
}

async function writeSessionStoreDocument(
  sessionsJsonPath: string,
  sessionsJson: Record<string, unknown>,
  options?: { backupCurrent?: boolean },
): Promise<void> {
  await atomicWriteJsonWithBackup(sessionsJsonPath, sessionsJson, {
    backupCurrent: options?.backupCurrent ?? true,
  });
  invalidateSessionCatalogCache(`session-store-write:${sessionsJsonPath}`);
}

function removeSessionFromStoreDocument(
  sessionsJson: Record<string, unknown>,
  sessionKey: string,
): boolean {
  if (Array.isArray(sessionsJson.sessions)) {
    const sessions = sessionsJson.sessions as Array<Record<string, unknown>>;
    const before = sessions.length;
    const nextSessions = sessions
      .filter((s) => s.key !== sessionKey && s.sessionKey !== sessionKey);
    sessionsJson.sessions = nextSessions;
    return nextSessions.length !== before;
  }

  if (Object.prototype.hasOwnProperty.call(sessionsJson, sessionKey)) {
    delete sessionsJson[sessionKey];
    return true;
  }

  return false;
}

async function resolveDeletedTranscriptPath(transcriptPath: string): Promise<string> {
  const fsP = await import('node:fs/promises');
  const defaultPath = transcriptPath.replace(/\.jsonl$/i, '.deleted.jsonl');
  try {
    await fsP.access(defaultPath);
  } catch {
    return defaultPath;
  }

  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  return `${transcriptPath}.deleted.${timestamp}`;
}

async function repairRecoveredSessionStore(
  sessionsJsonPath: string,
  index: SessionStoreIndex,
): Promise<void> {
  if (!index.recoveredFromMalformed || Object.keys(index.entries).length === 0) {
    return;
  }

  const fsP = await import('node:fs/promises');
  const backupPath = `${sessionsJsonPath}.malformed.bak`;

  try {
    await fsP.writeFile(backupPath, index.raw, 'utf8');
  } catch {
    // ignore backup failures and still try to rewrite a healthy sessions index
  }

  await writeSessionStoreDocument(sessionsJsonPath, index.document);
}

async function loadSessionStoreIndex(
  sessionsJsonPath: string,
  options?: {
    repairRecovered?: boolean;
  },
): Promise<SessionStoreIndex> {
  const fsP = await import('node:fs/promises');
  let raw: string;
  try {
    raw = await fsP.readFile(sessionsJsonPath, 'utf8');
  } catch {
    return {
      document: {},
      entries: {},
      raw: '',
      recoveredFromMalformed: false,
    };
  }

  try {
    const sessionsJson = JSON.parse(raw) as Record<string, unknown>;
    if (!sessionsJson || typeof sessionsJson !== 'object' || Array.isArray(sessionsJson)) {
      return {
        document: {},
        entries: {},
        raw,
        recoveredFromMalformed: false,
      };
    }
    return {
      document: sessionsJson,
      entries: indexSessionEntriesFromParsedJson(sessionsJson),
      raw,
      recoveredFromMalformed: false,
    };
  } catch {
    const recoveredEntries = extractSessionEntriesFromMalformedStore(raw);
    const recoveredIndex = {
      document: buildSessionStoreDocumentFromEntries(recoveredEntries),
      entries: recoveredEntries,
      raw,
      recoveredFromMalformed: true,
    } satisfies SessionStoreIndex;

    if (options?.repairRecovered) {
      await repairRecoveredSessionStore(sessionsJsonPath, recoveredIndex);
    }

    return recoveredIndex;
  }
}

async function loadMutableSessionStoreDocument(
  sessionsJsonPath: string,
): Promise<SessionStoreIndex> {
  const index = await loadSessionStoreIndex(sessionsJsonPath, { repairRecovered: true });
  if (index.recoveredFromMalformed) {
    return {
      ...index,
      document: buildSessionStoreDocumentFromEntries(index.entries),
    };
  }
  return index;
}

function parsePinnedMetadata(session: Record<string, unknown>): { pinned?: boolean; pinOrder?: number } {
  const pinned = session.pinned === true ? true : undefined;
  const pinOrder = typeof session.pinOrder === 'number' && Number.isFinite(session.pinOrder)
    ? Math.max(1, Math.trunc(session.pinOrder))
    : undefined;
  return { pinned, pinOrder };
}

function parseArchivedMetadata(session: Record<string, unknown>): {
  archived?: boolean;
  archivedAt?: number;
  createdAt?: number;
} {
  const archived = session.archived === true ? true : undefined;
  const archivedAt = normalizeSessionUpdatedAt(session.archivedAt);
  const createdAt = normalizeSessionUpdatedAt(session.createdAt);
  return {
    archived,
    ...(typeof archivedAt === 'number' ? { archivedAt } : {}),
    ...(typeof createdAt === 'number' ? { createdAt } : {}),
  };
}

function resolveSessionTranscriptPathFromEntry(
  sessionsDir: string,
  entry: Record<string, unknown> | null,
): string | null {
  if (!entry) return null;
  let transcriptFileName: string | undefined;
  let resolvedPath: string | undefined;

  const absolutePath = (entry.sessionFile ?? entry.file ?? entry.fileName ?? entry.path) as string | undefined;
  if (absolutePath) {
    if (absolutePath.startsWith('/') || /^[A-Za-z]:\\/.test(absolutePath)) {
      resolvedPath = absolutePath;
    } else {
      transcriptFileName = absolutePath;
    }
  }

  if (!transcriptFileName && !resolvedPath) {
    const sessionId = (entry.id ?? entry.sessionId) as string | undefined;
    if (sessionId) {
      transcriptFileName = sessionId.endsWith('.jsonl') ? sessionId : `${sessionId}.jsonl`;
    }
  }

  if (!resolvedPath) {
    if (!transcriptFileName) return null;
    resolvedPath = join(sessionsDir, transcriptFileName.endsWith('.jsonl') ? transcriptFileName : `${transcriptFileName}.jsonl`);
  }

  return resolvedPath;
}

function normalizeSessionUpdatedAt(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }
  return undefined;
}

function buildLocalSessionRow(sessionKey: string, entry: Record<string, unknown>): Record<string, unknown> {
  const label = typeof entry.label === 'string' && entry.label.trim() ? entry.label.trim() : undefined;
  const displayName = typeof entry.displayName === 'string' && entry.displayName.trim()
    ? entry.displayName.trim()
    : (typeof entry.subject === 'string' && entry.subject.trim() ? entry.subject.trim() : undefined);
  const updatedAt = normalizeSessionUpdatedAt(entry.updatedAt ?? entry.lastUpdatedAt ?? entry.createdAt);
  const sessionId = normalizeSessionTranscriptId(entry.sessionId ?? entry.id) ?? undefined;
  const modelProvider = typeof entry.modelProvider === 'string' && entry.modelProvider.trim()
    ? entry.modelProvider.trim()
    : (typeof entry.providerOverride === 'string' && entry.providerOverride.trim() ? entry.providerOverride.trim() : undefined);
  const model = typeof entry.model === 'string' && entry.model.trim()
    ? entry.model.trim()
    : (typeof entry.modelOverride === 'string' && entry.modelOverride.trim() ? entry.modelOverride.trim() : undefined);
  const thinkingLevel = typeof entry.thinkingLevel === 'string' && entry.thinkingLevel.trim()
    ? entry.thinkingLevel.trim()
    : undefined;

  return {
    key: sessionKey,
    ...(sessionId ? { sessionId } : {}),
    ...(label ? { label } : {}),
    ...(displayName ? { displayName } : {}),
    ...(typeof updatedAt === 'number' ? { updatedAt } : {}),
    ...(typeof normalizeSessionUpdatedAt(entry.createdAt) === 'number' ? { createdAt: normalizeSessionUpdatedAt(entry.createdAt) } : {}),
    ...(modelProvider ? { modelProvider } : {}),
    ...(model ? { model } : {}),
    ...(thinkingLevel ? { thinkingLevel } : {}),
    ...parsePinnedMetadata(entry),
    ...parseArchivedMetadata(entry),
  };
}

function getSessionUpdatedAtSortValue(session: Record<string, unknown>): number {
  const ms = normalizeSessionUpdatedAt(session.updatedAt) ?? 0;
  return Math.floor(ms / 60_000);
}

function compareSessionsByUpdatedAtDesc(left: Record<string, unknown>, right: Record<string, unknown>): number {
  const updatedAtDiff = getSessionUpdatedAtSortValue(right) - getSessionUpdatedAtSortValue(left);
  if (updatedAtDiff !== 0) return updatedAtDiff;
  return String(left.key ?? '').localeCompare(String(right.key ?? ''));
}

type LocalSessionCatalog = {
  sessions: Array<Record<string, unknown>>;
  previews: Record<string, { firstUserMessage: string | null }>;
};

function getCatalogCacheKey(includeArchived: boolean, includePreviews: boolean): string {
  return `${includeArchived ? 'archived' : 'visible'}:${includePreviews ? 'with-previews' : 'no-previews'}`;
}

function getStoredSessionPreview(entry: Record<string, unknown>): string | null {
  const preview = typeof entry.firstUserMessagePreview === 'string'
    ? cleanUserMessageText(entry.firstUserMessagePreview)
    : '';
  return preview || null;
}

async function isCatalogCacheEntryValid(entry: CatalogCacheEntry): Promise<boolean> {
  const currentRootMtime = await getPathMtimeMs(entry.rootDependency.path);
  if (currentRootMtime !== entry.rootDependency.mtimeMs) {
    return false;
  }

  for (const dependency of entry.dependencies) {
    const currentMtime = await getPathMtimeMs(dependency.path);
    if (currentMtime !== dependency.mtimeMs) {
      return false;
    }
  }

  return true;
}

async function collectLocalSessionsCatalog(options?: {
  includeArchived?: boolean;
  includePreviews?: boolean;
}): Promise<LocalSessionCatalog> {
  const includeArchived = options?.includeArchived === true;
  const includePreviews = options?.includePreviews === true;
  const cacheKey = getCatalogCacheKey(includeArchived, includePreviews);
  const cached = SESSION_CATALOG_CACHE.get(cacheKey);
  if (cached && await isCatalogCacheEntryValid(cached)) {
    logCacheHit('catalog', cacheKey);
    return {
      sessions: cached.result.sessions.map((session) => ({ ...session })),
      previews: Object.fromEntries(
        Object.entries(cached.result.previews).map(([key, value]) => [key, { ...value }]),
      ),
    };
  }

  logCacheMiss('catalog', cacheKey);
  const startedAt = Date.now();
  const fsP = await import('node:fs/promises');
  const agentsRoot = join(getOpenClawConfigDir(), 'agents');
  const sessions = new Map<string, Record<string, unknown>>();
  const transcriptIdToSessionKey = new Map<string, string>();
  const previews: Record<string, { firstUserMessage: string | null }> = {};
  const dependencies: CatalogDependency[] = [];
  const rootDependency: CatalogDependency = {
    path: agentsRoot,
    mtimeMs: await getPathMtimeMs(agentsRoot),
  };

  const agentDirs = await fsP.readdir(agentsRoot, { withFileTypes: true }) as Array<{
    name: string;
    isDirectory: () => boolean;
  }>;

  for (const agentDir of agentDirs) {
    if (!agentDir.isDirectory()) continue;
    const sessionsDir = join(agentsRoot, agentDir.name, 'sessions');
    const sessionsJsonPath = join(sessionsDir, 'sessions.json');
    const reconcileResult = await reconcileOrphanTranscriptsForSessionsDir(agentDir.name, sessionsDir);
    if (reconcileResult.added > 0) {
      invalidateSessionCatalogCache(`orphan-reconcile:${agentDir.name}:+${reconcileResult.added}`);
      logger.info(
        `[SessionsReconcile] agent=${agentDir.name} added=${reconcileResult.added} keys=${reconcileResult.sessionKeys.join(', ')}`,
      );
    }
    dependencies.push({
      path: sessionsJsonPath,
      mtimeMs: await getPathMtimeMs(sessionsJsonPath),
    });
    const index = await loadSessionStoreIndex(sessionsJsonPath, { repairRecovered: true });
    for (const [sessionKey, entry] of Object.entries(index.entries)) {
      const transcriptPath = resolveSessionTranscriptPathFromEntry(sessionsDir, entry);
      let transcriptCreatedAt: number | undefined;

      if (!transcriptPath) {
        continue;
      }

      if (transcriptPath) {
        try {
          const transcriptStat = await fsP.stat(transcriptPath);
          transcriptCreatedAt = transcriptStat.birthtimeMs || transcriptStat.ctimeMs || undefined;
          dependencies.push({
            path: transcriptPath,
            mtimeMs: transcriptStat.mtimeMs,
          });
        } catch {
          const deletedTranscriptPath = transcriptPath.endsWith('.jsonl')
            ? transcriptPath.replace(/\.jsonl$/i, '.deleted.jsonl')
            : `${transcriptPath}.deleted.jsonl`;
          try {
            const deletedStat = await fsP.stat(deletedTranscriptPath);
            dependencies.push({
              path: deletedTranscriptPath,
              mtimeMs: deletedStat.mtimeMs,
            });
            continue;
          } catch {
            dependencies.push({
              path: transcriptPath,
              mtimeMs: null,
            });
            continue;
          }
        }
      }

      // Keep catalog fast: return only previews already stored in sessions.json.
      // Missing labels are hydrated by /api/sessions/previews after the sidebar paints.
      const storedPreview = getStoredSessionPreview(entry);
      const derivedCreatedAt = normalizeSessionUpdatedAt(entry.createdAt) ?? transcriptCreatedAt;

      const row = buildLocalSessionRow(sessionKey, {
        ...entry,
        ...(typeof derivedCreatedAt === 'number' ? { createdAt: derivedCreatedAt } : {}),
      });
      if (!includeArchived && row.archived === true) {
        continue;
      }

      const transcriptId = normalizeSessionTranscriptId(entry.sessionId ?? entry.id);
      if (transcriptId) {
        const incumbentKey = transcriptIdToSessionKey.get(transcriptId);
        if (incumbentKey) {
          if (!shouldPreferWorkflowSessionKey(sessionKey, incumbentKey)) {
            continue;
          }
          sessions.delete(incumbentKey);
        }
        transcriptIdToSessionKey.set(transcriptId, sessionKey);
      }

      sessions.set(sessionKey, row);

      if (includePreviews && storedPreview !== null) {
        previews[sessionKey] = {
          firstUserMessage: storedPreview,
        };
      }
    }
  }

  const result: LocalSessionCatalog = {
    sessions: Array.from(sessions.values()).sort(compareSessionsByUpdatedAtDesc),
    previews,
  };

  SESSION_CATALOG_CACHE.set(cacheKey, {
    includeArchived,
    includePreviews,
    rootDependency,
    dependencies,
    result,
  });
  logCacheRebuild('catalog', Date.now() - startedAt, cacheKey);
  return {
    sessions: result.sessions.map((session) => ({ ...session })),
    previews: Object.fromEntries(
      Object.entries(result.previews).map(([key, value]) => [key, { ...value }]),
    ),
  };
}

async function resolveSessionCreatedAt(
  sessionsDir: string,
  entry: Record<string, unknown>,
): Promise<number | undefined> {
  const explicitCreatedAt = normalizeSessionUpdatedAt(entry.createdAt);
  if (typeof explicitCreatedAt === 'number') {
    return explicitCreatedAt;
  }

  const transcriptPath = resolveSessionTranscriptPathFromEntry(sessionsDir, entry);
  if (!transcriptPath) {
    return normalizeSessionUpdatedAt(entry.updatedAt ?? entry.lastUpdatedAt);
  }

  try {
    const fsP = await import('node:fs/promises');
    const stat = await fsP.stat(transcriptPath);
    return stat.birthtimeMs || stat.ctimeMs || normalizeSessionUpdatedAt(entry.updatedAt ?? entry.lastUpdatedAt);
  } catch {
    return normalizeSessionUpdatedAt(entry.updatedAt ?? entry.lastUpdatedAt);
  }
}

function cleanUserMessageText(text: string): string {
  const cleaned = sanitizeInboundUserText(text);

  return isPreCompactionMemoryFlushPrompt(cleaned) ? '' : cleaned;
}

function extractTextFromMessageContent(content: unknown): string {
  if (typeof content === 'string') {
    return content.trim();
  }

  if (!Array.isArray(content)) {
    return '';
  }

  return content
    .map((block) => {
      if (!block || typeof block !== 'object') return '';
      const record = block as Record<string, unknown>;
      if (typeof record.text === 'string') return record.text;
      if (typeof record.content === 'string') return record.content;
      if (typeof record.input_text === 'string') return record.input_text;
      return '';
    })
    .filter((value) => value.trim().length > 0)
    .join('\n')
    .trim();
}

async function readFirstUserMessagePreview(filePath: string): Promise<string | null> {
  const { createReadStream } = await import('node:fs');
  const { createInterface } = await import('node:readline');

  const stream = createReadStream(filePath, { encoding: 'utf8' });
  const reader = createInterface({
    input: stream,
    crlfDelay: Infinity,
  });

  try {
    for await (const line of reader) {
      if (!line.trim()) continue;

      try {
        const parsed = JSON.parse(line) as Record<string, unknown>;
        const message = parsed?.message && typeof parsed.message === 'object'
          ? parsed.message as Record<string, unknown>
          : parsed;

        if (message?.role !== 'user') continue;
        const text = cleanUserMessageText(extractTextFromMessageContent(message.content));
        if (text) {
          return text;
        }
      } catch {
        // Ignore malformed transcript lines and keep scanning.
      }
    }
  } finally {
    reader.close();
    stream.destroy();
  }

  return null;
}

function normalizeTranscriptTimestamp(value: unknown, fallback: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  if (typeof fallback === 'number' && Number.isFinite(fallback)) {
    return fallback;
  }
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }
  if (typeof fallback === 'string') {
    const parsed = Date.parse(fallback);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }
  return undefined;
}

function isDirectTranscriptMessage(parsed: Record<string, unknown>): boolean {
  if (typeof parsed.role !== 'string') {
    return false;
  }

  return 'content' in parsed
    || 'tool_calls' in parsed
    || 'toolCalls' in parsed
    || 'details' in parsed;
}

function normalizeTranscriptMessage(parsed: Record<string, unknown>): Record<string, unknown> | null {
  const nestedMessage = parsed.message;
  const message = nestedMessage && typeof nestedMessage === 'object' && !Array.isArray(nestedMessage)
    ? nestedMessage as Record<string, unknown>
    : (isDirectTranscriptMessage(parsed) ? parsed : null);
  if (!message) {
    return null;
  }

  const record = { ...message };
  if (typeof record.id !== 'string' && typeof parsed.id === 'string') {
    record.id = parsed.id;
  }

  const timestamp = normalizeTranscriptTimestamp(record.timestamp, parsed.timestamp);
  if (typeof timestamp === 'number') {
    record.timestamp = timestamp;
  }

  return sanitizeAssistantMessageVisibleText(record);
}

function createCompactionMessage(parsed: Record<string, unknown>): Record<string, unknown> {
  const timestamp = normalizeTranscriptTimestamp(undefined, parsed.timestamp) ?? Date.now();
  return {
    role: 'system',
    content: [
      {
        type: 'text',
        text: 'Compaction',
      },
    ],
    timestamp,
    ...(typeof parsed.id === 'string' ? { id: parsed.id } : {}),
  };
}

function normalizeSessionSearchLimit(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return SESSION_SEARCH_DEFAULT_LIMIT;
  }
  return Math.max(1, Math.min(SESSION_SEARCH_MAX_LIMIT, Math.trunc(value)));
}

function extractTranscriptMessageText(message: Record<string, unknown>): string {
  if (message.role !== 'user' && message.role !== 'assistant') {
    return '';
  }

  const content = message.content;
  const isUser = message.role === 'user';
  const parts: string[] = [];

  if (typeof content === 'string') {
    parts.push(content);
  } else if (Array.isArray(content)) {
    for (const block of content as Array<Record<string, unknown>>) {
      if (!block || typeof block !== 'object') continue;
      if (block.type === 'text' && typeof block.text === 'string') {
        parts.push(block.text);
      }
    }
  }

  if (typeof message.text === 'string') parts.push(message.text);

  const text = parts
    .map((part) => part.trim())
    .filter(Boolean)
    .join('\n');
  if (isUser) {
    return cleanUserMessageText(text);
  }

  const assistantText = sanitizeAssistantVisibleText(text);
  return isAssistantControlVisibleText(assistantText) ? '' : assistantText;
}

type SearchMatchRange = {
  start: number;
  end: number;
};

function findCaseInsensitiveRange(text: string, query: string): SearchMatchRange | null {
  const normalizedQuery = query.toLocaleLowerCase();
  if (!normalizedQuery) return null;

  let normalizedText = '';
  const normalizedStartToOriginalStart: number[] = [];
  const normalizedStartToOriginalEnd: number[] = [];

  for (let originalIndex = 0; originalIndex < text.length;) {
    const codePoint = text.codePointAt(originalIndex);
    if (typeof codePoint !== 'number') break;

    const originalChar = String.fromCodePoint(codePoint);
    const originalEnd = originalIndex + originalChar.length;
    const normalizedChar = originalChar.toLocaleLowerCase();

    for (let offset = 0; offset < normalizedChar.length; offset += 1) {
      normalizedStartToOriginalStart.push(originalIndex);
      normalizedStartToOriginalEnd.push(originalEnd);
    }

    normalizedText += normalizedChar;
    originalIndex = originalEnd;
  }

  const index = normalizedText.indexOf(normalizedQuery);
  if (index < 0) return null;

  const normalizedEndIndex = index + normalizedQuery.length - 1;
  return {
    start: normalizedStartToOriginalStart[index] ?? 0,
    end: normalizedStartToOriginalEnd[normalizedEndIndex] ?? text.length,
  };
}

function makeSearchSnippet(text: string, query: string, matchRange = findCaseInsensitiveRange(text, query)): string {
  const normalizedSingleLine = text.replace(/\s+/g, ' ').trim();
  if (!matchRange) {
    return truncateUnicode(normalizedSingleLine, 180);
  }

  const start = Math.max(0, matchRange.start - 70);
  const end = Math.min(text.length, matchRange.end + 110);
  const snippet = text.slice(start, end).replace(/\s+/g, ' ').trim();
  return `${start > 0 ? '…' : ''}${truncateUnicode(snippet, 180)}${end < text.length ? '…' : ''}`;
}

async function resolveReadableTranscriptPath(transcriptPath: string | null): Promise<string | null> {
  if (!transcriptPath) return null;
  const fsP = await import('node:fs/promises');
  try {
    await fsP.access(transcriptPath);
    return transcriptPath;
  } catch {
    const deletedTranscriptPath = transcriptPath.endsWith('.jsonl')
      ? transcriptPath.replace(/\.jsonl$/i, '.deleted.jsonl')
      : `${transcriptPath}.deleted.jsonl`;
    try {
      await fsP.access(deletedTranscriptPath);
      return deletedTranscriptPath;
    } catch {
      return null;
    }
  }
}

async function searchSessionTranscript(input: {
  sessionKey: string;
  sessionLabel: string;
  archived: boolean;
  transcriptPath: string;
  query: string;
}): Promise<Array<Record<string, unknown>>> {
  const fsP = await import('node:fs/promises');
  const raw = await fsP.readFile(input.transcriptPath, 'utf8');
  const normalizedQuery = input.query.toLocaleLowerCase();
  const matches: Array<Record<string, unknown>> = [];

  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>;
      const message = normalizeTranscriptMessage(parsed);
      if (!message) continue;

      const searchText = extractTranscriptMessageText(message);
      const matchRange = findCaseInsensitiveRange(searchText, normalizedQuery);
      if (!matchRange) continue;

      matches.push({
        sessionKey: input.sessionKey,
        sessionLabel: input.sessionLabel,
        archived: input.archived,
        ...(typeof message.id === 'string' ? { messageId: message.id } : {}),
        ...(typeof message.role === 'string' ? { role: message.role } : {}),
        ...(typeof message.timestamp === 'number' ? { timestamp: message.timestamp } : {}),
        snippet: makeSearchSnippet(searchText, input.query, matchRange),
      });

      if (matches.length >= SESSION_SEARCH_MAX_MATCHES_PER_SESSION) {
        break;
      }
    } catch {
      // Ignore malformed transcript lines while searching.
    }
  }

  return matches;
}

function trimCarriageReturn(buffer: Buffer): Buffer {
  return buffer.length > 0 && buffer[buffer.length - 1] === 0x0D
    ? buffer.subarray(0, buffer.length - 1)
    : buffer;
}

async function readSessionHistoryTailUncached(
  filePath: string,
  limit: number,
  initialThinkingLevel: string | null,
  cursor?: string | null,
  turnLimit?: number | null,
): Promise<{ messages: Array<Record<string, unknown>>; thinkingLevel: string | null; cursor: string | null; hasMore: boolean }> {
  const fsP = await import('node:fs/promises');
  const handle = await fsP.open(filePath, 'r');

  try {
    const stat = await handle.stat();
    if (stat.size <= 0) {
      return { messages: [], thinkingLevel: initialThinkingLevel, cursor: null, hasMore: false };
    }

    const cursorTarget = cursor ? parseHistoryCursor(cursor) : null;

    let remainingPosition = stat.size;
    let carry = Buffer.alloc(0);
    const messages: Array<Record<string, unknown>> = [];
    let thinkingLevel = initialThinkingLevel;
    let reachedCursor = false;
    let hasMoreInFile = false;
    let userTurnCount = 0;
    let reachedTurnLimit = false;

    while (remainingPosition > 0 && !reachedTurnLimit && (messages.length < limit || !thinkingLevel)) {
      const readStart = Math.max(0, remainingPosition - TRANSCRIPT_TAIL_CHUNK_BYTES);
      const readLength = remainingPosition - readStart;
      const chunk = Buffer.alloc(readLength);
      const { bytesRead } = await handle.read(chunk, 0, readLength, readStart);
      if (bytesRead <= 0) {
        break;
      }

      const combined = Buffer.concat([chunk.subarray(0, bytesRead), carry]);
      const completeLines: Buffer[] = [];
      let lineEnd = combined.length;

      for (let index = combined.length - 1; index >= 0; index -= 1) {
        if (combined[index] !== 0x0A) continue;
        completeLines.push(trimCarriageReturn(combined.subarray(index + 1, lineEnd)));
        lineEnd = index;
      }

      if (readStart === 0) {
        completeLines.push(trimCarriageReturn(combined.subarray(0, lineEnd)));
        carry = Buffer.alloc(0);
      } else {
        carry = combined.subarray(0, lineEnd);
      }

      for (let lineIndex = 0; lineIndex < completeLines.length; lineIndex += 1) {
        const lineBuffer = completeLines[lineIndex];
        if (!lineBuffer) continue;
        const line = lineBuffer.toString('utf8').trim();
        if (!line) continue;

        try {
          const parsed = JSON.parse(line) as Record<string, unknown>;
          if (!thinkingLevel && parsed.type === 'thinking_level_change' && typeof parsed.thinkingLevel === 'string') {
            thinkingLevel = parsed.thinkingLevel;
          }

          const normalizedMessage = normalizeTranscriptMessage(parsed);
          if (normalizedMessage) {
            if (cursorTarget && !reachedCursor) {
              const msgTs = typeof normalizedMessage.timestamp === 'number' ? normalizedMessage.timestamp : 0;
              const msgId = typeof normalizedMessage.id === 'string' ? normalizedMessage.id : '';
              if (msgTs === cursorTarget.timestamp && msgId === cursorTarget.id) {
                reachedCursor = true;
              }
              continue;
            }

            if (messages.length >= limit) {
              hasMoreInFile = true;
              continue;
            }

            messages.push(normalizedMessage);
            if (turnLimit != null && normalizedMessage.role === 'user') {
              userTurnCount += 1;
              if (userTurnCount >= turnLimit) {
                reachedTurnLimit = true;
                hasMoreInFile = readStart > 0 || lineIndex < completeLines.length - 1;
                break;
              }
            }
            continue;
          }

          if (parsed.type === 'compaction') {
            if (cursorTarget && !reachedCursor) {
              continue;
            }
            if (messages.length >= limit) {
              hasMoreInFile = true;
              continue;
            }
            messages.push(createCompactionMessage(parsed));
          }
        } catch {
          // Ignore malformed transcript lines while scanning from tail.
        }
      }

      remainingPosition = readStart;
    }

    const sortedMessages = messages.reverse();

    // If a cursor was provided but never found (e.g. the message was
    // compacted away), fall back to returning the default tail page so
    // the caller gets useful data instead of an empty result.
    if (cursorTarget && !reachedCursor && sortedMessages.length === 0) {
      return readSessionHistoryTailUncached(filePath, limit, initialThinkingLevel, null, turnLimit);
    }

    const nextCursor = sortedMessages.length > 0
      ? buildHistoryCursor(sortedMessages[0])
      : null;

    return {
      messages: sortedMessages,
      thinkingLevel,
      cursor: nextCursor,
      hasMore: hasMoreInFile || remainingPosition > 0,
    };
  } finally {
    await handle.close();
  }
}

async function readSessionHistoryTailCached(
  sessionKey: string,
  filePath: string,
  limit: number,
  initialThinkingLevel: string | null,
  cursor?: string | null,
  turnLimit?: number | null,
): Promise<{ messages: Array<Record<string, unknown>>; thinkingLevel: string | null; cursor: string | null; hasMore: boolean }> {
  const cacheKey = `${sessionKey}::${limit}::${turnLimit ?? 'messages'}::${initialThinkingLevel ?? 'null'}::${cursor ?? 'nocursor'}`;
  const transcriptMtimeMs = await getPathMtimeMs(filePath);
  const cached = SESSION_HISTORY_TAIL_CACHE.get(cacheKey);

  if (
    cached
    && cached.transcriptPath === filePath
    && cached.limit === limit
    && cached.turnLimit === (turnLimit ?? null)
    && cached.initialThinkingLevel === initialThinkingLevel
    && cached.transcriptMtimeMs === transcriptMtimeMs
    && cached.expiresAt > Date.now()
  ) {
    logCacheHit('historyTail', cacheKey);
    return {
      messages: cached.result.messages.map((message) => ({ ...message })),
      thinkingLevel: cached.result.thinkingLevel,
      cursor: cached.result.cursor,
      hasMore: cached.result.hasMore,
    };
  }

  logCacheMiss('historyTail', cacheKey);
  const startedAt = Date.now();
  const result = await readSessionHistoryTailUncached(filePath, limit, initialThinkingLevel, cursor, turnLimit);
  SESSION_HISTORY_TAIL_CACHE.set(cacheKey, {
    transcriptPath: filePath,
    transcriptMtimeMs,
    limit,
    turnLimit: turnLimit ?? null,
    initialThinkingLevel,
    expiresAt: Date.now() + SESSION_HISTORY_TAIL_CACHE_TTL_MS,
    result,
  });
  logCacheRebuild('historyTail', Date.now() - startedAt, cacheKey);
  return {
    messages: result.messages.map((message) => ({ ...message })),
    thinkingLevel: result.thinkingLevel,
    cursor: result.cursor,
    hasMore: result.hasMore,
  };
}

function resolveSessionMetadataEntry(
  sessionsJson: Record<string, unknown>,
  sessionKey: string,
): Record<string, unknown> | null {
  if (Array.isArray(sessionsJson.sessions)) {
    const matched = (sessionsJson.sessions as Array<Record<string, unknown>>)
      .find((session) => session.key === sessionKey || session.sessionKey === sessionKey);
    return matched ?? null;
  }

  const entry = sessionsJson[sessionKey];
  return entry && typeof entry === 'object' && !Array.isArray(entry)
    ? entry as Record<string, unknown>
    : null;
}

function updateSessionEntry(
  sessionsJson: Record<string, unknown>,
  sessionKey: string,
  updater: (session: Record<string, unknown>) => Record<string, unknown>,
): boolean {
  let found = false;

  if (Array.isArray(sessionsJson.sessions)) {
    sessionsJson.sessions = (sessionsJson.sessions as Array<Record<string, unknown>>).map((session) => {
      if (session.key !== sessionKey && session.sessionKey !== sessionKey) {
        return session;
      }
      found = true;
      return updater({
        ...session,
        key: typeof session.key === 'string' ? session.key : sessionKey,
      });
    });
    return found;
  }

  if (sessionsJson[sessionKey] != null) {
    found = true;
    const existing = sessionsJson[sessionKey];
    sessionsJson[sessionKey] = updater(
      typeof existing === 'object' && existing !== null
        ? existing as Record<string, unknown>
        : { file: existing },
    );
  }

  return found;
}

function upsertSessionEntry(
  sessionsJson: Record<string, unknown>,
  sessionKey: string,
  updater: (session: Record<string, unknown>) => Record<string, unknown>,
): void {
  const found = updateSessionEntry(sessionsJson, sessionKey, updater);
  if (found) return;

  if (Array.isArray(sessionsJson.sessions)) {
    const nextEntry = updater({ key: sessionKey });
    (sessionsJson.sessions as Array<Record<string, unknown>>).push({
      ...nextEntry,
      key: sessionKey,
    });
    return;
  }

  const existing = sessionsJson[sessionKey];
  const baseEntry = typeof existing === 'object' && existing !== null
    ? existing as Record<string, unknown>
    : {};
  sessionsJson[sessionKey] = sanitizeSessionStoreEntryForObjectMap(
    sessionKey,
    updater({
      ...baseEntry,
      key: sessionKey,
    }),
  );
}

function ensureSessionStoreIdentity(
  session: Record<string, unknown>,
): Record<string, unknown> {
  const now = Date.now();
  const updatedAt = normalizeSessionUpdatedAt(session.updatedAt);
  return {
    ...session,
    sessionId: typeof session.sessionId === 'string' && session.sessionId.trim()
      ? session.sessionId
      : randomUUID(),
    updatedAt: Math.max(updatedAt ?? 0, now),
  };
}

function parseSessionModelRef(modelRef: unknown): { modelProvider: string; model: string } | null {
  const normalizedModelRef = typeof modelRef === 'string' ? modelRef.trim() : '';
  if (!normalizedModelRef) {
    return null;
  }

  const separatorIndex = normalizedModelRef.indexOf('/');
  if (separatorIndex <= 0 || separatorIndex >= normalizedModelRef.length - 1) {
    return null;
  }

  return {
    modelProvider: normalizedModelRef.slice(0, separatorIndex),
    model: normalizedModelRef.slice(separatorIndex + 1),
  };
}

export async function handleSessionRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
  _ctx: HostApiContext,
): Promise<boolean> {
  if (url.pathname === '/api/sessions/auto-label' && req.method === 'POST') {
    try {
      const body = await parseJsonBody<{ sessionKey: string; label: string }>(req);
      const sessionKey = typeof body.sessionKey === 'string' ? body.sessionKey : '';
      const resolved = getSessionPaths(sessionKey);
      if (!resolved) {
        sendJson(res, 400, { success: false, error: `Invalid sessionKey: ${sessionKey}` });
        return true;
      }

      const rawLabel = typeof body.label === 'string' ? body.label : '';
      const normalizedLabel = truncateUnicode(rawLabel.trim(), SESSION_NAME_MAX_CHARS);
      if (!normalizedLabel) {
        sendJson(res, 400, { success: false, error: 'Session label cannot be empty' });
        return true;
      }

      const sessionsIndex = await loadMutableSessionStoreDocument(resolved.sessionsJsonPath);
      const sessionsJson = sessionsIndex.document;
      const existingEntry = resolveSessionMetadataEntry(sessionsJson, sessionKey);
      if (!existingEntry) {
        sendJson(res, 404, { success: false, error: `Session not found: ${sessionKey}` });
        return true;
      }

      const existingLabel = typeof existingEntry.label === 'string' ? existingEntry.label.trim() : '';
      if (existingLabel) {
        sendJson(res, 200, {
          success: true,
          label: existingLabel,
          persisted: false,
        });
        return true;
      }

      const found = updateSessionEntry(
        sessionsJson,
        sessionKey,
        (session) => ({
          ...session,
          label: normalizedLabel,
        }),
      );

      if (!found) {
        sendJson(res, 404, { success: false, error: `Session not found: ${sessionKey}` });
        return true;
      }

      await writeSessionStoreDocument(resolved.sessionsJsonPath, sessionsJson);
      sendJson(res, 200, {
        success: true,
        label: normalizedLabel,
        persisted: true,
      });
    } catch (error) {
      sendJson(res, 500, { success: false, error: String(error) });
    }
    return true;
  }

  if (url.pathname === '/api/sessions/rename' && req.method === 'POST') {
    try {
      const body = await parseJsonBody<{ sessionKey: string; label: string }>(req);
      const sessionKey = typeof body.sessionKey === 'string' ? body.sessionKey : '';
      const resolved = getSessionPaths(sessionKey);
      if (!resolved) {
        sendJson(res, 400, { success: false, error: `Invalid sessionKey: ${sessionKey}` });
        return true;
      }

      const rawLabel = typeof body.label === 'string' ? body.label : '';
      const trimmed = rawLabel.trim();
      if (!trimmed) {
        sendJson(res, 400, { success: false, error: 'Session label cannot be empty' });
        return true;
      }
      if (countUnicodeChars(trimmed) > SESSION_NAME_MAX_CHARS) {
        sendJson(res, 400, { success: false, error: `Session label cannot exceed ${SESSION_NAME_MAX_CHARS} characters` });
        return true;
      }

      const sessionsIndex = await loadMutableSessionStoreDocument(resolved.sessionsJsonPath);
      const sessionsJson = sessionsIndex.document;
      upsertSessionEntry(
        sessionsJson,
        sessionKey,
        (session) => ({
          ...session,
          label: truncateUnicode(trimmed, SESSION_NAME_MAX_CHARS),
        }),
      );

      await writeSessionStoreDocument(resolved.sessionsJsonPath, sessionsJson);
      sendJson(res, 200, { success: true, label: truncateUnicode(trimmed, SESSION_NAME_MAX_CHARS) });
    } catch (error) {
      sendJson(res, 500, { success: false, error: String(error) });
    }
    return true;
  }

  if (url.pathname === '/api/sessions/pin' && req.method === 'POST') {
    try {
      const body = await parseJsonBody<{ sessionKey: string; pinned: boolean; pinOrder?: number }>(req);
      const sessionKey = typeof body.sessionKey === 'string' ? body.sessionKey : '';
      const resolved = getSessionPaths(sessionKey);
      if (!resolved) {
        sendJson(res, 400, { success: false, error: `Invalid sessionKey: ${sessionKey}` });
        return true;
      }

      const pinned = body.pinned === true;
      const pinOrder = typeof body.pinOrder === 'number' && Number.isFinite(body.pinOrder)
        ? Math.max(1, Math.trunc(body.pinOrder))
        : undefined;

      const sessionsIndex = await loadMutableSessionStoreDocument(resolved.sessionsJsonPath);
      const sessionsJson = sessionsIndex.document;

      upsertSessionEntry(
        sessionsJson,
        sessionKey,
        (session) => {
          const nextSession = { ...session };
          if (pinned) {
            nextSession.pinned = true;
            nextSession.pinOrder = pinOrder ?? 1;
          } else {
            delete nextSession.pinned;
            delete nextSession.pinOrder;
          }
          return nextSession;
        },
      );

      await writeSessionStoreDocument(resolved.sessionsJsonPath, sessionsJson);
      sendJson(res, 200, { success: true, pinned, pinOrder: pinned ? pinOrder ?? 1 : undefined });
    } catch (error) {
      sendJson(res, 500, { success: false, error: String(error) });
    }
    return true;
  }

  if (url.pathname === '/api/sessions/archive' && req.method === 'POST') {
    try {
      const body = await parseJsonBody<{ sessionKey: string; archived: boolean; label?: string }>(req);
      const sessionKey = typeof body.sessionKey === 'string' ? body.sessionKey : '';
      const resolved = getSessionPaths(sessionKey);
      if (!resolved) {
        sendJson(res, 400, { success: false, error: `Invalid sessionKey: ${sessionKey}` });
        return true;
      }

      const archived = body.archived === true;
      const archivedAt = archived ? Date.now() : undefined;
      const fallbackLabel = typeof body.label === 'string'
        ? truncateUnicode(body.label.trim(), SESSION_NAME_MAX_CHARS)
        : '';
      const sessionsIndex = await loadMutableSessionStoreDocument(resolved.sessionsJsonPath);
      const sessionsJson = sessionsIndex.document;

      const applyArchiveMetadata = (session: Record<string, unknown>) => {
        const nextSession = { ...session };
        if (archived) {
          nextSession.archived = true;
          nextSession.archivedAt = archivedAt;
          if (fallbackLabel && typeof nextSession.label !== 'string') {
            nextSession.label = fallbackLabel;
          }
          if (normalizeSessionUpdatedAt(nextSession.createdAt) == null) {
            nextSession.createdAt = normalizeSessionUpdatedAt(nextSession.updatedAt) ?? archivedAt;
          }
        } else {
          delete nextSession.archived;
          delete nextSession.archivedAt;
        }
        return nextSession;
      };

      let found = true;
      if (archived) {
        upsertSessionEntry(
          sessionsJson,
          sessionKey,
          applyArchiveMetadata,
        );
      } else {
        found = updateSessionEntry(
          sessionsJson,
          sessionKey,
          applyArchiveMetadata,
        );
      }

      if (!found) {
        sendJson(res, 404, { success: false, error: `Session not found: ${sessionKey}` });
        return true;
      }

      await writeSessionStoreDocument(resolved.sessionsJsonPath, sessionsJson);
      sendJson(res, 200, { success: true, archived, archivedAt });
    } catch (error) {
      sendJson(res, 500, { success: false, error: String(error) });
    }
    return true;
  }

  if (url.pathname === '/api/sessions/model' && req.method === 'POST') {
    try {
      const body = await parseJsonBody<{ sessionKey: string; modelRef?: string | null }>(req);
      const sessionKey = typeof body.sessionKey === 'string' ? body.sessionKey : '';
      const resolved = getSessionPaths(sessionKey);
      if (!resolved) {
        sendJson(res, 400, { success: false, error: `Invalid sessionKey: ${sessionKey}` });
        return true;
      }

      const normalizedModelRef = typeof body.modelRef === 'string' ? body.modelRef.trim() : '';
      const parsedModel = normalizedModelRef ? parseSessionModelRef(normalizedModelRef) : null;
      if (normalizedModelRef && !parsedModel) {
        sendJson(res, 400, { success: false, error: 'modelRef must be in "provider/model" format' });
        return true;
      }

      const sessionsIndex = await loadMutableSessionStoreDocument(resolved.sessionsJsonPath);
      const sessionsJson = sessionsIndex.document;
      upsertSessionEntry(
        sessionsJson,
        sessionKey,
        (session) => {
          const nextSession = ensureSessionStoreIdentity(session);
          if (parsedModel) {
            nextSession.modelProvider = parsedModel.modelProvider;
            nextSession.model = parsedModel.model;
            nextSession.providerOverride = parsedModel.modelProvider;
            nextSession.modelOverride = parsedModel.model;
          } else {
            delete nextSession.modelProvider;
            delete nextSession.model;
            delete nextSession.providerOverride;
            delete nextSession.modelOverride;
          }
          return nextSession;
        },
      );

      await writeSessionStoreDocument(resolved.sessionsJsonPath, sessionsJson);
      sendJson(res, 200, { success: true, modelRef: normalizedModelRef || null });
    } catch (error) {
      sendJson(res, 500, { success: false, error: String(error) });
    }
    return true;
  }

  if (url.pathname === '/api/sessions/reconcile' && req.method === 'POST') {
    try {
      const { reconcileAllAgentOrphanTranscripts } = await import('../../utils/session-store-reconcile');
      const results = await reconcileAllAgentOrphanTranscripts();
      const added = results.reduce((sum, result) => sum + result.added, 0);
      if (added > 0) {
        invalidateSessionCatalogCache(`orphan-reconcile-api:+${added}`);
      }
      sendJson(res, 200, {
        success: true,
        added,
        agents: results,
      });
    } catch (error) {
      sendJson(res, 500, { success: false, error: String(error) });
    }
    return true;
  }

  if (url.pathname === '/api/sessions/list' && req.method === 'GET') {
    try {
      const requestedLimit = url.searchParams.get('limit');
      const parsedLimit = requestedLimit != null ? Number(requestedLimit) : null;
      const limit = parsedLimit != null && Number.isFinite(parsedLimit)
        ? Math.min(Math.max(Math.trunc(parsedLimit), 1), CHAT_HISTORY_MAX_LIMIT)
        : null;
      const cursor = url.searchParams.get('cursor');
      const includeArchived = url.searchParams.get('includeArchived') === 'true';
      const catalog = await collectLocalSessionsCatalog({ includeArchived });
      const cursorIndex = cursor
        ? catalog.sessions.findIndex((session) => String(session.key || '') === cursor)
        : -1;
      if (cursor && cursorIndex < 0) {
        sendJson(res, 200, { success: true, sessions: [], cursor: null, hasMore: false });
        return true;
      }
      const start = cursor ? cursorIndex + 1 : 0;
      const safeStart = Math.max(0, start);
      const pageSessions = limit == null
        ? catalog.sessions
        : catalog.sessions.slice(safeStart, safeStart + limit);
      const nextCursor = limit != null && safeStart + limit < catalog.sessions.length
        ? String(pageSessions[pageSessions.length - 1]?.key || '')
        : null;
      sendJson(res, 200, {
        success: true,
        sessions: pageSessions,
        ...(limit != null ? { cursor: nextCursor, hasMore: nextCursor != null } : {}),
      });
    } catch (error) {
      sendJson(res, 500, { success: false, error: String(error) });
    }
    return true;
  }

  if (url.pathname === '/api/sessions/catalog' && req.method === 'GET') {
    try {
      const catalog = await collectLocalSessionsCatalog({
        includePreviews: true,
      });
      sendJson(res, 200, {
        success: true,
        sessions: catalog.sessions,
        previews: catalog.previews,
      });
    } catch (error) {
      sendJson(res, 500, { success: false, error: String(error) });
    }
    return true;
  }

  if (url.pathname === '/api/sessions/archived' && req.method === 'GET') {
    try {
      const fsP = await import('node:fs/promises');
      const agentsRoot = join(getOpenClawConfigDir(), 'agents');
      const sessions: Array<Record<string, unknown>> = [];

      try {
        const agentDirs = await fsP.readdir(agentsRoot, { withFileTypes: true }) as Array<{
          name: string;
          isDirectory: () => boolean;
        }>;
        for (const agentDir of agentDirs) {
          if (!agentDir.isDirectory()) continue;
          const sessionsDir = join(agentsRoot, agentDir.name, 'sessions');
          const sessionsJsonPath = join(sessionsDir, 'sessions.json');
          const index = await loadSessionStoreIndex(sessionsJsonPath, { repairRecovered: true });

          for (const [sessionKey, entry] of Object.entries(index.entries)) {
            if (entry.archived !== true) continue;

            const row = buildLocalSessionRow(sessionKey, entry);
            const createdAt = await resolveSessionCreatedAt(sessionsDir, entry);
            sessions.push({
              ...row,
              ...(typeof createdAt === 'number' ? { createdAt } : {}),
            });
          }
        }
      } catch {
        sendJson(res, 200, { success: true, sessions: [] });
        return true;
      }

      sendJson(res, 200, {
        success: true,
        sessions: sessions.sort((left, right) => {
          const leftArchivedAt = normalizeSessionUpdatedAt(left.archivedAt) ?? 0;
          const rightArchivedAt = normalizeSessionUpdatedAt(right.archivedAt) ?? 0;
          if (rightArchivedAt !== leftArchivedAt) {
            return rightArchivedAt - leftArchivedAt;
          }
          const leftCreatedAt = normalizeSessionUpdatedAt(left.createdAt) ?? 0;
          const rightCreatedAt = normalizeSessionUpdatedAt(right.createdAt) ?? 0;
          return rightCreatedAt - leftCreatedAt;
        }),
      });
    } catch (error) {
      sendJson(res, 500, { success: false, error: String(error) });
    }
    return true;
  }

  if (url.pathname === '/api/sessions/search' && req.method === 'POST') {
    try {
      const body = await parseJsonBody<{ query?: string; limit?: number; includeArchived?: boolean }>(req);
      const query = typeof body.query === 'string' ? body.query.trim() : '';
      const limit = normalizeSessionSearchLimit(body.limit);
      const includeArchived = body.includeArchived !== false;

      if (!query) {
        sendJson(res, 200, { success: true, results: [] });
        return true;
      }

      const fsP = await import('node:fs/promises');
      const agentsRoot = join(getOpenClawConfigDir(), 'agents');
      const results: Array<Record<string, unknown>> = [];

      try {
        const agentDirs = await fsP.readdir(agentsRoot, { withFileTypes: true }) as Array<{
          name: string;
          isDirectory: () => boolean;
        }>;

        for (const agentDir of agentDirs) {
          if (!agentDir.isDirectory()) continue;
          const sessionsDir = join(agentsRoot, agentDir.name, 'sessions');
          const sessionsJsonPath = join(sessionsDir, 'sessions.json');
          const index = await loadSessionStoreIndex(sessionsJsonPath, { repairRecovered: true });

          for (const [sessionKey, entry] of Object.entries(index.entries)) {
            const row = buildLocalSessionRow(sessionKey, entry);
            const archived = row.archived === true;
            if (archived && !includeArchived) continue;

            const transcriptPath = await resolveReadableTranscriptPath(resolveSessionTranscriptPathFromEntry(sessionsDir, entry));
            if (!transcriptPath) continue;

            const sessionLabel = typeof row.label === 'string'
              ? row.label
              : (typeof row.displayName === 'string' ? row.displayName : sessionKey);
            const matches = await searchSessionTranscript({
              sessionKey,
              sessionLabel,
              archived,
              transcriptPath,
              query,
            });
            results.push(...matches);
          }
        }
      } catch {
        sendJson(res, 200, { success: true, results: [] });
        return true;
      }

      results.sort((left, right) => {
        const leftTimestamp = normalizeSessionUpdatedAt(left.timestamp) ?? 0;
        const rightTimestamp = normalizeSessionUpdatedAt(right.timestamp) ?? 0;
        return rightTimestamp - leftTimestamp;
      });

      sendJson(res, 200, {
        success: true,
        results: results.slice(0, limit),
      });
    } catch (error) {
      sendJson(res, 500, { success: false, error: String(error) });
    }
    return true;
  }

  if (url.pathname === '/api/sessions/metadata' && req.method === 'POST') {
    try {
      const body = await parseJsonBody<{ sessionKeys?: string[] }>(req);
      const sessionKeys = Array.isArray(body.sessionKeys)
        ? body.sessionKeys.filter((value): value is string => typeof value === 'string' && value.startsWith('agent:'))
        : [];

      const metadata: Record<string, { pinned?: boolean; pinOrder?: number; archived?: boolean; archivedAt?: number; createdAt?: number }> = {};
      const sessionsByPath = new Map<string, string[]>();

      for (const sessionKey of sessionKeys) {
        const resolved = getSessionPaths(sessionKey);
        if (!resolved) continue;
        const current = sessionsByPath.get(resolved.sessionsJsonPath) ?? [];
        current.push(sessionKey);
        sessionsByPath.set(resolved.sessionsJsonPath, current);
      }

      for (const [sessionsJsonPath, keys] of sessionsByPath.entries()) {
        const index = await loadSessionStoreIndex(sessionsJsonPath, { repairRecovered: true });
        for (const sessionKey of keys) {
          const matched = index.entries[sessionKey];
          if (matched) {
            metadata[sessionKey] = {
              ...parsePinnedMetadata(matched),
              ...parseArchivedMetadata(matched),
            };
          }
        }
      }

      sendJson(res, 200, { success: true, metadata });
    } catch (error) {
      sendJson(res, 500, { success: false, error: String(error) });
    }
    return true;
  }

  if (url.pathname === '/api/sessions/previews' && req.method === 'POST') {
    try {
      const body = await parseJsonBody<{ sessionKeys?: string[] }>(req);
      const sessionKeys = Array.isArray(body.sessionKeys)
        ? body.sessionKeys.filter((value): value is string => typeof value === 'string' && value.startsWith('agent:'))
        : [];

      const previews: Record<string, { firstUserMessage: string | null }> = {};
      const sessionsByPath = new Map<string, { sessionsDir: string; keys: string[] }>();

      for (const sessionKey of sessionKeys) {
        const resolved = getSessionPaths(sessionKey);
        if (!resolved) continue;
        const current = sessionsByPath.get(resolved.sessionsJsonPath) ?? {
          sessionsDir: resolved.sessionsDir,
          keys: [],
        };
        current.keys.push(sessionKey);
        sessionsByPath.set(resolved.sessionsJsonPath, current);
      }

      for (const [sessionsJsonPath, { sessionsDir, keys }] of sessionsByPath.entries()) {
        const index = await loadSessionStoreIndex(sessionsJsonPath, { repairRecovered: true });

        for (const sessionKey of keys) {
          const storedPreview = getStoredSessionPreview(index.entries[sessionKey] ?? {});
          if (storedPreview) {
            previews[sessionKey] = {
              firstUserMessage: storedPreview,
            };
            continue;
          }
          const transcriptPath = resolveSessionTranscriptPathFromEntry(sessionsDir, index.entries[sessionKey] ?? null);
          if (!transcriptPath) continue;
          try {
            previews[sessionKey] = {
              firstUserMessage: await readFirstUserMessagePreview(transcriptPath),
            };
          } catch {
            previews[sessionKey] = {
              firstUserMessage: null,
            };
          }
        }
      }

      sendJson(res, 200, { success: true, previews });
    } catch (error) {
      sendJson(res, 500, { success: false, error: String(error) });
    }
    return true;
  }

  if (url.pathname === '/api/sessions/history' && req.method === 'POST') {
    try {
      const body = await parseJsonBody<{ sessionKey?: string; limit?: number; turnLimit?: number; cursor?: string; direction?: string }>(req);
      const sessionKey = typeof body.sessionKey === 'string' ? body.sessionKey : '';
      const resolved = getSessionPaths(sessionKey);
      if (!resolved) {
        sendJson(res, 400, { success: false, error: `Invalid sessionKey: ${sessionKey}` });
        return true;
      }

      const limit = normalizeChatHistoryLimit(body.limit);
      const turnLimit = normalizeChatHistoryTurnLimit(body.turnLimit);
      const cursor = typeof body.cursor === 'string' && body.cursor.length > 0 ? body.cursor : null;

      const fsP = await import('node:fs/promises');
      const index = await loadSessionStoreIndex(resolved.sessionsJsonPath, { repairRecovered: true });

      const transcriptPath = resolveSessionTranscriptPathFromEntry(
        resolved.sessionsDir,
        index.entries[sessionKey] ?? null,
      );
      if (!transcriptPath) {
        sendJson(res, 200, {
          success: true,
          resolved: false,
          messages: [],
          thinkingLevel: null,
          cursor: null,
          hasMore: false,
        });
        return true;
      }

      try {
        await fsP.access(transcriptPath);
      } catch {
        sendJson(res, 200, {
          success: true,
          resolved: false,
          messages: [],
          thinkingLevel: null,
          cursor: null,
          hasMore: false,
        });
        return true;
      }

      const sessionEntry = index.entries[sessionKey] ?? null;
      const initialThinkingLevel = typeof sessionEntry?.thinkingLevel === 'string'
        ? sessionEntry.thinkingLevel
        : null;
      const history = await readSessionHistoryTailCached(sessionKey, transcriptPath, limit, initialThinkingLevel, cursor, turnLimit);
      const trimmedHistory = trimHistoryPageToPayload(history, {
        success: true,
        resolved: true,
      });

      sendJson(res, 200, {
        success: true,
        resolved: true,
        messages: trimmedHistory.messages,
        thinkingLevel: trimmedHistory.thinkingLevel,
        cursor: trimmedHistory.cursor,
        hasMore: trimmedHistory.hasMore,
      });
    } catch (error) {
      sendJson(res, 500, { success: false, error: String(error) });
    }
    return true;
  }

  if (url.pathname === '/api/sessions/delete' && req.method === 'POST') {
    try {
      const body = await parseJsonBody<{ sessionKey: string }>(req);
      const sessionKey = body.sessionKey;
      const resolved = getSessionPaths(sessionKey);
      if (!resolved) {
        sendJson(res, 400, { success: false, error: `Invalid sessionKey: ${sessionKey}` });
        return true;
      }
      const fsP = await import('node:fs/promises');
      const sessionsIndex = await loadMutableSessionStoreDocument(resolved.sessionsJsonPath);
      const sessionsJson = sessionsIndex.document;

      let uuidFileName: string | undefined;
      let resolvedSrcPath: string | undefined;
      if (Array.isArray(sessionsJson.sessions)) {
        const entry = (sessionsJson.sessions as Array<Record<string, unknown>>)
          .find((s) => s.key === sessionKey || s.sessionKey === sessionKey);
        if (entry) {
          uuidFileName = (entry.file ?? entry.fileName ?? entry.path) as string | undefined;
          if (!uuidFileName && typeof entry.id === 'string') {
            uuidFileName = `${entry.id}.jsonl`;
          }
        }
      }
      if (!uuidFileName && sessionsJson[sessionKey] != null) {
        const val = sessionsJson[sessionKey];
        if (typeof val === 'string') {
          uuidFileName = val;
        } else if (typeof val === 'object' && val !== null) {
          const entry = val as Record<string, unknown>;
          const absFile = (entry.sessionFile ?? entry.file ?? entry.fileName ?? entry.path) as string | undefined;
          if (absFile) {
            if (absFile.startsWith('/') || absFile.match(/^[A-Za-z]:\\/)) {
              resolvedSrcPath = absFile;
            } else {
              uuidFileName = absFile;
            }
          } else {
            const uuidVal = (entry.id ?? entry.sessionId) as string | undefined;
            if (uuidVal) uuidFileName = uuidVal.endsWith('.jsonl') ? uuidVal : `${uuidVal}.jsonl`;
          }
        }
      }
      if (!uuidFileName && !resolvedSrcPath) {
        sendJson(res, 404, { success: false, error: `Cannot resolve file for session: ${sessionKey}` });
        return true;
      }
      if (!resolvedSrcPath) {
        if (!uuidFileName!.endsWith('.jsonl')) uuidFileName = `${uuidFileName}.jsonl`;
        resolvedSrcPath = join(resolved.sessionsDir, uuidFileName!);
      }
      if (!isSessionTranscriptPath(resolved.sessionsDir, resolvedSrcPath)) {
        sendJson(res, 400, { success: false, error: 'Refusing to delete a transcript outside the session directory' });
        return true;
      }
      let sourceExists = true;
      try {
        await fsP.access(resolvedSrcPath);
      } catch {
        sourceExists = false;
      }

      const originalDocument = JSON.parse(JSON.stringify(sessionsJson)) as Record<string, unknown>;
      removeSessionFromStoreDocument(sessionsJson, sessionKey);
      await writeSessionStoreDocument(resolved.sessionsJsonPath, sessionsJson);

      if (sourceExists) {
        const dstPath = await resolveDeletedTranscriptPath(resolvedSrcPath);
        try {
          await fsP.rename(resolvedSrcPath, dstPath);
          invalidateHistoryTailCache(
            (entry) => entry.transcriptPath === resolvedSrcPath || entry.transcriptPath === dstPath,
            `session-delete:${sessionKey}`,
          );
        } catch (renameError) {
          await writeSessionStoreDocument(resolved.sessionsJsonPath, originalDocument, { backupCurrent: false });
          sendJson(res, 500, { success: false, error: `Could not delete transcript: ${String(renameError)}` });
          return true;
        }
      }
      sendJson(res, 200, { success: true });
    } catch (error) {
      sendJson(res, 500, { success: false, error: String(error) });
    }
    return true;
  }

  return false;
}

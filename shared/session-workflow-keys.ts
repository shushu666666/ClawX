/** OpenClaw 梦境 narrative 会话的固定 label 前缀 */
export const DREAM_DIARY_LABEL_PREFIX = 'Write a dream diary entry';

export function isDreamWorkflowSessionKey(sessionKey: string): boolean {
  if (!sessionKey.startsWith('agent:')) return false;
  return sessionKey.split(':')[2]?.startsWith('dream') ?? false;
}

export function isCronWorkflowSessionKey(sessionKey: string): boolean {
  if (!sessionKey.startsWith('agent:')) return false;
  const parts = sessionKey.split(':');
  if (parts.length < 4 || parts[2] !== 'cron' || !parts[3]) return false;
  if (parts.length === 4) return true;
  return parts.length === 6 && parts[4] === 'run' && Boolean(parts[5]);
}

export function isGenericEphemeralSessionKey(sessionKey: string): boolean {
  if (!sessionKey.startsWith('agent:')) return false;
  const segment = sessionKey.split(':')[2] ?? '';
  return segment.startsWith('session-');
}

/** 数值越大，越应作为同一 transcript 的保留 key */
export function getWorkflowSessionKeyPriority(sessionKey: string): number {
  if (isDreamWorkflowSessionKey(sessionKey)) return 30;
  if (isCronWorkflowSessionKey(sessionKey)) return 20;
  if (sessionKey.endsWith(':main')) return 10;
  if (isGenericEphemeralSessionKey(sessionKey)) return 0;
  return 5;
}

export function shouldPreferWorkflowSessionKey(nextKey: string, currentKey: string): boolean {
  return getWorkflowSessionKeyPriority(nextKey) > getWorkflowSessionKeyPriority(currentKey);
}

export function normalizeSessionTranscriptId(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim().replace(/\.jsonl$/i, '');
  return trimmed || null;
}

export function isDreamDiarySessionLabel(label: string | null | undefined): boolean {
  if (!label) return false;
  return label.trim().startsWith(DREAM_DIARY_LABEL_PREFIX);
}

export interface TranscriptIdentifiedSession {
  key: string;
  sessionId?: string | null;
}

/** 同一 transcript 只保留 workflow 专用 key，避免 session-* 别名污染侧边栏 */
export function dedupeSessionsByTranscriptId<T extends TranscriptIdentifiedSession>(
  sessions: T[],
): T[] {
  const transcriptIdToKey = new Map<string, string>();
  const keptKeys = new Set<string>();

  for (const session of sessions) {
    const transcriptId = normalizeSessionTranscriptId(session.sessionId);
    if (!transcriptId) {
      keptKeys.add(session.key);
      continue;
    }

    const incumbentKey = transcriptIdToKey.get(transcriptId);
    if (!incumbentKey) {
      transcriptIdToKey.set(transcriptId, session.key);
      keptKeys.add(session.key);
      continue;
    }

    if (shouldPreferWorkflowSessionKey(session.key, incumbentKey)) {
      keptKeys.delete(incumbentKey);
      transcriptIdToKey.set(transcriptId, session.key);
      keptKeys.add(session.key);
    }
  }

  return sessions.filter((session) => keptKeys.has(session.key));
}

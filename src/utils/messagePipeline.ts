/**
 * Message Processing Pipeline
 *
 * Pure transformation functions for chat message processing.
 * These functions extract, normalize, filter, and deduplicate messages
 * from external sources (Gateway API, local storage).
 */

import type { AttachedFileMeta, ContentBlock, RawMessage, ToolStatus } from '../stores/chat/types';
import { sanitizeInboundUserText } from '../../shared/inbound-user-text';
import {
  isAssistantControlVisibleText,
  sanitizeAssistantMessageVisibleText,
  sanitizeAssistantVisibleText,
} from '../../shared/assistant-visible-text';

const FILE_REF_EXTENSIONS = 'png|jpe?g|gif|webp|bmp|avif|svg|pdf|docx?|xlsx?|pptx?|txt|csv|md|rtf|epub|zip|tar|gz|rar|7z|mp3|wav|ogg|aac|flac|m4a|mp4|mov|avi|mkv|webm|m4v';
const NO_VISIBLE_ASSISTANT_REPLY_TEXT = '（无可显示回复）';

/**
 * Check if a role represents a tool result message.
 */
function isToolResultRole(role: unknown): boolean {
  if (!role) return false;
  const normalized = String(role).toLowerCase();
  return normalized === 'toolresult' || normalized === 'tool_result';
}

/**
 * Check if a message is an internal/system message that should not be shown in the UI.
 */
function isInternalMessage(msg: { role?: unknown; content?: unknown }): boolean {
  if (msg.role === 'system') return true;
  if (msg.role === 'user') {
    const text = getMessageText(msg.content);
    const sanitizedText = sanitizeInboundUserText(text);
    const hasMediaRefs = extractMediaRefs(text).length > 0;
    if (
      text.trim()
      && !sanitizedText
      && !hasMediaRefs
      && !((msg as { _attachedFiles?: unknown[] })._attachedFiles?.length)
    ) {
      return true;
    }
    if (isPreCompactionMemoryFlushPrompt(text)) return true;
  }
  if (msg.role === 'assistant') {
    const text = sanitizeAssistantVisibleText(getMessageText(msg.content));
    if (isAssistantControlVisibleText(text)) return true;
  }
  return false;
}

function getMessageText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  const parts: string[] = [];
  for (const block of content as ContentBlock[]) {
    if (block.type === 'text' && block.text) {
      parts.push(block.text);
    }
  }
  return parts.join('\n');
}

function isPreCompactionMemoryFlushPrompt(text: string): boolean {
  const normalized = text.trim();
  return /^Pre-compaction memory flush\./i.test(normalized)
    && /Store durable memories only in memory\//i.test(normalized)
    && /reply with NO_REPLY\./i.test(normalized);
}

function extractTextFromContent(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  const parts: string[] = [];
  for (const block of content as ContentBlock[]) {
    if (block.type === 'text' && block.text) {
      parts.push(block.text);
    }
  }
  return parts.join('\n');
}

function extractMediaRefs(text: string): Array<{ filePath: string; mimeType: string }> {
  const refs: Array<{ filePath: string; mimeType: string }> = [];
  const pattern = /\[media attached(?:\s+\d+\/\d+)?:\s*([\s\S]*?)\s*\(([^()\]]+)\)\s*(?:\|[^\]]*)?\]/gi;
  let match;
  while ((match = pattern.exec(text)) !== null) {
    const filePath = match[1]?.trim();
    const mimeType = match[2]?.trim() || 'application/octet-stream';
    if (filePath) {
      refs.push({ filePath, mimeType });
    }
  }
  return refs;
}

function extractRawFilePaths(text: string): Array<{ filePath: string; mimeType: string }> {
  const refs: Array<{ filePath: string; mimeType: string }> = [];
  const seen = new Set<string>();
  // Anchor on a known extension and allow any non-delimiter char (incl. non-ASCII /
  // CJK filenames) between the drive/root and the extension. A `[\w.-]+`-style class
  // would truncate paths like `C:\…\Top10美股数据.xlsx` at the first CJK char and
  // drop the extension — see extractRawFilePaths in stores/chat helpers (kept in sync).
  // Unix absolute paths (/... or ~/...) — lookbehind rejects mid-token slashes
  // (e.g. "path/to/file.mp4", "https://example.com/file.mp4")
  const unixRegex = new RegExp(`(?<![\\w./:])((?:\\/|~\\/)[^\\s\\n"'()\\[\\],<>]*?\\.(?:${FILE_REF_EXTENSIONS}))`, 'gi');
  // Windows absolute paths (C:\... D:\...) — lookbehind rejects drive letter glued to a word
  const winRegex = new RegExp(`(?<![\\w])([A-Za-z]:\\\\[^\\s\\n"'()\\[\\],<>]*?\\.(?:${FILE_REF_EXTENSIONS}))`, 'gi');
  for (const regex of [unixRegex, winRegex]) {
    let match;
    while ((match = regex.exec(text)) !== null) {
      const filePath = match[1];
      if (filePath && !seen.has(filePath)) {
        seen.add(filePath);
        refs.push({ filePath, mimeType: inferMimeType(filePath) });
      }
    }
  }
  return refs;
}

function getFileExtension(value: string | undefined): string {
  if (!value) return '';
  const match = /\.([a-z0-9]+)$/i.exec(value);
  return match?.[1]?.toLowerCase() ?? '';
}

function extractMediaDirectiveRefs(text: string): Array<{ filePath: string; mimeType: string }> {
  const refs: Array<{ filePath: string; mimeType: string }> = [];
  const seen = new Set<string>();
  const pattern = /^MEDIA:\s*(.+)$/gim;
  let match;
  while ((match = pattern.exec(text)) !== null) {
    const rawPath = match[1]?.trim();
    if (!rawPath) continue;
    const normalizedPath = rawPath
      .replace(/^["'`<]+/, '')
      .replace(/[>"'`]+$/, '')
      .trim();
    const pathMatch = normalizedPath.match(new RegExp(`^(.+?\\.(?:${FILE_REF_EXTENSIONS}))$`, 'i'));
    const filePath = pathMatch?.[1]?.trim();
    if (!filePath || seen.has(filePath)) continue;
    seen.add(filePath);
    refs.push({ filePath, mimeType: inferMimeType(filePath) });
  }
  return refs;
}

/**
 * Extract all attachment-bearing refs from streaming text.
 * Combines MEDIA: directives, [media attached] patterns, and raw file paths,
 * deduplicating against existing attached files and across extraction types.
 * This is the single extraction point for the streaming path — both
 * flushPendingDelta implementations should call this.
 */
export function extractStreamingAttachmentRefs(
  text: string,
  existingFiles?: AttachedFileMeta[],
): Array<{ filePath: string; mimeType: string }> {
  const existingPaths = new Set(
    (existingFiles || []).map((f) => f.filePath).filter(Boolean),
  );

  // 1. MEDIA: directive refs
  const directiveRefs = extractMediaDirectiveRefs(text);

  // 2. [media attached: ...] patterns
  const mediaRefs = extractMediaRefs(text);

  // 3. Raw file paths — deduplicate against media/directive refs to avoid
  //    double-counting a path that was already captured by a directive
  const allMediaPaths = new Set(
    [...directiveRefs, ...mediaRefs].map((r) => r.filePath),
  );
  const rawRefs = extractRawFilePaths(text).filter(
    (r) => !allMediaPaths.has(r.filePath),
  );

  // Combine and deduplicate against already-attached files
  const allRefs = [...directiveRefs, ...mediaRefs, ...rawRefs];
  return allRefs.filter((ref) => !existingPaths.has(ref.filePath));
}

/**
 * Strip directive patterns from streaming text so they do not render
 * as plain text in StreamingMarkdownPreview. Removes:
 *   - MEDIA: directive lines (full line removal)
 *   - [media attached: ...] inline patterns
 * Does NOT strip raw file paths — those are intentional visible content.
 * This is the single stripping point for the streaming path.
 */
export function stripStreamingDirectives(text: string): string {
  if (!text) return text;

  // Remove MEDIA: directive lines (full line removal)
  let result = text.replace(/^MEDIA:\s*.*$/gim, '');

  // Remove [media attached...] inline patterns
  result = result.replace(
    /\s*\[media attached(?:\s+\d+\/\d+)?:[^\]]*\]/gi,
    '',
  );

  // Clean up excessive blank lines left by removed directives
  result = result.replace(/\n{3,}/g, '\n\n');

  return result;
}

function readStringArray(value: unknown): string[] {
  if (typeof value === 'string' && value.trim()) return [value.trim()];
  if (!Array.isArray(value)) return [];
  return value
    .filter((entry): entry is string => typeof entry === 'string' && entry.trim().length > 0)
    .map((entry) => entry.trim());
}

function extractOpenClawMediaFields(message: RawMessage): Array<{ filePath: string; mimeType: string }> {
  const paths = [
    ...readStringArray(message.MediaPaths),
    ...readStringArray(message.MediaPath),
  ];
  if (paths.length === 0) return [];

  const mimeTypes = [
    ...readStringArray(message.MediaTypes),
    ...readStringArray(message.MediaType),
  ];
  const refs: Array<{ filePath: string; mimeType: string }> = [];
  const seen = new Set<string>();

  paths.forEach((filePath, index) => {
    if (seen.has(filePath)) return;
    seen.add(filePath);
    refs.push({
      filePath,
      mimeType: mimeTypes[index] || mimeTypes[0] || inferMimeType(filePath),
    });
  });

  return refs;
}

function inferMimeType(filePath: string, fileName?: string): string {
  const ext = getFileExtension(fileName) || getFileExtension(filePath);
  const mimeMap: Record<string, string> = {
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    gif: 'image/gif',
    webp: 'image/webp',
    bmp: 'image/bmp',
    avif: 'image/avif',
    svg: 'image/svg+xml',
    pdf: 'application/pdf',
    mp4: 'video/mp4',
    m4v: 'video/mp4',
    mov: 'video/quicktime',
    avi: 'video/x-msvideo',
    mkv: 'video/x-matroska',
    webm: 'video/webm',
    mp3: 'audio/mpeg',
    wav: 'audio/wav',
    ogg: 'audio/ogg',
    aac: 'audio/aac',
    flac: 'audio/flac',
    m4a: 'audio/mp4',
    doc: 'application/msword',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    xls: 'application/vnd.ms-excel',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    ppt: 'application/vnd.ms-powerpoint',
    pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    csv: 'text/csv',
    md: 'text/markdown',
    rtf: 'application/rtf',
    epub: 'application/epub+zip',
    zip: 'application/zip',
    tar: 'application/x-tar',
    gz: 'application/gzip',
    rar: 'application/vnd.rar',
    '7z': 'application/x-7z-compressed',
    txt: 'text/plain',
    json: 'application/json',
  };
  return mimeMap[ext] || 'application/octet-stream';
}

function makeAttachedFile(ref: { filePath: string; mimeType: string; fileName?: string; fileSize?: number }): AttachedFileMeta {
  const fileName = ref.fileName || ref.filePath.split(/[\\/]/).pop() || 'file';
  return {
    fileName,
    mimeType: ref.mimeType,
    fileSize: typeof ref.fileSize === 'number' && Number.isFinite(ref.fileSize) && ref.fileSize > 0
      ? ref.fileSize
      : 0,
    preview: null,
    filePath: ref.filePath,
  };
}

function readNestedString(record: Record<string, unknown>, path: string[]): string | undefined {
  let current: unknown = record;
  for (const key of path) {
    if (!current || typeof current !== 'object' || Array.isArray(current)) return undefined;
    current = (current as Record<string, unknown>)[key];
  }
  return typeof current === 'string' && current.trim() ? current.trim() : undefined;
}

function readPositiveNumber(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) return value;
  if (typeof value === 'string' && value.trim()) {
    const parsed = Number(value);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return undefined;
}

function extractToolResultDetailFiles(msg: RawMessage): AttachedFileMeta[] {
  const details = msg.details && typeof msg.details === 'object' && !Array.isArray(msg.details)
    ? msg.details as Record<string, unknown>
    : null;
  if (!details) return [];

  const filePath = readNestedString(details, ['path'])
    ?? readNestedString(details, ['filePath'])
    ?? readNestedString(details, ['media', 'mediaUrl']);
  if (!filePath) return [];

  const fileName = readNestedString(details, ['filename'])
    ?? readNestedString(details, ['fileName'])
    ?? filePath.split(/[\\/]/).pop()
    ?? 'file';
  const fileSize = readPositiveNumber(details.size)
    ?? readPositiveNumber(details.fileSize)
    ?? readPositiveNumber(details.bytes);

  return [makeAttachedFile({
    filePath,
    fileName,
    fileSize,
    mimeType: inferMimeType(filePath, fileName),
  })];
}

function cloneAttachedFiles(files: AttachedFileMeta[] | undefined): AttachedFileMeta[] | undefined {
  return files?.map((file) => ({ ...file }));
}

const INTERNAL_MEDIA_ALIAS_RE = /^(?:image|file)---[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

function normalizeAttachmentPath(filePath: string | undefined): string {
  return filePath ? filePath.replace(/\\/g, '/') : '';
}

function getAttachmentExtension(file: AttachedFileMeta): string {
  const name = file.fileName || file.filePath || '';
  const match = /\.([a-z0-9]+)$/i.exec(name);
  return match?.[1]?.toLowerCase() ?? '';
}

function isInternalMediaAlias(file: AttachedFileMeta): boolean {
  if (INTERNAL_MEDIA_ALIAS_RE.test(file.fileName)) return true;
  const filePath = normalizeAttachmentPath(file.filePath).toLowerCase();
  const basename = filePath.split('/').pop() ?? '';
  return filePath.includes('/media/inbound/') && INTERNAL_MEDIA_ALIAS_RE.test(basename);
}

function areEquivalentAttachedFiles(left: AttachedFileMeta, right: AttachedFileMeta): boolean {
  const leftPath = normalizeAttachmentPath(left.filePath);
  const rightPath = normalizeAttachmentPath(right.filePath);
  if (leftPath && rightPath && leftPath === rightPath) return true;

  const hasInternalAlias = isInternalMediaAlias(left) || isInternalMediaAlias(right);
  if (!hasInternalAlias || left.mimeType !== right.mimeType) return false;

  if (left.preview && right.preview && left.preview === right.preview) return true;
  if (left.fileSize > 0 && right.fileSize > 0 && left.fileSize === right.fileSize) {
    const leftExt = getAttachmentExtension(left);
    const rightExt = getAttachmentExtension(right);
    return !leftExt || !rightExt || leftExt === rightExt;
  }

  return false;
}

function mergeAttachedFileMeta(preferred: AttachedFileMeta, fallback: AttachedFileMeta): AttachedFileMeta {
  return {
    ...preferred,
    mimeType: preferred.mimeType || fallback.mimeType,
    fileSize: preferred.fileSize > 0 ? preferred.fileSize : fallback.fileSize,
    preview: preferred.preview ?? fallback.preview ?? null,
    filePath: preferred.filePath ?? fallback.filePath,
  };
}

function preferAttachedFileForDisplay(left: AttachedFileMeta, right: AttachedFileMeta): AttachedFileMeta {
  const leftInternal = isInternalMediaAlias(left);
  const rightInternal = isInternalMediaAlias(right);
  if (leftInternal !== rightInternal) {
    return leftInternal
      ? mergeAttachedFileMeta(right, left)
      : mergeAttachedFileMeta(left, right);
  }
  if (!left.preview && right.preview) return mergeAttachedFileMeta(right, left);
  if (left.fileSize === 0 && right.fileSize > 0) return mergeAttachedFileMeta(right, left);
  return mergeAttachedFileMeta(left, right);
}

export function mergeEquivalentAttachedFiles(files: AttachedFileMeta[] | undefined): AttachedFileMeta[] {
  if (!files || files.length === 0) return [];

  const merged: AttachedFileMeta[] = [];
  for (const file of files) {
    const existingIndex = merged.findIndex((existing) => areEquivalentAttachedFiles(existing, file));
    if (existingIndex < 0) {
      merged.push({ ...file });
      continue;
    }
    merged[existingIndex] = preferAttachedFileForDisplay(merged[existingIndex], file);
  }
  return merged;
}

function normalizeToolName(name: string | undefined): string {
  return (name || 'tool').trim() || 'tool';
}

function normalizeToolStatus(rawStatus: unknown, fallback: 'running' | 'completed' | 'error'): ToolStatus['status'] {
  const status = typeof rawStatus === 'string' ? rawStatus.toLowerCase() : '';
  if (status.includes('retry')) return 'retrying';
  if (status === 'running' || status === 'started' || status === 'in_progress' || status === 'in-progress') return 'running';
  if (status === 'error' || status === 'failed') return 'error';
  if (status === 'completed' || status === 'success' || status === 'done') return 'completed';
  return fallback;
}

function parseDurationMs(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  const parsed = typeof value === 'string' ? Number(value) : NaN;
  return Number.isFinite(parsed) ? parsed : undefined;
}

function collectToolCallPaths(msg: RawMessage, toolCallPaths: Map<string, string>): void {
  const content = msg.content;
  if (!Array.isArray(content)) return;

  for (const block of content as ContentBlock[]) {
    if (block.type === 'tool_use' || block.type === 'toolCall') {
      const id = block.id || (block as { toolCallId?: string }).toolCallId;
      if (typeof id === 'string' && block.arguments) {
        try {
          const argsStr = typeof block.arguments === 'string'
            ? block.arguments
            : JSON.stringify(block.arguments);
          // Look for file paths in arguments
          const pathMatch = /["']((?:[\w.-]+[\\/])*[\w.-]+(?:\.[a-zA-Z0-9]+)?)["']/.exec(argsStr);
          if (pathMatch) {
            toolCallPaths.set(id, pathMatch[1]);
          }
        } catch {
          // Ignore parse errors
        }
      }
    }
  }
}

function extractImagesAsAttachedFiles(content: unknown): AttachedFileMeta[] {
  const files: AttachedFileMeta[] = [];
  if (!Array.isArray(content)) return files;

  for (const block of content as ContentBlock[]) {
    if (block.type === 'image' || block.type === 'tool_result') {
      let data: string | undefined;
      let mimeType: string | undefined;

      if (block.type === 'image') {
        if (block.source?.data) {
          data = block.source.data;
          mimeType = block.source.media_type;
        } else if (block.data) {
          data = block.data;
          mimeType = block.mimeType;
        }
      } else if (block.type === 'tool_result') {
        if (block.content) {
          // tool_result might have content as base64 data
          data = typeof block.content === 'string' ? block.content : undefined;
          mimeType = block.mimeType || 'image/png';
        }
      }

      if (data) {
        const isBase64 = /^[A-Za-z0-9+/=]+$/.test(data) && (data.length % 4 === 0);
        const fileName = block.name || `image-${Date.now()}`;
        files.push({
          fileName,
          mimeType: mimeType || (isBase64 ? 'image/png' : 'text/plain'),
          fileSize: isBase64 ? Math.floor((data.length * 3) / 4) : data.length,
          preview: data,
          filePath: undefined,
        });
      }
    }
  }

  return files;
}

// ============================================================================
// Normalization Pipeline
// ============================================================================

/**
 * Enrich tool_result messages with attached files.
 * Extracts image data and file paths from tool_result content blocks and attaches
 * them to the turn's final answer (the next NON-tool-only assistant message), not to
 * an intermediate tool-step. A generated file followed by e.g. a cleanup tool call
 * must surface under the visible reply, not the collapsed cleanup step. Leftover
 * attachments (turn ends with only tool steps and no text answer) fall back to the
 * most recent assistant message at the turn/conversation boundary so nothing is lost.
 */
export function enrichToolResultAttachments(messages: RawMessage[]): {
  messages: RawMessage[];
  pendingAttachments: AttachedFileMeta[];
} {
  const enriched = messages.slice();
  const pending: AttachedFileMeta[] = [];
  const toolCallPaths = new Map<string, string>();
  // Most recent assistant index since the last flush — the fallback target so files
  // are never dropped when a turn has no non-tool-only answer to anchor them to.
  let lastAssistantIdx = -1;

  const flush = (idx: number) => {
    if (idx < 0 || pending.length === 0) return;
    const toAttach = pending.splice(0);
    const msg = enriched[idx];
    const existingPaths = new Set(
      (msg._attachedFiles || []).map((f) => f.filePath).filter(Boolean),
    );
    const newFiles = toAttach.filter((f) => !f.filePath || !existingPaths.has(f.filePath));
    if (newFiles.length === 0) return;
    enriched[idx] = {
      ...msg,
      _attachedFiles: [...(msg._attachedFiles || []), ...newFiles],
    };
  };

  for (let i = 0; i < enriched.length; i++) {
    const msg = enriched[i];

    if (isToolResultRole(msg.role)) {
      // Resolve file path from the matching tool call
      const matchedPath = msg.toolCallId ? toolCallPaths.get(msg.toolCallId) : undefined;

      // 1. Image/file content blocks
      const imageFiles = extractImagesAsAttachedFiles(msg.content);
      if (matchedPath) {
        for (const f of imageFiles) {
          if (!f.filePath) {
            f.filePath = matchedPath;
            f.fileName = matchedPath.split(/[\\/]/).pop() || 'image';
          }
        }
      }
      pending.push(...imageFiles);
      pending.push(...extractToolResultDetailFiles(msg));

      // 2. [media attached: ...] patterns
      const text = getMessageText(msg.content);
      if (text) {
        const mediaRefs = extractMediaRefs(text);
        const mediaRefPaths = new Set(mediaRefs.map((r) => r.filePath));
        for (const ref of mediaRefs) {
          pending.push(makeAttachedFile(ref));
        }
        // 3. Raw file paths
        for (const ref of extractRawFilePaths(text)) {
          if (!mediaRefPaths.has(ref.filePath)) {
            pending.push(makeAttachedFile(ref));
          }
        }
      }

      continue;
    }

    if (msg.role === 'assistant') {
      // Track file paths from assistant tool call arguments
      collectToolCallPaths(msg, toolCallPaths);
      lastAssistantIdx = i;
      // Only the final answer carries the deliverable; tool-step messages (thinking +
      // tool call, no text) hold pending forward to the real reply.
      if (!isToolOnlyMessage(msg)) {
        flush(i);
      }
      continue;
    }

    if (msg.role === 'user') {
      // Turn boundary: anchor any leftover onto the previous turn's last assistant.
      flush(lastAssistantIdx);
      lastAssistantIdx = -1;
    }
  }

  // Conversation end: anchor any remaining attachments onto the last assistant seen.
  flush(lastAssistantIdx);

  return { messages: enriched, pendingAttachments: pending };
}

/**
 * Convert tool_result messages to assistant process messages.
 * Transforms the internal tool result representation into a standardized
 * process message format.
 */
export function normalizeToolResultMessages(messages: RawMessage[]): RawMessage[] {
  return messages.map((msg) => createToolResultProcessMessage(msg) ?? msg);
}

function sanitizeAssistantMessages(messages: RawMessage[]): RawMessage[] {
  let changed = false;
  const sanitized = messages.map((message) => {
    const nextMessage = sanitizeAssistantMessageVisibleText(message);
    if (nextMessage !== message) {
      changed = true;
    }
    return nextMessage;
  });
  return changed ? sanitized : messages;
}

export function createToolResultProcessMessage(message: RawMessage): RawMessage | null {
  if (!isToolResultRole(message.role)) return null;

  const msg = message as RawMessage & {
    name?: string;
    status?: string;
    error?: string;
  };
  const details = msg.details && typeof msg.details === 'object'
    ? msg.details as Record<string, unknown>
    : undefined;
  const toolName = normalizeToolName(
    typeof msg.toolName === 'string'
      ? msg.toolName
      : typeof msg.name === 'string' ? msg.name : undefined,
  );
  const toolCallId = typeof msg.toolCallId === 'string' ? msg.toolCallId : undefined;
  const outputText = details && typeof details.aggregated === 'string'
    ? details.aggregated
    : extractTextFromContent(msg.content);
  const errorText = typeof details?.error === 'string'
    ? details.error
    : typeof msg.error === 'string' ? msg.error : '';
  const detailText = outputText.trim() || errorText.trim() || toolName;
  const status = errorText.trim()
    ? 'error'
    : normalizeToolStatus(msg.status ?? details?.status, 'completed');
  const durationMs = parseDurationMs(details?.durationMs ?? details?.duration ?? (msg as unknown as Record<string, unknown>).durationMs);

  return {
    ...message,
    role: 'assistant',
    id: message.id ? `${message.id}-tool-result` : `${toolCallId || toolName}-tool-result`,
    content: [
      {
        type: 'tool_result',
        id: toolCallId || message.id || toolName,
        name: toolName,
        status,
        durationMs,
        text: detailText,
        content: detailText,
      },
    ],
    _attachedFiles: cloneAttachedFiles(message._attachedFiles),
  };
}

/**
 * Enrich messages with cached image attachments from local file references.
 * Restores _attachedFiles for messages loaded from history by scanning
 * message text for file paths, legacy [media attached: ...] patterns,
 * and OpenClaw MediaPath fields.
 *
 * @param messages - Messages to enrich
 * @param imageCache - Map of file paths to cached preview data
 */
export function enrichCachedAttachments(
  messages: RawMessage[],
  imageCache?: Map<string, AttachedFileMeta>,
): RawMessage[] {
  const cache = imageCache || new Map();
  return messages.map((msg, idx) => {
    if (msg.role !== 'user' && msg.role !== 'assistant') return msg;
    const text = getMessageText(msg.content);

    // Path 1: [media attached: path (mime) | path]
    const mediaRefs = extractMediaRefs(text);
    const mediaDirectiveRefs = extractMediaDirectiveRefs(text);
    const openClawMediaRefs = extractOpenClawMediaFields(msg);
    const mediaRefPaths = new Set([...mediaRefs, ...mediaDirectiveRefs, ...openClawMediaRefs].map((r) => r.filePath));

    // Path 2: Raw file paths
    let rawRefs: Array<{ filePath: string; mimeType: string }> = [];
    if (msg.role === 'assistant' && !isToolOnlyMessage(msg)) {
      rawRefs = extractRawFilePaths(text).filter((r) => !mediaRefPaths.has(r.filePath));

      // Look back for preceding user message text
      const seenPaths = new Set(rawRefs.map((r) => r.filePath));
      for (let i = idx - 1; i >= Math.max(0, idx - 5); i--) {
        const prev = messages[i];
        if (!prev) break;
        if (prev.role === 'user') {
          const prevText = getMessageText(prev.content);
          for (const ref of extractRawFilePaths(prevText)) {
            if (!mediaRefPaths.has(ref.filePath) && !seenPaths.has(ref.filePath)) {
              seenPaths.add(ref.filePath);
              rawRefs.push(ref);
            }
          }
          break;
        }
      }
    }

    const allRefs = [...mediaRefs, ...mediaDirectiveRefs, ...openClawMediaRefs, ...rawRefs];
    if (allRefs.length === 0) return msg;

    const files: AttachedFileMeta[] = allRefs.map((ref) => {
      const cached = cache.get(ref.filePath);
      if (cached) return { ...cached, filePath: ref.filePath };
      const fileName = ref.filePath.split(/[\\/]/).pop() || 'file';
      return { fileName, mimeType: ref.mimeType, fileSize: 0, preview: null, filePath: ref.filePath };
    });
    return {
      ...msg,
      _attachedFiles: mergeEquivalentAttachedFiles([...(msg._attachedFiles ?? []), ...files]),
    };
  });
}

function isToolOnlyMessage(message: RawMessage | undefined): boolean {
  if (!message) return false;
  if (isToolResultRole(message.role)) return true;

  const msg = message as unknown as Record<string, unknown>;
  const content = message.content;
  const toolCalls = msg.tool_calls ?? msg.toolCalls;
  const hasOpenAITools = Array.isArray(toolCalls) && toolCalls.length > 0;

  if (!Array.isArray(content)) {
    if (hasOpenAITools) {
      const textContent = typeof content === 'string' ? content.trim() : '';
      return textContent.length === 0;
    }
    return false;
  }

  let hasText = false;
  let hasToolContent = hasOpenAITools;
  let hasNonToolContent = false;

  for (const block of content as ContentBlock[]) {
    if (
      block.type === 'tool_use'
      || block.type === 'toolCall'
      || block.type === 'tool_result'
      || block.type === 'toolResult'
    ) {
      hasToolContent = true;
      continue;
    }
    if (block.type === 'text' && block.text?.trim()) {
      hasText = true;
      continue;
    }
    if (block.type === 'image') {
      hasNonToolContent = true;
    }
  }

  return hasToolContent && !hasText && !hasNonToolContent;
}

// ============================================================================
// Filter Pipeline
// ============================================================================

/**
 * Filter out tool_result messages.
 * These are normalized to process messages and shouldn't be shown directly.
 */
export function filterToolResults(messages: RawMessage[]): RawMessage[] {
  return messages.filter((msg) => !isToolResultRole(msg.role));
}

/**
 * Filter out internal/system messages that should not be shown in the UI.
 */
export function filterInternalMessages(messages: RawMessage[]): RawMessage[] {
  return messages.filter((msg) => !isInternalMessage(msg));
}

/**
 * Combined filter that removes tool_result and internal messages.
 */
export function filterMessages(messages: RawMessage[]): RawMessage[] {
  return messages.filter((msg) => !isToolResultRole(msg.role) && !isInternalMessage(msg));
}

function createNoVisibleAssistantReplyMessage(message: RawMessage): RawMessage {
  return {
    ...message,
    content: NO_VISIBLE_ASSISTANT_REPLY_TEXT,
  };
}

function filterMessagesForDisplay(messages: RawMessage[], options: { dropSystem: boolean }): RawMessage[] {
  const visibleMessages: RawMessage[] = [];

  for (const message of messages) {
    if (isToolResultRole(message.role)) continue;
    if (options.dropSystem && message.role === 'system') continue;
    if (message.role === 'user' && isPreCompactionMemoryFlushPrompt(getMessageText(message.content))) continue;

    if (message.role === 'assistant' && isInternalAssistantControlMessage(message)) {
      const previousVisibleMessage = visibleMessages[visibleMessages.length - 1];
      if (message._assistantControlFromLeakedReasoning && previousVisibleMessage?.role === 'user') {
        visibleMessages.push(createNoVisibleAssistantReplyMessage(message));
      }
      continue;
    }

    if (isInternalMessage(message)) continue;
    visibleMessages.push(message);
  }

  return visibleMessages;
}

// ============================================================================
// High-level Pipeline Wrappers
// ============================================================================

/**
 * Normalize raw messages from external sources.
 * Enriches tool result attachments and normalizes tool_result messages to
 * assistant process messages.
 */
export function normalizeMessagePipeline(messages: RawMessage[]): RawMessage[] {
  const { messages: enriched } = enrichToolResultAttachments(messages);
  return sanitizeAssistantMessages(normalizeToolResultMessages(enriched));
}

/**
 * Filter messages for display.
 * Removes tool_result role messages and internal/system messages.
 */
export function filterMessagePipeline(messages: RawMessage[]): RawMessage[] {
  return filterMessagesForDisplay(messages, { dropSystem: false });
}

/**
 * Normalize Gateway chat.history rows that are already display-normalized by
 * official OpenClaw. Keep user rows intact and only apply compatibility work
 * for legacy raw tool results or leaked assistant/system control rows.
 */
export function normalizeDisplayHistoryPipeline(messages: RawMessage[]): RawMessage[] {
  const { messages: enriched } = enrichToolResultAttachments(messages);
  const normalized = sanitizeAssistantMessages(normalizeToolResultMessages(enriched));
  return filterMessagesForDisplay(normalized, { dropSystem: true });
}

/**
 * Deduplicate assistant messages within the same turn.
 * Thin wrapper around dedupeAssistantMessages for pipeline consistency.
 */
export function dedupeMessagePipeline(messages: RawMessage[]): RawMessage[] {
  return dedupeAssistantMessages(messages);
}

// ============================================================================
// Deduplication Pipeline
// ============================================================================

function cleanUserMessageText(text: string): string {
  const cleaned = sanitizeInboundUserText(text);
  return isPreCompactionMemoryFlushPrompt(cleaned) ? '' : cleaned;
}

function getComparableMessageText(
  message: Pick<RawMessage, 'role' | 'content'> | null | undefined,
): string {
  if (!message) return '';
  const rawText = getMessageText(message.content);
  const comparableText = message.role === 'user'
    ? cleanUserMessageText(rawText)
    : rawText;
  return comparableText.trim();
}

function normalizeAssistantStreamText(value: string): string {
  return value
    .replace(/(\*\*|__|~~|`+)/g, '')
    .replace(/[\s\u00A0\u1680\u180E\u2000-\u200D\u2028\u2029\u202F\u205F\u3000\uFEFF]+/g, '');
}

function isAssistantDeltaSnapshotMessage(message: RawMessage): boolean {
  if (message.role !== 'assistant') return false;
  const id = typeof message.id === 'string' ? message.id : '';
  return id.startsWith('stream-delta-snapshot-') || id.endsWith('-delta-snapshot');
}

function isInternalAssistantControlMessage(message: RawMessage | null | undefined): boolean {
  if (!message) return false;
  const role = message.role ?? 'assistant';
  if (role !== 'assistant') return false;
  return isInternalMessage({
    ...message,
    role,
  });
}

function normalizeStopReason(value: unknown): string {
  return typeof value === 'string' ? value.trim().toLowerCase().replace(/[-_\s]/g, '') : '';
}

function isToolUseStopReason(value: unknown): boolean {
  return normalizeStopReason(value) === 'tooluse';
}

function hasToolInteractionContent(message: RawMessage): boolean {
  const content = message.content;
  if (Array.isArray(content)) {
    for (const block of content as ContentBlock[]) {
      if (
        block.type === 'tool_use'
        || block.type === 'toolCall'
        || block.type === 'tool_result'
        || block.type === 'toolResult'
      ) {
        return true;
      }
    }
  }

  const msg = message as unknown as Record<string, unknown>;
  const toolCalls = msg.tool_calls ?? msg.toolCalls;
  return Array.isArray(toolCalls) && toolCalls.length > 0;
}

function hasNonToolAssistantContent(message: RawMessage | undefined): boolean {
  if (!message) return false;
  if (Array.isArray(message._attachedFiles) && message._attachedFiles.length > 0) return true;
  if (typeof message.content === 'string' && message.content.trim()) return true;

  const content = message.content;
  if (Array.isArray(content)) {
    for (const block of content as ContentBlock[]) {
      if (block.type === 'text' && block.text && block.text.trim()) return true;
      if (block.type === 'thinking' && block.thinking && block.thinking.trim()) return true;
      if (block.type === 'image') return true;
    }
  }

  const msg = message as unknown as Record<string, unknown>;
  if (typeof msg.text === 'string' && msg.text.trim()) return true;

  return false;
}

function isSettledFinalAssistantMessage(message: RawMessage | undefined): boolean {
  if (!message || message.role !== 'assistant') return false;
  if (isAssistantDeltaSnapshotMessage(message)) return false;
  if (isInternalAssistantControlMessage(message)) return false;
  if (isToolOnlyMessage(message)) return false;
  if (!hasNonToolAssistantContent(message)) return false;
  if (isToolUseStopReason(message.stopReason ?? message.stop_reason)) return false;

  if (!message.stopReason && hasToolInteractionContent(message)) {
    return false;
  }

  return true;
}

type DuplicateDirection = 'candidate-contains-existing' | 'existing-contains-candidate' | null;

function getContainedAssistantDuplicateDirection(
  existing: RawMessage,
  candidate: RawMessage,
): DuplicateDirection {
  if (existing.role !== 'assistant' || candidate.role !== 'assistant') return null;
  if (!isSettledFinalAssistantMessage(existing) || !isSettledFinalAssistantMessage(candidate)) return null;

  const existingText = normalizeAssistantStreamText(getComparableMessageText(existing));
  const candidateText = normalizeAssistantStreamText(getComparableMessageText(candidate));
  if (existingText === candidateText) return null;
  if (!existingText || !candidateText) return null;

  // First check prefix match - this is unambiguous
  if (candidateText.startsWith(existingText)) return 'candidate-contains-existing';
  if (existingText.startsWith(candidateText)) return 'existing-contains-candidate';

  // For substring matching (not prefix), use heuristics to avoid false positives.
  const MIN_CONTENT_LENGTH = 6;
  const MIN_LENGTH_RATIO = 1.2;
  if (
    existingText.length >= MIN_CONTENT_LENGTH
    && candidateText.length >= existingText.length * MIN_LENGTH_RATIO
    && candidateText.includes(existingText)
  ) {
    return 'candidate-contains-existing';
  }
  if (
    candidateText.length >= MIN_CONTENT_LENGTH
    && existingText.length >= candidateText.length * MIN_LENGTH_RATIO
    && existingText.includes(candidateText)
  ) {
    return 'existing-contains-candidate';
  }

  return null;
}

function getAssistantContentRichnessScore(message: RawMessage): number {
  const content = message.content;
  if (!Array.isArray(content)) {
    return typeof content === 'string' && content.trim() ? 1 : 0;
  }

  let score = 0;
  for (const block of content as ContentBlock[]) {
    if (block.type === 'text' && block.text?.trim()) score += 2;
    if (block.type === 'thinking' && block.thinking?.trim()) score += 1;
    if (block.type === 'tool_use' || block.type === 'toolCall') score += 1;
    if (block.type === 'tool_result' || block.type === 'toolResult') score += 1;
    if (block.type === 'image') score += 1;
  }
  return score;
}

function mergeAttachedFilesForDuplicate(preferred: RawMessage, duplicate: RawMessage): RawMessage {
  const preferredFiles = preferred._attachedFiles || [];
  const duplicateFiles = duplicate._attachedFiles || [];
  const mergedFiles = mergeEquivalentAttachedFiles([...preferredFiles, ...duplicateFiles]);
  const unchanged = mergedFiles.length === preferredFiles.length
    && mergedFiles.every((file, index) => {
      const current = preferredFiles[index];
      return current
        && current.fileName === file.fileName
        && current.mimeType === file.mimeType
        && current.fileSize === file.fileSize
        && current.preview === file.preview
        && current.filePath === file.filePath;
    });
  if (unchanged) return preferred;
  return {
    ...preferred,
    _attachedFiles: mergedFiles,
  };
}

function buildMessageContentKey(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) return JSON.stringify(content);
  return '';
}

function messageExistsByIdentityOrText(messages: RawMessage[], candidate: RawMessage): boolean {
  if (candidate.id && messages.some((message) => message.id === candidate.id)) return true;
  const candidateText = getComparableMessageText(candidate);
  const candidateAssistantText = candidate.role === 'assistant'
    ? normalizeAssistantStreamText(candidateText)
    : '';
  const candidateContentKey = buildMessageContentKey(candidate.content);
  return messages.some((message) => {
    if (message.role !== candidate.role) return false;
    if (
      candidateAssistantText
      && normalizeAssistantStreamText(getComparableMessageText(message)) === candidateAssistantText
    ) {
      return true;
    }
    if (candidateText && getComparableMessageText(message) === candidateText) return true;
    return !!candidateContentKey && buildMessageContentKey(message.content) === candidateContentKey;
  });
}

/**
 * Deduplicate assistant messages within the same turn.
 * Removes duplicate assistant messages where one is a prefix or substring
 * of the other (common during streaming updates).
 */
export function dedupeAssistantMessages(messages: RawMessage[]): RawMessage[] {
  let changed = false;
  let currentTurnAssistants: RawMessage[] = [];
  const deduped: RawMessage[] = [];

  for (const message of messages) {
    if (message.role === 'user') {
      currentTurnAssistants = [];
      deduped.push(message);
      continue;
    }

    if (message.role === 'assistant') {
      const existingIndex = currentTurnAssistants.findIndex((assistant) => (
        messageExistsByIdentityOrText([assistant], message)
        || getContainedAssistantDuplicateDirection(assistant, message) != null
      ));

      if (existingIndex >= 0) {
        const existing = currentTurnAssistants[existingIndex];
        const direction = getContainedAssistantDuplicateDirection(existing, message);
        const existingSettled = isSettledFinalAssistantMessage(existing);
        const candidateSettled = isSettledFinalAssistantMessage(message);
        const shouldPreferCandidate = direction === 'candidate-contains-existing'
          || (
            direction == null
            && (
              (!existingSettled && candidateSettled)
              || (
                existingSettled === candidateSettled
                && getAssistantContentRichnessScore(message) > getAssistantContentRichnessScore(existing)
              )
            )
          );
        const preferred = shouldPreferCandidate ? message : existing;
        const dropped = shouldPreferCandidate ? existing : message;
        const replacement = mergeAttachedFilesForDuplicate(preferred, dropped);
        const dedupedIndex = deduped.indexOf(existing);
        if (dedupedIndex >= 0) {
          deduped[dedupedIndex] = replacement;
        }
        currentTurnAssistants[existingIndex] = replacement;
        changed = true;
        continue;
      }
    }

    deduped.push(message);
    if (message.role === 'assistant') {
      currentTurnAssistants.push(message);
    }
  }

  return changed ? deduped : messages;
}

// ============================================================================
// Export all pure functions
// ============================================================================

export {
  isInternalMessage,
  isToolResultRole,
  getMessageText,
  isPreCompactionMemoryFlushPrompt,
  extractTextFromContent,
  extractMediaRefs,
  extractMediaDirectiveRefs,
  extractRawFilePaths,
  makeAttachedFile,
  cloneAttachedFiles,
  normalizeToolName,
  normalizeToolStatus,
  parseDurationMs,
  buildMessageContentKey,
  getComparableMessageText,
  normalizeAssistantStreamText,
  isAssistantDeltaSnapshotMessage,
  isInternalAssistantControlMessage,
  isToolOnlyMessage,
  hasNonToolAssistantContent,
  hasToolInteractionContent,
  isToolUseStopReason,
  isSettledFinalAssistantMessage,
  messageExistsByIdentityOrText,
};

/** Metadata for locally-attached files (not from Gateway) */
export interface AttachedFileMeta {
  fileName: string;
  mimeType: string;
  fileSize: number;
  preview: string | null;
  filePath?: string;
}

/** Raw message from OpenClaw chat.history */
export interface RawMessage {
  role: 'user' | 'assistant' | 'system' | 'toolresult' | 'tool_result';
  content: unknown; // string | ContentBlock[]
  timestamp?: number;
  id?: string;
  provider?: string;
  model?: string;
  api?: string;
  modelRef?: string;
  stopReason?: string;
  stop_reason?: string;
  errorMessage?: string;
  usage?: unknown;
  toolCallId?: string;
  toolName?: string;
  MediaPath?: string;
  MediaPaths?: string[];
  MediaType?: string;
  MediaTypes?: string[];
  details?: unknown;
  isError?: boolean;
  /** Local-only: file metadata for user-uploaded attachments (not sent to/from Gateway) */
  _attachedFiles?: AttachedFileMeta[];
  /** Local-only: original assistant text leaked reasoning before ending in an internal control token. */
  _assistantControlFromLeakedReasoning?: 'HEARTBEAT_OK' | 'NO_REPLY';
}

/** Content block inside a message */
export interface ContentBlock {
  type: 'text' | 'image' | 'thinking' | 'tool_use' | 'tool_result' | 'toolCall' | 'toolResult';
  text?: string;
  thinking?: string;
  status?: 'running' | 'retrying' | 'completed' | 'error';
  durationMs?: number;
  source?: { type: string; media_type?: string; data?: string; url?: string };
  /** Flat image format from Gateway tool results (no source wrapper) */
  data?: string;
  mimeType?: string;
  id?: string;
  name?: string;
  input?: unknown;
  arguments?: unknown;
  content?: unknown;
}

/** Session from sessions.list */
export interface ChatSession {
  key: string;
  label?: string;
  displayName?: string;
  thinkingLevel?: string;
  modelProvider?: string;
  model?: string;
  updatedAt?: number;
  pinned?: boolean;
  pinOrder?: number;
  archived?: boolean;
  archivedAt?: number;
  createdAt?: number;
  sessionId?: string;
}

export interface ChatMessageDispatchOptions {
  sessionKey?: string;
  modelRef?: string | null;
  persistModelRefBeforeSend?: boolean;
}

export interface ToolStatus {
  id?: string;
  toolCallId?: string;
  name: string;
  status: 'running' | 'retrying' | 'completed' | 'error';
  durationMs?: number;
  summary?: string;
  failureMessage?: string;
  retries?: number;
  updatedAt: number;
}

export interface QueuedChatMessage {
  id: string;
  text: string;
  attachments?: Array<{
    fileName: string;
    mimeType: string;
    fileSize: number;
    stagedPath: string;
    preview: string | null;
  }>;
  targetAgentId?: string | null;
  sessionKey: string;
  modelRef?: string | null;
  persistModelRefBeforeSend?: boolean;
  queuedAt: number;
}

export interface ComposerFileAttachment {
  id: string;
  fileName: string;
  mimeType: string;
  fileSize: number;
  dedupeKey?: string;
  stagedPath: string;
  preview: string | null;
  status: 'staging' | 'ready' | 'error';
  error?: string;
}

export interface ChatComposerDraft {
  text: string;
  attachments: ComposerFileAttachment[];
  targetAgentId: string | null;
}

export type ChatComposerDraftUpdate =
  | ChatComposerDraft
  | null
  | ((draft: ChatComposerDraft) => ChatComposerDraft | null);

export type ChatSendStage =
  | 'sending_to_gateway'
  | 'awaiting_runtime'
  | 'running'
  | 'finalizing';

export interface ChatSessionNotice {
  message: string;
  tone: 'info' | 'warning';
}

export interface HistoryPageResult {
  messages: RawMessage[];
  thinkingLevel: string | null;
  cursor: string | null;
  hasMore: boolean;
}

export interface ActiveTurnBuffer {
  historyMessages: RawMessage[];
  userMessage: RawMessage | null;
  assistantMessages: RawMessage[];
  processMessages: RawMessage[];
  latestPersistedAssistant: RawMessage | null;
  persistedFinalMessage: RawMessage | null;
  streamingDisplayMessage: RawMessage | null;
  processStreamingMessage: RawMessage | null;
  finalStreamingMessage: RawMessage | null;
  startedAtMs: number | null;
  hasAnyStreamContent: boolean;
  isStreamingDuplicateOfPersistedAssistant: boolean;
}

export interface SessionRuntimeState {
  sending: boolean;
  activeRunId: string | null;
  streamingText: string;
  streamingMessage: unknown | null;
  streamingTools: ToolStatus[];
  sendStage: ChatSendStage | null;
  pendingFinal: boolean;
  lastUserMessageAt: number | null;
  pendingToolImages: AttachedFileMeta[];
  activeTurnBuffer?: ActiveTurnBuffer;
  error: string | null;
  sessionNotice: ChatSessionNotice | null;
}

export interface ChatState {
  // Messages
  messages: RawMessage[];
  loading: boolean;
  error: string | null;
  sessionNotice: ChatSessionNotice | null;

  // History pagination
  historyCursor: string | null;
  hasMoreHistory: boolean;
  loadingMoreHistory: boolean;

  // Streaming
  sending: boolean;
  activeRunId: string | null;
  streamingText: string;
  streamingMessage: unknown | null;
  streamingTools: ToolStatus[];
  sendStage: ChatSendStage | null;
  pendingFinal: boolean;
  lastUserMessageAt: number | null;
  /** Images collected from tool results, attached to the next assistant message */
  pendingToolImages: AttachedFileMeta[];
  activeTurnBuffer?: ActiveTurnBuffer;

  // Sessions
  sessions: ChatSession[];
  currentSessionKey: string;
  currentAgentId: string;
  sessionModels: Record<string, string>;
  composerDrafts: Record<string, ChatComposerDraft>;
  /** First user message text per session key, used as display label */
  sessionLabels: Record<string, string>;
  /** Last message timestamp (ms) per session key, used for sorting */
  sessionLastActivity: Record<string, number>;
  /** Session-scoped runtime state backing multi-session concurrent runs */
  sessionRuntimeState?: Record<string, SessionRuntimeState>;
  /** Best-effort binding for runtime events that only carry runId */
  runSessionIndex?: Record<string, string>;
  /** Sidebar-only running state for sessions that still have work in flight */
  sessionRunningState?: Record<string, boolean>;
  queuedMessages: Record<string, QueuedChatMessage[]>;

  // Thinking
  showThinking: boolean;
  thinkingLevel: string | null;

  // Actions
  loadSessions: (options?: { lite?: boolean }) => Promise<void>;
  switchSession: (key: string) => void;
  newSession: (agentId?: string | null) => string;
  renameSession: (key: string, label: string) => Promise<void>;
  toggleSessionPin: (key: string) => Promise<void>;
  archiveSession: (key: string) => Promise<void>;
  restoreSession: (key: string) => Promise<void>;
  deleteSession: (key: string) => Promise<void>;
  purgeAgentSessions: (agentId: string) => void;
  cleanupEmptySession: () => void;
  loadHistory: (quiet?: boolean, options?: { loadMore?: boolean }) => Promise<void>;
  sendMessage: (
    text: string,
    attachments?: Array<{
      fileName: string;
      mimeType: string;
      fileSize: number;
      stagedPath: string;
      preview: string | null;
    }>,
    targetAgentId?: string | null,
    options?: ChatMessageDispatchOptions,
  ) => Promise<void>;
  abortRun: () => Promise<void>;
  handleChatEvent: (event: Record<string, unknown>) => void;
  handleChatEvents: (events: Array<Record<string, unknown>>) => void;
  toggleThinking: () => void;
  refresh: () => Promise<void>;
  clearError: () => void;
  clearSessionFeedback: () => void;
  setComposerDraft: (sessionKey: string, draft: ChatComposerDraftUpdate) => void;
  clearComposerDraft: (sessionKey?: string) => void;
  queueOfflineMessage: (
    text: string,
    attachments?: Array<{
      fileName: string;
      mimeType: string;
      fileSize: number;
      stagedPath: string;
      preview: string | null;
    }>,
    targetAgentId?: string | null,
    options?: ChatMessageDispatchOptions,
  ) => void;
  flushQueuedMessage: (sessionKey?: string, queuedId?: string) => Promise<void>;
  clearQueuedMessage: (sessionKey?: string, queuedId?: string) => void;
}

export const DEFAULT_CANONICAL_PREFIX = 'agent:main';
export const DEFAULT_SESSION_KEY = `${DEFAULT_CANONICAL_PREFIX}:main`;

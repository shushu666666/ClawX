export const CHAT_BOTTOM_OFFSET_PX = 0;
export const ACTIVE_TURN_AUTO_SCROLL_DURATION_MS = 500;
export const ACTIVE_TURN_AUTO_SCROLL_TARGET_DEBOUNCE_MS = 150;
export const ACTIVE_TURN_PROGRAMMATIC_SCROLL_GUARD_MS = 80;
export const ACTIVE_TURN_NEAR_BOTTOM_THRESHOLD_PX = 48;
export const DETACHED_USER_SCROLL_CAPTURE_MS = 450;
export const SESSION_ENTRY_BOTTOM_STABILIZE_MS = 400;
export const SESSION_ENTRY_BOTTOM_MAX_STABILIZE_MS = 1_500;
export const SCROLL_TOP_LOCKED_ANCHOR_TYPES = new Set(['active-turn', 'streaming-final', 'activity', 'typing']);
const SCROLL_INTENT_KEYBOARD_CODES = new Set(['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', 'Space']);
const SCROLL_INTENT_KEYBOARD_KEYS = new Set(['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' ', 'Spacebar']);

export type ActiveTurnAutoScrollMode = 'idle' | 'follow-bottom';
export type ChatScrollMode = 'following' | 'detached' | 'session-entering';
export type ChatScrollEventType = 'follow' | 'detach' | 'session-entry' | 'session-entry-complete' | 'session-reset';
export type ChatScrollEventReason =
  | 'initial-mount'
  | 'session-switch'
  | 'session-reset'
  | 'session-entry-complete'
  | 'session-entry-interrupted'
  | 'local-send'
  | 'jump-to-latest'
  | 'user-intent';

export type ChatScrollEvent = {
  type: ChatScrollEventType;
  reason: ChatScrollEventReason;
  at: number;
};

export type ChatScrollState = {
  mode: ChatScrollMode;
  lastEvent: ChatScrollEventType;
  lastReason: ChatScrollEventReason;
  changedAt: number;
  version: number;
};

export type DetachedViewportAnchor = {
  anchorType: 'item' | 'block';
  key: string;
  itemType: string | null;
  blockType: string | null;
  offsetTop: number;
  scrollTop: number;
};

export type ChatScrollDebugEvent = {
  at: number;
  type: string;
  mode: ChatScrollMode;
  detail?: Record<string, string | number | boolean | null>;
};

export type ChatScrollDebugSnapshot = {
  activeTurnAutoScrollMode: ActiveTurnAutoScrollMode;
  activeTurnScrollKey: string | null;
  anchor: DetachedViewportAnchor | null;
  detachedScrollTop: number | null;
  distanceFromBottom: number | null;
  hasDetachedNewContent: boolean;
  isAtBottom: boolean;
  mode: ChatScrollMode;
  pendingSessionEntry: boolean;
  programmaticGuardRemainingMs: number;
  sending: boolean;
  sessionKey: string;
  stateVersion: number;
};

export type ChatScrollDebugApi = {
  clearEvents: () => void;
  getEvents: () => ChatScrollDebugEvent[];
  getSnapshot: () => ChatScrollDebugSnapshot;
};

export type ChatScrollTopTarget = number | (() => number | null);

export type ApplyScrollTopToOptions = {
  debounceMs?: number;
  easingDurationMs?: number;
  guardMs?: number | null;
  minDeltaPx?: number;
  onWrite?: () => void;
};

export type ScrollTopAnimationState = {
  durationMs: number;
  guardMs: number | null | undefined;
  minDeltaPx: number;
  onWrite?: () => void;
  startedAt: number;
  startTop: number;
  target: ChatScrollTopTarget;
  targetTop: number;
};

declare global {
  interface Window {
    __CLAWX_CHAT_SCROLL_DEBUG__?: ChatScrollDebugApi;
  }
}

export type UseChatScrollControllerParams = {
  activeTurnScrollKey: string | null;
  chatListItemCount: number;
  currentSessionKey: string;
  isEmpty: boolean;
  latestTranscriptActivitySignature: string;
  loading: boolean;
  sending: boolean;
  showSessionLoadingState: boolean;
};

export type ComposerShellPadding = {
  left: number;
  right: number;
};

export const INITIAL_CHAT_SCROLL_STATE: ChatScrollState = {
  mode: 'following',
  lastEvent: 'follow',
  lastReason: 'initial-mount',
  changedAt: 0,
  version: 0,
};

export const CHAT_SCROLL_TRANSITION_TABLE: Record<ChatScrollMode, Record<ChatScrollEventType, ChatScrollMode>> = {
  following: {
    detach: 'detached',
    follow: 'following',
    'session-entry': 'session-entering',
    'session-entry-complete': 'following',
    'session-reset': 'following',
  },
  detached: {
    detach: 'detached',
    follow: 'following',
    'session-entry': 'session-entering',
    'session-entry-complete': 'detached',
    'session-reset': 'following',
  },
  'session-entering': {
    detach: 'detached',
    follow: 'following',
    'session-entry': 'session-entering',
    'session-entry-complete': 'following',
    'session-reset': 'following',
  },
};

export function reduceChatScrollState(state: ChatScrollState, event: ChatScrollEvent): ChatScrollState {
  const nextMode = CHAT_SCROLL_TRANSITION_TABLE[state.mode][event.type];
  if (state.mode === nextMode && state.lastEvent === event.type && state.lastReason === event.reason) {
    return state;
  }

  return {
    mode: nextMode,
    lastEvent: event.type,
    lastReason: event.reason,
    changedAt: event.at,
    version: state.version + 1,
  };
}

export function hashDebugValue(value: string): string {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return `h:${(hash >>> 0).toString(36)}`;
}

export function sanitizeDebugAnchor(anchor: DetachedViewportAnchor | null): DetachedViewportAnchor | null {
  if (!anchor) return null;
  return {
    ...anchor,
    key: hashDebugValue(anchor.key),
  };
}

export function easeOutCubic(progress: number): number {
  return 1 - ((1 - progress) ** 3);
}

export function getPinnedBottomScrollTop(scrollElement: HTMLElement): number {
  return Math.max(0, scrollElement.scrollHeight - scrollElement.clientHeight - CHAT_BOTTOM_OFFSET_PX);
}

export function isScrollIntentKeyboardEvent(event: Pick<KeyboardEvent, 'code' | 'key'>): boolean {
  return SCROLL_INTENT_KEYBOARD_CODES.has(event.code) || SCROLL_INTENT_KEYBOARD_KEYS.has(event.key);
}

export function isPrimaryPointerIntent(event: Pick<PointerEvent, 'button' | 'pointerType'>): boolean {
  return event.pointerType !== 'mouse' || event.button === 0;
}

/* eslint-disable react-hooks/set-state-in-effect -- This controller bridges scroll DOM measurements into React state. */
import { useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState } from 'react';
import type { VirtuosoHandle } from 'react-virtuoso';

import {
  ACTIVE_TURN_AUTO_SCROLL_DURATION_MS,
  ACTIVE_TURN_NEAR_BOTTOM_THRESHOLD_PX,
  ACTIVE_TURN_PROGRAMMATIC_SCROLL_GUARD_MS,
  SESSION_ENTRY_BOTTOM_MAX_STABILIZE_MS,
  SESSION_ENTRY_BOTTOM_STABILIZE_MS,
  getPinnedBottomScrollTop,
  hashDebugValue,
  INITIAL_CHAT_SCROLL_STATE,
  reduceChatScrollState,
  sanitizeDebugAnchor,
} from './chat-scroll-types';
import type {
  ChatScrollDebugApi,
  ChatScrollDebugEvent,
  ChatScrollDebugSnapshot,
  ChatScrollEvent,
  ChatScrollEventReason,
  ChatScrollEventType,
  UseChatScrollControllerParams,
} from './chat-scroll-types';
import {
  useActiveTurnAutoScrollMegaEffect,
  useActiveTurnAutoScrollModeEffect,
  useActiveTurnAutoScrollModel,
  useActiveTurnUserScrollIntentEffect,
} from './useActiveTurnAutoScroll';
import { useChatContentColumnLayout } from './useChatContentColumnLayout';
import { useDetachedViewportAnchor } from './useDetachedViewportAnchor';
import { useScrollTopAnimation } from './useScrollTopAnimation';

export function useChatScrollController({
  activeTurnScrollKey,
  chatListItemCount,
  currentSessionKey,
  isEmpty,
  latestTranscriptActivitySignature,
  loading,
  sending,
  showSessionLoadingState,
}: UseChatScrollControllerParams) {
  const [scrollState, dispatchScrollState] = useReducer(reduceChatScrollState, INITIAL_CHAT_SCROLL_STATE);
  const scrollStateRef = useRef(scrollState);
  const debugEventsRef = useRef<ChatScrollDebugEvent[]>([]);
  const chatListRef = useRef<VirtuosoHandle | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const pendingSessionEntryBottomRef = useRef(false);
  const pendingSessionEntryUserInterruptedRef = useRef(false);
  const pendingSessionEntryStartedAtRef = useRef<number | null>(null);
  const previousSessionKeyRef = useRef(currentSessionKey);
  const hasMountedSessionRef = useRef(false);
  const latestTranscriptActivitySignatureRef = useRef<string | null>(null);
  const pendingSessionEntryPositionedAtRef = useRef<number | null>(null);
  const isAtBottomRef = useRef(true);
  const jumpToLatestFrameRef = useRef<number | null>(null);
  const jumpToLatestInnerFrameRef = useRef<number | null>(null);
  const [isAtBottom, setIsAtBottom] = useState(true);
  const [scrollContainerNode, setScrollContainerNodeState] = useState<HTMLDivElement | null>(null);
  const {
    composerShellPadding,
    contentColumnHorizontalOffsetPx,
  } = useChatContentColumnLayout({
    chatListItemCount,
    currentSessionKey,
    loading,
    scrollContainerNode,
    sending,
  });

  useLayoutEffect(() => {
    scrollStateRef.current = scrollState;
  }, [scrollState]);

  const appendDebugEvent = useCallback((event: Omit<ChatScrollDebugEvent, 'at' | 'mode'>) => {
    const nextEvent: ChatScrollDebugEvent = {
      ...event,
      at: performance.now(),
      mode: scrollStateRef.current.mode,
    };
    debugEventsRef.current = [...debugEventsRef.current.slice(-79), nextEvent];
  }, []);
  const isFollowingLatest = useCallback(() => scrollStateRef.current.mode !== 'detached', []);
  const dispatchScrollModeEvent = useCallback((
    type: ChatScrollEventType,
    reason: ChatScrollEventReason,
  ) => {
    const event: ChatScrollEvent = {
      type,
      reason,
      at: performance.now(),
    };
    const nextState = reduceChatScrollState(scrollStateRef.current, event);
    scrollStateRef.current = nextState;
    appendDebugEvent({
      type: 'transition',
      detail: {
        event: type,
        nextMode: nextState.mode,
        reason,
      },
    });
    dispatchScrollState(event);
  }, [appendDebugEvent]);

  const {
    applyScrollTopTo,
    cancelScrollTopTransition,
    markProgrammaticScroll,
    bottomStateProgrammaticGuardUntilRef,
  } = useScrollTopAnimation(scrollContainerRef);

  const {
    detachedViewportAnchorRef,
    detachedViewportScrollTopRef,
    captureSemanticAnchor,
    captureDetachedViewport,
    restoreDetachedViewport,
    clearDetachedViewport,
    hasDetachedNewContent,
    setHasDetachedNewContent,
    userScrollIntentUntilRef,
    detachedViewportRefreshUntilRef,
    detachedViewportSignatureRef,
  } = useDetachedViewportAnchor({
    scrollContainerRef,
    applyScrollTopTo,
    appendDebugEvent,
    sending,
  });

  const setScrollContainerNode = useCallback((node: HTMLDivElement | null) => {
    scrollContainerRef.current = node;
    setScrollContainerNodeState((current) => (current === node ? current : node));
  }, []);
  const beginPendingSessionEntryBottom = useCallback(() => {
    dispatchScrollModeEvent('session-entry', 'session-switch');
    clearDetachedViewport();
    pendingSessionEntryBottomRef.current = true;
    pendingSessionEntryUserInterruptedRef.current = false;
    pendingSessionEntryPositionedAtRef.current = null;
    pendingSessionEntryStartedAtRef.current = performance.now();
  }, [clearDetachedViewport, dispatchScrollModeEvent]);
  const cancelPendingSessionEntryBottom = useCallback((interrupted = false) => {
    pendingSessionEntryBottomRef.current = false;
    pendingSessionEntryUserInterruptedRef.current = interrupted;
    pendingSessionEntryPositionedAtRef.current = null;
    pendingSessionEntryStartedAtRef.current = null;
    if (interrupted) {
      dispatchScrollModeEvent('detach', 'session-entry-interrupted');
      return;
    }
    if (scrollStateRef.current.mode === 'session-entering') {
      dispatchScrollModeEvent('session-entry-complete', 'session-entry-complete');
    }
  }, [dispatchScrollModeEvent]);
  const resumeFollowingLatest = useCallback((reason: ChatScrollEventReason = 'local-send') => {
    dispatchScrollModeEvent('follow', reason);
    clearDetachedViewport();
  }, [clearDetachedViewport, dispatchScrollModeEvent]);
  const pauseFollowingLatest = useCallback(() => {
    dispatchScrollModeEvent('detach', 'user-intent');
    captureDetachedViewport();
  }, [captureDetachedViewport, dispatchScrollModeEvent]);

  const {
    activeTurnAutoScrollModeRef,
    suppressedAutoFollowTurnKeyRef,
    pendingLocalSendFollowBottomRef,
    activeTurnTrackedTurnKeyRef,
    activeTurnAutoScrollTargetRef,
    handleActiveTurnUserInterrupt,
    activeTurnUserInterruptVersion,
    setActiveTurnUserInterruptVersion,
  } = useActiveTurnAutoScrollModel({
    activeTurnScrollKey,
    cancelScrollTopTransition,
    pauseFollowingLatest,
  });

  const scrollListToLatest = useCallback((behavior: 'auto' | 'smooth' = 'auto') => {
    chatListRef.current?.scrollToIndex?.({
      index: Math.max(chatListItemCount - 1, 0),
      align: 'end',
      behavior,
    });
  }, [chatListItemCount]);
  const getDistanceFromBottom = useCallback(() => {
    const scrollElement = scrollContainerRef.current;
    if (!scrollElement) return null;
    return scrollElement.scrollHeight - scrollElement.clientHeight - scrollElement.scrollTop;
  }, []);
  const syncBottomState = useCallback((distanceOverride?: number | null) => {
    const distanceFromBottom = distanceOverride ?? getDistanceFromBottom();
    const nextAtBottom = distanceFromBottom == null
      || distanceFromBottom <= ACTIVE_TURN_NEAR_BOTTOM_THRESHOLD_PX;
    isAtBottomRef.current = nextAtBottom;
    setIsAtBottom((current) => (current === nextAtBottom ? current : nextAtBottom));
    if (nextAtBottom) {
      setHasDetachedNewContent(false);
    }
    return nextAtBottom;
  }, [getDistanceFromBottom, setHasDetachedNewContent]);
  const isScrollNearBottom = useCallback(() => {
    const distanceFromBottom = getDistanceFromBottom();
    return distanceFromBottom != null && distanceFromBottom <= ACTIVE_TURN_NEAR_BOTTOM_THRESHOLD_PX;
  }, [getDistanceFromBottom]);
  const pinScrollToBottom = useCallback((guardMs = ACTIVE_TURN_PROGRAMMATIC_SCROLL_GUARD_MS) => {
    const scrollElement = scrollContainerRef.current;
    if (!scrollElement) return null;
    const nextScrollTop = getPinnedBottomScrollTop(scrollElement);
    const appliedScrollTop = applyScrollTopTo(nextScrollTop, { guardMs });
    syncBottomState(0);
    return appliedScrollTop;
  }, [applyScrollTopTo, syncBottomState]);

  const resumeFollowingFromUserBottom = useCallback(() => {
    suppressedAutoFollowTurnKeyRef.current = null;
    resumeFollowingLatest('user-intent');
    pinScrollToBottom(ACTIVE_TURN_AUTO_SCROLL_DURATION_MS + 240);

    if (sending && activeTurnScrollKey) {
      activeTurnTrackedTurnKeyRef.current = activeTurnScrollKey;
      activeTurnAutoScrollModeRef.current = 'follow-bottom';
      setActiveTurnUserInterruptVersion((value) => value + 1);
    }
  }, [activeTurnScrollKey, activeTurnAutoScrollModeRef, activeTurnTrackedTurnKeyRef, pinScrollToBottom, resumeFollowingLatest, sending, setActiveTurnUserInterruptVersion, suppressedAutoFollowTurnKeyRef]);
  const shouldPinFollowingBottom = useCallback((allowActiveTurn = false, allowSessionEntry = false) => (
    isFollowingLatest()
    && isAtBottomRef.current
    && (allowSessionEntry || !pendingSessionEntryBottomRef.current)
    && (allowActiveTurn || !(sending && activeTurnScrollKey))
  ), [activeTurnScrollKey, isFollowingLatest, sending]);
  const getDebugSnapshot = useCallback((): ChatScrollDebugSnapshot => {
    const anchor = detachedViewportAnchorRef.current;
    return {
      activeTurnAutoScrollMode: activeTurnAutoScrollModeRef.current,
      activeTurnScrollKey: activeTurnScrollKey ? hashDebugValue(activeTurnScrollKey) : null,
      anchor: sanitizeDebugAnchor(anchor),
      detachedScrollTop: detachedViewportScrollTopRef.current,
      distanceFromBottom: getDistanceFromBottom(),
      hasDetachedNewContent,
      isAtBottom,
      mode: scrollStateRef.current.mode,
      pendingSessionEntry: pendingSessionEntryBottomRef.current,
      programmaticGuardRemainingMs: Math.max(0, bottomStateProgrammaticGuardUntilRef.current - performance.now()),
      sending,
      sessionKey: currentSessionKey,
      stateVersion: scrollStateRef.current.version,
    };
  }, [
    activeTurnScrollKey,
    activeTurnAutoScrollModeRef,
    bottomStateProgrammaticGuardUntilRef,
    currentSessionKey,
    detachedViewportAnchorRef,
    detachedViewportScrollTopRef,
    getDistanceFromBottom,
    hasDetachedNewContent,
    isAtBottom,
    sending,
  ]);

  useEffect(() => {
    const debugApi: ChatScrollDebugApi = {
      clearEvents: () => {
        debugEventsRef.current = [];
      },
      getEvents: () => [...debugEventsRef.current],
      getSnapshot: getDebugSnapshot,
    };
    window.__CLAWX_CHAT_SCROLL_DEBUG__ = debugApi;
    return () => {
      if (window.__CLAWX_CHAT_SCROLL_DEBUG__ === debugApi) {
        delete window.__CLAWX_CHAT_SCROLL_DEBUG__;
      }
    };
  }, [getDebugSnapshot]);

  useEffect(() => {
    const scrollElement = scrollContainerNode;
    if (!scrollElement) return;

    const interruptPendingEntry = () => {
      if (!pendingSessionEntryBottomRef.current) return;
      cancelPendingSessionEntryBottom(true);
    };
    const handleKeyboardInterrupt = (event: KeyboardEvent) => {
      if (!['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', 'Space'].includes(event.code)) return;
      interruptPendingEntry();
    };

    scrollElement.addEventListener('pointerdown', interruptPendingEntry, { passive: true });
    scrollElement.addEventListener('wheel', interruptPendingEntry, { passive: true });
    scrollElement.addEventListener('touchmove', interruptPendingEntry, { passive: true });
    scrollElement.addEventListener('keydown', handleKeyboardInterrupt);

    return () => {
      scrollElement.removeEventListener('pointerdown', interruptPendingEntry);
      scrollElement.removeEventListener('wheel', interruptPendingEntry);
      scrollElement.removeEventListener('touchmove', interruptPendingEntry);
      scrollElement.removeEventListener('keydown', handleKeyboardInterrupt);
    };
  }, [cancelPendingSessionEntryBottom, scrollContainerNode]);

  useEffect(() => {
    latestTranscriptActivitySignatureRef.current = null;
    detachedViewportSignatureRef.current = null;
    cancelPendingSessionEntryBottom();
    dispatchScrollModeEvent('session-reset', 'session-reset');
    clearDetachedViewport();
    isAtBottomRef.current = true;
    setIsAtBottom(true);
  }, [cancelPendingSessionEntryBottom, clearDetachedViewport, currentSessionKey, dispatchScrollModeEvent, detachedViewportSignatureRef]);

  useLayoutEffect(() => {
    syncBottomState();
  }, [scrollContainerNode, syncBottomState]);

  useEffect(() => {
    const scrollElement = scrollContainerNode;
    if (!scrollElement) return;

    let frameId = 0;
    let resizeObserver: ResizeObserver | null = null;

    const scheduleSync = (refreshDetachedViewport = false, preserveFollowingBottom = false) => {
      cancelAnimationFrame(frameId);
      frameId = requestAnimationFrame(() => {
        const now = performance.now();
        if (
          preserveFollowingBottom
          && shouldPinFollowingBottom(false, true)
        ) {
          pinScrollToBottom();
          return;
        }
        if (
          isFollowingLatest()
          && now < bottomStateProgrammaticGuardUntilRef.current
          && isAtBottomRef.current
        ) {
          syncBottomState(0);
          return;
        }
        const nextAtBottom = syncBottomState();
        if (
          !isFollowingLatest()
          && now >= bottomStateProgrammaticGuardUntilRef.current
          && refreshDetachedViewport
        ) {
          if (nextAtBottom) {
            resumeFollowingFromUserBottom();
            return;
          }
          if (now > detachedViewportRefreshUntilRef.current) {
            return;
          }
          captureSemanticAnchor();
          detachedViewportScrollTopRef.current = scrollElement.scrollTop;
        }
      });
    };
    const handleScroll = () => {
      scheduleSync(true);
    };

    scrollElement.addEventListener('scroll', handleScroll, { passive: true });
    scheduleSync(false);

    if (typeof ResizeObserver === 'function') {
      resizeObserver = new ResizeObserver((entries) => {
        const observedTranscriptResize = entries.length === 0 || entries.some((entry) => (
          entry.target === scrollElement
          || (entry.target instanceof HTMLElement && entry.target.dataset.testid === 'chat-content-column')
        ));
        if (observedTranscriptResize && shouldPinFollowingBottom(false, true)) {
          pinScrollToBottom();
          return;
        }
        scheduleSync(false, observedTranscriptResize);
      });
      resizeObserver.observe(scrollElement);
      const contentColumn = scrollElement.querySelector<HTMLElement>('[data-testid="chat-content-column"]');
      if (contentColumn) {
        resizeObserver.observe(contentColumn);
      }
    }

    return () => {
      cancelAnimationFrame(frameId);
      scrollElement.removeEventListener('scroll', handleScroll);
      resizeObserver?.disconnect();
    };
  }, [
    activeTurnScrollKey,
    bottomStateProgrammaticGuardUntilRef,
    captureSemanticAnchor,
    currentSessionKey,
    detachedViewportRefreshUntilRef,
    detachedViewportScrollTopRef,
    isFollowingLatest,
    pinScrollToBottom,
    resumeFollowingFromUserBottom,
    scrollContainerNode,
    sending,
    shouldPinFollowingBottom,
    syncBottomState,
  ]);

  useLayoutEffect(() => {
    if (!pendingSessionEntryBottomRef.current) return;
    if (pendingSessionEntryUserInterruptedRef.current) {
      cancelPendingSessionEntryBottom();
      return;
    }
    if (sending && activeTurnScrollKey) {
      const shouldKeepFollowing = isScrollNearBottom();
      pendingLocalSendFollowBottomRef.current = shouldKeepFollowing;
      cancelPendingSessionEntryBottom(!shouldKeepFollowing);
      return;
    }
    if (loading || chatListItemCount === 0) return;

    let frame1 = 0;
    let frame2 = 0;
    let settleTimer: ReturnType<typeof setTimeout> | null = null;
    let resizeObserver: ResizeObserver | null = null;
    let lastResizePinAt = 0;
    let lastResizePinSize = '';

    const cancelFrames = () => {
      cancelAnimationFrame(frame1);
      cancelAnimationFrame(frame2);
    };
    const completeSessionEntryBottom = () => {
      cancelPendingSessionEntryBottom();
      cancelFrames();
      if (settleTimer != null) {
        clearTimeout(settleTimer);
        settleTimer = null;
      }
      resizeObserver?.disconnect();
      resizeObserver = null;
    };
    const scheduleCompletion = () => {
      if (settleTimer != null) {
        clearTimeout(settleTimer);
      }
      const positionedAt = pendingSessionEntryPositionedAtRef.current ?? performance.now();
      pendingSessionEntryPositionedAtRef.current = positionedAt;
      const startedAt = pendingSessionEntryStartedAtRef.current ?? positionedAt;
      const stableRemainingMs = Math.max(0, SESSION_ENTRY_BOTTOM_STABILIZE_MS - (performance.now() - positionedAt));
      const maxRemainingMs = Math.max(0, SESSION_ENTRY_BOTTOM_MAX_STABILIZE_MS - (performance.now() - startedAt));
      const remainingMs = Math.min(stableRemainingMs, maxRemainingMs);
      settleTimer = setTimeout(() => {
        completeSessionEntryBottom();
      }, remainingMs);
    };
    const applySessionEntryBottom = () => {
      if (!pendingSessionEntryBottomRef.current) return;
      if (pendingSessionEntryUserInterruptedRef.current) {
        completeSessionEntryBottom();
        return;
      }

      cancelFrames();
      markProgrammaticScroll(SESSION_ENTRY_BOTTOM_STABILIZE_MS + ACTIVE_TURN_PROGRAMMATIC_SCROLL_GUARD_MS);
      frame1 = requestAnimationFrame(() => {
        frame2 = requestAnimationFrame(() => {
          if (!pendingSessionEntryBottomRef.current) return;
          if (pendingSessionEntryUserInterruptedRef.current) {
            completeSessionEntryBottom();
            return;
          }
          pinScrollToBottom();
        });
      });
      pendingSessionEntryPositionedAtRef.current = performance.now();
      scheduleCompletion();
    };

    applySessionEntryBottom();
    const scrollElement = scrollContainerRef.current;
    if (scrollElement && typeof ResizeObserver === 'function') {
      resizeObserver = new ResizeObserver((entries) => {
        if (!pendingSessionEntryBottomRef.current || pendingSessionEntryUserInterruptedRef.current) return;
        const observedTranscriptResize = entries.length === 0 || entries.some((entry) => (
          entry.target === scrollElement
          || (entry.target instanceof HTMLElement && entry.target.dataset.testid === 'chat-content-column')
        ));
        if (!observedTranscriptResize) return;
        const now = performance.now();
        const sizeSignature = `${scrollElement.scrollHeight}:${scrollElement.clientHeight}`;
        if (
          sizeSignature === lastResizePinSize
          && now - lastResizePinAt < ACTIVE_TURN_PROGRAMMATIC_SCROLL_GUARD_MS
        ) {
          return;
        }
        lastResizePinAt = now;
        lastResizePinSize = sizeSignature;
        applySessionEntryBottom();
      });
      resizeObserver.observe(scrollElement);
      const contentColumn = scrollElement.querySelector<HTMLElement>('[data-testid="chat-content-column"]');
      if (contentColumn) {
        resizeObserver.observe(contentColumn);
      }
    }

    return () => {
      cancelFrames();
      if (settleTimer != null) {
        clearTimeout(settleTimer);
      }
      resizeObserver?.disconnect();
    };
  }, [
    activeTurnScrollKey,
    cancelPendingSessionEntryBottom,
    chatListItemCount,
    isScrollNearBottom,
    loading,
    markProgrammaticScroll,
    pendingLocalSendFollowBottomRef,
    pinScrollToBottom,
    sending,
    scrollState.version,
    syncBottomState,
  ]);

  useLayoutEffect(() => {
    if (showSessionLoadingState || isEmpty || !scrollContainerRef.current) return;
    if (pendingSessionEntryBottomRef.current) return;
    if (sending && activeTurnScrollKey) return;
    if (!isFollowingLatest()) return;
    if (!isAtBottomRef.current) return;

    let frameId = 0;
    frameId = requestAnimationFrame(() => {
      if (performance.now() < bottomStateProgrammaticGuardUntilRef.current) {
        syncBottomState();
        return;
      }
      pinScrollToBottom();
    });

    return () => {
      cancelAnimationFrame(frameId);
    };
  }, [
    activeTurnScrollKey,
    isEmpty,
    isFollowingLatest,
    latestTranscriptActivitySignature,
    pinScrollToBottom,
    sending,
    showSessionLoadingState,
    syncBottomState,
  ]);

  useLayoutEffect(() => {
    const previousSignature = detachedViewportSignatureRef.current;
    detachedViewportSignatureRef.current = latestTranscriptActivitySignature;

    if (previousSignature == null || previousSignature === latestTranscriptActivitySignature) return;
    if (isFollowingLatest()) return;
    if (performance.now() < userScrollIntentUntilRef.current) return;

    if (sending) {
      syncBottomState();
      return;
    }

    const scrollElement = scrollContainerRef.current;
    if (!scrollElement) return;

    restoreDetachedViewport();
    syncBottomState();
  }, [isFollowingLatest, latestTranscriptActivitySignature, restoreDetachedViewport, sending, syncBottomState]);

  useEffect(() => {
    const previousSignature = latestTranscriptActivitySignatureRef.current;
    latestTranscriptActivitySignatureRef.current = latestTranscriptActivitySignature;

    if (previousSignature == null || previousSignature === latestTranscriptActivitySignature) {
      return;
    }

    if (isFollowingLatest() || isScrollNearBottom()) {
      setHasDetachedNewContent(false);
      return;
    }

    setHasDetachedNewContent(true);
  }, [isFollowingLatest, isScrollNearBottom, latestTranscriptActivitySignature, setHasDetachedNewContent]);

  useLayoutEffect(() => {
    if (!pendingLocalSendFollowBottomRef.current) return;
    if (showSessionLoadingState || isEmpty || !scrollContainerRef.current) return;

    isAtBottomRef.current = true;
    setIsAtBottom(true);
    markProgrammaticScroll(ACTIVE_TURN_AUTO_SCROLL_DURATION_MS + 240);

    let frame1 = 0;
    let frame2 = 0;
    frame1 = requestAnimationFrame(() => {
      scrollListToLatest('auto');
      pinScrollToBottom(ACTIVE_TURN_AUTO_SCROLL_DURATION_MS + 240);
      frame2 = requestAnimationFrame(() => {
        pinScrollToBottom(ACTIVE_TURN_AUTO_SCROLL_DURATION_MS + 240);
      });
    });

    return () => {
      cancelAnimationFrame(frame1);
      cancelAnimationFrame(frame2);
    };
  }, [
    isEmpty,
    latestTranscriptActivitySignature,
    markProgrammaticScroll,
    pendingLocalSendFollowBottomRef,
    pinScrollToBottom,
    scrollListToLatest,
    showSessionLoadingState,
  ]);

  useActiveTurnUserScrollIntentEffect({
    scrollContainerNode,
    sending,
    activeTurnScrollKey,
    isFollowingLatest,
    captureDetachedViewport,
    handleActiveTurnUserInterrupt,
    userScrollIntentUntilRef,
    detachedViewportRefreshUntilRef,
  });

  useEffect(() => {
    if (!hasMountedSessionRef.current) {
      hasMountedSessionRef.current = true;
      previousSessionKeyRef.current = currentSessionKey;
      pendingSessionEntryUserInterruptedRef.current = false;
      if (sending && activeTurnScrollKey) {
        pendingLocalSendFollowBottomRef.current = true;
        resumeFollowingLatest('local-send');
      } else {
        beginPendingSessionEntryBottom();
      }
      return;
    }

    if (previousSessionKeyRef.current === currentSessionKey) {
      return;
    }

    previousSessionKeyRef.current = currentSessionKey;
    pendingSessionEntryUserInterruptedRef.current = false;
    if (sending && activeTurnScrollKey) {
      cancelPendingSessionEntryBottom();
      pendingLocalSendFollowBottomRef.current = true;
      resumeFollowingLatest('local-send');
    } else {
      beginPendingSessionEntryBottom();
    }
    activeTurnAutoScrollModeRef.current = 'idle';
    activeTurnTrackedTurnKeyRef.current = null;
    suppressedAutoFollowTurnKeyRef.current = null;
    setActiveTurnUserInterruptVersion((value) => value + 1);
  }, [
    activeTurnScrollKey,
    beginPendingSessionEntryBottom,
    cancelPendingSessionEntryBottom,
    currentSessionKey,
    resumeFollowingLatest,
    sending,
  ]);

  useActiveTurnAutoScrollModeEffect({
    activeTurnScrollKey,
    currentSessionKey,
    sending,
    cancelPendingSessionEntryBottom,
    isFollowingLatest,
    isScrollNearBottom,
    cancelScrollTopTransition,
    suppressedAutoFollowTurnKeyRef,
    pendingLocalSendFollowBottomRef,
    activeTurnTrackedTurnKeyRef,
    activeTurnAutoScrollModeRef,
    activeTurnAutoScrollTargetRef,
    setActiveTurnUserInterruptVersion,
  });

  useActiveTurnAutoScrollMegaEffect({
    activeTurnScrollKey,
    activeTurnUserInterruptVersion,
    sending,
    currentSessionKey,
    scrollContainerRef,
    applyScrollTopTo,
    cancelScrollTopTransition,
    handleActiveTurnUserInterrupt,
    activeTurnAutoScrollModeRef,
    suppressedAutoFollowTurnKeyRef,
    activeTurnAutoScrollTargetRef,
  });

  const prepareForLocalSend = useCallback(() => {
    cancelPendingSessionEntryBottom();
    pendingLocalSendFollowBottomRef.current = true;
    resumeFollowingLatest('local-send');
  }, [cancelPendingSessionEntryBottom, resumeFollowingLatest, pendingLocalSendFollowBottomRef]);

  const handleJumpToLatest = useCallback(() => {
    if (chatListItemCount === 0) return;

    cancelPendingSessionEntryBottom();
    suppressedAutoFollowTurnKeyRef.current = null;
    pendingLocalSendFollowBottomRef.current = true;
    resumeFollowingLatest('jump-to-latest');

    if (sending && activeTurnScrollKey) {
      activeTurnTrackedTurnKeyRef.current = activeTurnScrollKey;
      activeTurnAutoScrollModeRef.current = 'follow-bottom';
      setActiveTurnUserInterruptVersion((value) => value + 1);
    }

    isAtBottomRef.current = true;
    setIsAtBottom(true);
    markProgrammaticScroll(ACTIVE_TURN_AUTO_SCROLL_DURATION_MS + 240);

    scrollListToLatest('smooth');

    if (jumpToLatestFrameRef.current != null) cancelAnimationFrame(jumpToLatestFrameRef.current);
    if (jumpToLatestInnerFrameRef.current != null) cancelAnimationFrame(jumpToLatestInnerFrameRef.current);
    jumpToLatestFrameRef.current = requestAnimationFrame(() => {
      jumpToLatestFrameRef.current = null;
      jumpToLatestInnerFrameRef.current = requestAnimationFrame(() => {
        jumpToLatestInnerFrameRef.current = null;
        pinScrollToBottom();
      });
    });
  }, [
    activeTurnAutoScrollModeRef,
    activeTurnScrollKey,
    activeTurnTrackedTurnKeyRef,
    cancelPendingSessionEntryBottom,
    chatListItemCount,
    markProgrammaticScroll,
    pendingLocalSendFollowBottomRef,
    pinScrollToBottom,
    resumeFollowingLatest,
    scrollListToLatest,
    sending,
    setActiveTurnUserInterruptVersion,
    suppressedAutoFollowTurnKeyRef,
  ]);

  useEffect(() => () => {
    cancelScrollTopTransition();
    if (jumpToLatestFrameRef.current != null) cancelAnimationFrame(jumpToLatestFrameRef.current);
    if (jumpToLatestInnerFrameRef.current != null) cancelAnimationFrame(jumpToLatestInnerFrameRef.current);
  }, [cancelScrollTopTransition]);

  return {
    chatListRef,
    composerShellPadding,
    contentColumnHorizontalOffsetPx,
    disableOverflowAnchor: scrollState.mode !== 'detached',
    handleActiveTurnUserInterrupt,
    handleJumpToLatest,
    hasDetachedNewContent,
    isAtBottom,
    prepareForLocalSend,
    setScrollContainerNode,
  };
}

import type { Dispatch, RefObject, SetStateAction } from 'react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ACTIVE_TURN_AUTO_SCROLL_DURATION_MS,
  ACTIVE_TURN_AUTO_SCROLL_TARGET_DEBOUNCE_MS,
  ACTIVE_TURN_PROGRAMMATIC_SCROLL_GUARD_MS,
  type ActiveTurnAutoScrollMode,
  type ApplyScrollTopToOptions,
  type ChatScrollTopTarget,
  DETACHED_USER_SCROLL_CAPTURE_MS,
  getPinnedBottomScrollTop,
} from './chat-scroll-types';

export type ActiveTurnAutoScrollModel = {
  activeTurnAutoScrollModeRef: RefObject<ActiveTurnAutoScrollMode>;
  suppressedAutoFollowTurnKeyRef: RefObject<string | null>;
  pendingLocalSendFollowBottomRef: RefObject<boolean>;
  activeTurnTrackedTurnKeyRef: RefObject<string | null>;
  activeTurnAutoScrollTargetRef: RefObject<number>;
  handleActiveTurnUserInterrupt: () => void;
  activeTurnUserInterruptVersion: number;
  setActiveTurnUserInterruptVersion: Dispatch<SetStateAction<number>>;
};

/** Refs + interrupt handler only (no effects). Call early in the scroll controller. */
export function useActiveTurnAutoScrollModel(params: {
  activeTurnScrollKey: string | null;
  cancelScrollTopTransition: () => void;
  pauseFollowingLatest: () => void;
}): ActiveTurnAutoScrollModel {
  const { activeTurnScrollKey, cancelScrollTopTransition, pauseFollowingLatest } = params;
  const activeTurnAutoScrollModeRef = useRef<ActiveTurnAutoScrollMode>('idle');
  const activeTurnTrackedTurnKeyRef = useRef<string | null>(null);
  const suppressedAutoFollowTurnKeyRef = useRef<string | null>(null);
  const activeTurnAutoScrollTargetRef = useRef(0);
  const pendingLocalSendFollowBottomRef = useRef(false);
  const [activeTurnUserInterruptVersion, setActiveTurnUserInterruptVersion] = useState(0);

  const handleActiveTurnUserInterrupt = useCallback(() => {
    pendingLocalSendFollowBottomRef.current = false;
    if (activeTurnScrollKey) {
      suppressedAutoFollowTurnKeyRef.current = activeTurnScrollKey;
    }
    pauseFollowingLatest();
    activeTurnAutoScrollModeRef.current = 'idle';
    activeTurnAutoScrollTargetRef.current = 0;
    cancelScrollTopTransition();
    setActiveTurnUserInterruptVersion((value) => value + 1);
  }, [activeTurnScrollKey, cancelScrollTopTransition, pauseFollowingLatest]);

  return {
    activeTurnAutoScrollModeRef,
    suppressedAutoFollowTurnKeyRef,
    pendingLocalSendFollowBottomRef,
    activeTurnTrackedTurnKeyRef,
    activeTurnAutoScrollTargetRef,
    handleActiveTurnUserInterrupt,
    activeTurnUserInterruptVersion,
    setActiveTurnUserInterruptVersion,
  };
}

/** Must be registered after session-entry / activity / detached-restore / local-send layout effects. */
export function useActiveTurnUserScrollIntentEffect(params: {
  scrollContainerNode: HTMLDivElement | null;
  sending: boolean;
  activeTurnScrollKey: string | null;
  isFollowingLatest: () => boolean;
  captureDetachedViewport: () => void;
  handleActiveTurnUserInterrupt: () => void;
  userScrollIntentUntilRef: RefObject<number>;
  detachedViewportRefreshUntilRef: RefObject<number>;
}): void {
  const {
    scrollContainerNode,
    sending,
    activeTurnScrollKey,
    isFollowingLatest,
    captureDetachedViewport,
    handleActiveTurnUserInterrupt,
    userScrollIntentUntilRef,
    detachedViewportRefreshUntilRef,
  } = params;

  useLayoutEffect(() => {
    const scrollElement = scrollContainerNode;
    if (!scrollElement || !sending || !activeTurnScrollKey) return;

    const releaseFollowForUserIntent = (refreshDetachedViewport: boolean) => {
      if (refreshDetachedViewport) {
        const refreshUntil = performance.now() + DETACHED_USER_SCROLL_CAPTURE_MS;
        userScrollIntentUntilRef.current = refreshUntil;
        detachedViewportRefreshUntilRef.current = refreshUntil;
      } else {
        userScrollIntentUntilRef.current = 0;
        detachedViewportRefreshUntilRef.current = 0;
      }
      if (!isFollowingLatest()) return;
      captureDetachedViewport();
      handleActiveTurnUserInterrupt();
    };
    const handlePointerDown = (event: PointerEvent) => {
      if (event.pointerType === 'mouse' && event.button !== 0) return;

      const target = event.target;
      if (!(target instanceof Node)) return;

      const contentColumn = scrollElement.querySelector<HTMLElement>('[data-testid="chat-content-column"]');
      if (contentColumn?.contains(target)) {
        releaseFollowForUserIntent(false);
      }
    };
    const handleKeyboardInterrupt = (event: KeyboardEvent) => {
      if (event.key === 'ArrowUp' || event.key === 'ArrowDown' || event.key === 'PageUp' || event.key === 'PageDown' || event.key === 'Home' || event.key === 'End' || event.key === ' ') {
        releaseFollowForUserIntent(true);
      }
    };

    scrollElement.addEventListener('pointerdown', handlePointerDown, { capture: true, passive: true });
    const handleWheel = () => releaseFollowForUserIntent(true);
    const handleTouchMove = () => releaseFollowForUserIntent(true);
    scrollElement.addEventListener('wheel', handleWheel, { capture: true, passive: true });
    scrollElement.addEventListener('touchmove', handleTouchMove, { capture: true, passive: true });
    scrollElement.addEventListener('keydown', handleKeyboardInterrupt, { capture: true });

    return () => {
      scrollElement.removeEventListener('pointerdown', handlePointerDown, { capture: true });
      scrollElement.removeEventListener('wheel', handleWheel, { capture: true });
      scrollElement.removeEventListener('touchmove', handleTouchMove, { capture: true });
      scrollElement.removeEventListener('keydown', handleKeyboardInterrupt, { capture: true });
    };
  }, [
    activeTurnScrollKey,
    captureDetachedViewport,
    handleActiveTurnUserInterrupt,
    isFollowingLatest,
    scrollContainerNode,
    sending,
  ]);
}

/** Runs after session-mount effect in the orchestrator. */
export function useActiveTurnAutoScrollModeEffect(params: {
  activeTurnScrollKey: string | null;
  currentSessionKey: string;
  sending: boolean;
  cancelPendingSessionEntryBottom: (interrupted?: boolean) => void;
  isFollowingLatest: () => boolean;
  isScrollNearBottom: () => boolean;
  cancelScrollTopTransition: () => void;
  suppressedAutoFollowTurnKeyRef: RefObject<string | null>;
  pendingLocalSendFollowBottomRef: RefObject<boolean>;
  activeTurnTrackedTurnKeyRef: RefObject<string | null>;
  activeTurnAutoScrollModeRef: RefObject<ActiveTurnAutoScrollMode>;
  activeTurnAutoScrollTargetRef: RefObject<number>;
  setActiveTurnUserInterruptVersion: Dispatch<SetStateAction<number>>;
}): void {
  const {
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
  } = params;

  useEffect(() => {
    if (!sending || !activeTurnScrollKey) {
      if (!sending) {
        pendingLocalSendFollowBottomRef.current = false;
        suppressedAutoFollowTurnKeyRef.current = null;
        activeTurnAutoScrollModeRef.current = 'idle';
        activeTurnTrackedTurnKeyRef.current = activeTurnScrollKey;
      }
      return;
    }

    cancelPendingSessionEntryBottom();

    if (suppressedAutoFollowTurnKeyRef.current === activeTurnScrollKey) {
      pendingLocalSendFollowBottomRef.current = false;
      return;
    }

    const turnChanged = activeTurnTrackedTurnKeyRef.current !== activeTurnScrollKey;
    const shouldFollowBottom = pendingLocalSendFollowBottomRef.current || (isFollowingLatest() && isScrollNearBottom());
    const nextMode: ActiveTurnAutoScrollMode = shouldFollowBottom ? 'follow-bottom' : 'idle';
    const modeChanged = activeTurnAutoScrollModeRef.current !== nextMode;
    if (!turnChanged && !modeChanged) {
      pendingLocalSendFollowBottomRef.current = false;
      return;
    }

    activeTurnTrackedTurnKeyRef.current = activeTurnScrollKey;
    activeTurnAutoScrollModeRef.current = nextMode;
    pendingLocalSendFollowBottomRef.current = false;
    if (nextMode === 'idle') {
      activeTurnAutoScrollTargetRef.current = 0;
      cancelScrollTopTransition();
    }
    setActiveTurnUserInterruptVersion((value) => value + 1);
  }, [
    activeTurnScrollKey,
    cancelPendingSessionEntryBottom,
    cancelScrollTopTransition,
    currentSessionKey,
    isFollowingLatest,
    isScrollNearBottom,
    sending,
  ]);
}

export function useActiveTurnAutoScrollMegaEffect(params: {
  activeTurnScrollKey: string | null;
  activeTurnUserInterruptVersion: number;
  sending: boolean;
  currentSessionKey: string;
  scrollContainerRef: RefObject<HTMLDivElement | null>;
  applyScrollTopTo: (target: ChatScrollTopTarget, options?: ApplyScrollTopToOptions) => number | null;
  cancelScrollTopTransition: () => void;
  handleActiveTurnUserInterrupt: () => void;
  activeTurnAutoScrollModeRef: RefObject<ActiveTurnAutoScrollMode>;
  suppressedAutoFollowTurnKeyRef: RefObject<string | null>;
  activeTurnAutoScrollTargetRef: RefObject<number>;
}): void {
  const {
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
  } = params;

  useEffect(() => {
    const autoScrollMode = activeTurnAutoScrollModeRef.current;
    if (!sending || !activeTurnScrollKey || autoScrollMode === 'idle') return;
    if (suppressedAutoFollowTurnKeyRef.current === activeTurnScrollKey) return;

    let readinessFrame = 0;
    let frame1 = 0;
    let resizeObserver: ResizeObserver | null = null;
    let releasedByUser = false;
    let ignoreScrollEventsUntil = 0;
    let pointerScrollIntentActive = false;
    let attachedScrollElement: HTMLDivElement | null = null;

    const markActiveTurnProgrammaticWrite = () => {
      ignoreScrollEventsUntil = performance.now() + ACTIVE_TURN_PROGRAMMATIC_SCROLL_GUARD_MS;
    };
    const getNextAutoScrollTarget = (scrollElement: HTMLDivElement) => {
      const bottomVisibleScrollTop = getPinnedBottomScrollTop(scrollElement);
      return bottomVisibleScrollTop > Math.max(activeTurnAutoScrollTargetRef.current, scrollElement.scrollTop) + 0.5
        ? bottomVisibleScrollTop
        : null;
    };
    const updateAutoScrollTarget = (scrollElement: HTMLDivElement, options: { debounce?: boolean; immediate?: boolean } = {}) => {
      cancelAnimationFrame(frame1);
      frame1 = requestAnimationFrame(() => {
        if (releasedByUser) return;

        const bottomVisibleScrollTop = getNextAutoScrollTarget(scrollElement);
        if (bottomVisibleScrollTop == null) return;
        if (options.immediate) {
          activeTurnAutoScrollTargetRef.current = bottomVisibleScrollTop;
          applyScrollTopTo(bottomVisibleScrollTop, {
            guardMs: null,
            onWrite: markActiveTurnProgrammaticWrite,
          });
          return;
        }

        activeTurnAutoScrollTargetRef.current = bottomVisibleScrollTop;
        const target = () => {
          const currentScrollElement = scrollContainerRef.current;
          if (!currentScrollElement || releasedByUser) return null;
          return getPinnedBottomScrollTop(currentScrollElement);
        };
        if (options.debounce) {
          applyScrollTopTo(target, {
            debounceMs: ACTIVE_TURN_AUTO_SCROLL_TARGET_DEBOUNCE_MS,
            easingDurationMs: ACTIVE_TURN_AUTO_SCROLL_DURATION_MS,
            guardMs: null,
            onWrite: markActiveTurnProgrammaticWrite,
          });
          return;
        }
        applyScrollTopTo(target, {
          easingDurationMs: ACTIVE_TURN_AUTO_SCROLL_DURATION_MS,
          guardMs: null,
          onWrite: markActiveTurnProgrammaticWrite,
        });
      });
    };
    const releaseTopLock = () => {
      if (releasedByUser) return;
      releasedByUser = true;
      activeTurnAutoScrollTargetRef.current = 0;
      resizeObserver?.disconnect();
      cancelScrollTopTransition();
      cancelAnimationFrame(readinessFrame);
      cancelAnimationFrame(frame1);
      handleActiveTurnUserInterrupt();
    };
    const handleKeyboardInterrupt = (event: KeyboardEvent) => {
      if (event.key === 'ArrowUp' || event.key === 'ArrowDown' || event.key === 'PageUp' || event.key === 'PageDown' || event.key === 'Home' || event.key === 'End' || event.key === ' ') {
        releaseTopLock();
      }
    };
    const handlePointerScrollIntentStart = (event: PointerEvent) => {
      pointerScrollIntentActive = true;
      if (event.pointerType === 'mouse' && event.button !== 0) return;

      const scrollElement = scrollContainerRef.current;
      const target = event.target;
      if (!scrollElement || !(target instanceof Node)) return;

      const contentColumn = scrollElement.querySelector<HTMLElement>('[data-testid="chat-content-column"]');
      if (contentColumn?.contains(target)) {
        releaseTopLock();
      }
    };
    const clearPointerScrollIntent = () => {
      pointerScrollIntentActive = false;
    };
    const handleManualScroll = () => {
      if (performance.now() <= ignoreScrollEventsUntil) return;
      if (!pointerScrollIntentActive) return;
      releaseTopLock();
    };
    const ensureScrollElementsReady = () => {
      const scrollElement = scrollContainerRef.current;
      if (!scrollElement) {
        readinessFrame = requestAnimationFrame(ensureScrollElementsReady);
        return;
      }
      attachedScrollElement = scrollElement;

      resizeObserver = typeof ResizeObserver === 'function'
        ? new ResizeObserver((entries) => {
            if (!releasedByUser) {
              const viewportResized = entries.some((entry) => entry.target === scrollElement);
              updateAutoScrollTarget(scrollElement, {
                debounce: !viewportResized,
                immediate: viewportResized,
              });
            }
          })
        : null;

      scrollElement.addEventListener('scroll', handleManualScroll, { passive: true });
      scrollElement.addEventListener('wheel', releaseTopLock, { passive: true });
      scrollElement.addEventListener('touchmove', releaseTopLock, { passive: true });
      scrollElement.addEventListener('pointerdown', handlePointerScrollIntentStart, { passive: true });
      scrollElement.addEventListener('pointerup', clearPointerScrollIntent, { passive: true });
      scrollElement.addEventListener('pointercancel', clearPointerScrollIntent, { passive: true });
      scrollElement.addEventListener('pointerleave', clearPointerScrollIntent, { passive: true });
      scrollElement.addEventListener('keydown', handleKeyboardInterrupt);
      resizeObserver?.observe(scrollElement);
      const contentColumn = scrollElement.querySelector<HTMLElement>('[data-testid="chat-content-column"]');
      if (contentColumn) {
        resizeObserver?.observe(contentColumn);
      }
      updateAutoScrollTarget(scrollElement);
    };

    readinessFrame = requestAnimationFrame(ensureScrollElementsReady);

    return () => {
      resizeObserver?.disconnect();
      attachedScrollElement?.removeEventListener('scroll', handleManualScroll);
      attachedScrollElement?.removeEventListener('wheel', releaseTopLock);
      attachedScrollElement?.removeEventListener('touchmove', releaseTopLock);
      attachedScrollElement?.removeEventListener('pointerdown', handlePointerScrollIntentStart);
      attachedScrollElement?.removeEventListener('pointerup', clearPointerScrollIntent);
      attachedScrollElement?.removeEventListener('pointercancel', clearPointerScrollIntent);
      attachedScrollElement?.removeEventListener('pointerleave', clearPointerScrollIntent);
      attachedScrollElement?.removeEventListener('keydown', handleKeyboardInterrupt);
      cancelScrollTopTransition();
      cancelAnimationFrame(readinessFrame);
      cancelAnimationFrame(frame1);
    };
  }, [
    activeTurnScrollKey,
    activeTurnUserInterruptVersion,
    applyScrollTopTo,
    cancelScrollTopTransition,
    currentSessionKey,
    handleActiveTurnUserInterrupt,
    sending,
  ]);
}

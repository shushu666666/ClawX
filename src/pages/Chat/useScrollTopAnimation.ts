import type { RefObject } from 'react';
import { useCallback, useLayoutEffect, useRef } from 'react';
import {
  ACTIVE_TURN_PROGRAMMATIC_SCROLL_GUARD_MS,
  type ApplyScrollTopToOptions,
  type ChatScrollTopTarget,
  easeOutCubic,
  type ScrollTopAnimationState,
} from './chat-scroll-types';

export function useScrollTopAnimation(
  scrollContainerRef: RefObject<HTMLDivElement | null>,
): {
  applyScrollTopTo: (target: ChatScrollTopTarget, options?: ApplyScrollTopToOptions) => number | null;
  cancelScrollTopTransition: () => void;
  markProgrammaticScroll: (guardMs?: number) => void;
  bottomStateProgrammaticGuardUntilRef: RefObject<number>;
} {
  const scheduledScrollTopTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scrollTopAnimationFrameRef = useRef<number | null>(null);
  const scrollTopAnimationStepRef = useRef<FrameRequestCallback>(() => {});
  const scrollTopAnimationRef = useRef<ScrollTopAnimationState | null>(null);
  const bottomStateProgrammaticGuardUntilRef = useRef(0);

  const markProgrammaticScroll = useCallback((guardMs = ACTIVE_TURN_PROGRAMMATIC_SCROLL_GUARD_MS) => {
    const nextGuardUntil = performance.now() + guardMs;
    bottomStateProgrammaticGuardUntilRef.current = Math.max(
      bottomStateProgrammaticGuardUntilRef.current,
      nextGuardUntil,
    );
  }, []);

  const clearScheduledScrollTop = useCallback(() => {
    if (scheduledScrollTopTimerRef.current == null) return;
    clearTimeout(scheduledScrollTopTimerRef.current);
    scheduledScrollTopTimerRef.current = null;
  }, []);

  const cancelScrollTopAnimation = useCallback(() => {
    scrollTopAnimationRef.current = null;
    if (scrollTopAnimationFrameRef.current == null) return;
    cancelAnimationFrame(scrollTopAnimationFrameRef.current);
    scrollTopAnimationFrameRef.current = null;
  }, []);

  const cancelScrollTopTransition = useCallback(() => {
    clearScheduledScrollTop();
    cancelScrollTopAnimation();
  }, [cancelScrollTopAnimation, clearScheduledScrollTop]);

  const resolveScrollTopTarget = useCallback((target: ChatScrollTopTarget) => {
    const scrollElement = scrollContainerRef.current;
    if (!scrollElement) return null;

    const nextScrollTop = typeof target === 'function' ? target() : target;
    if (nextScrollTop == null || !Number.isFinite(nextScrollTop)) return null;

    return Math.min(
      Math.max(0, nextScrollTop),
      Math.max(0, scrollElement.scrollHeight - scrollElement.clientHeight),
    );
  }, [scrollContainerRef]);

  const writeScrollTop = useCallback((nextScrollTop: number, options: ApplyScrollTopToOptions = {}) => {
    const scrollElement = scrollContainerRef.current;
    if (!scrollElement) return null;

    const clampedScrollTop = Math.min(
      Math.max(0, nextScrollTop),
      Math.max(0, scrollElement.scrollHeight - scrollElement.clientHeight),
    );
    const minDeltaPx = options.minDeltaPx ?? 0;
    if (Math.abs(scrollElement.scrollTop - clampedScrollTop) <= minDeltaPx) {
      return clampedScrollTop;
    }

    if (options.guardMs !== null) {
      markProgrammaticScroll(options.guardMs ?? ACTIVE_TURN_PROGRAMMATIC_SCROLL_GUARD_MS);
    }
    scrollElement.scrollTop = clampedScrollTop;
    options.onWrite?.();
    return clampedScrollTop;
  }, [markProgrammaticScroll, scrollContainerRef]);

  const scheduleScrollTopAnimationFrame = useCallback(() => {
    if (scrollTopAnimationFrameRef.current != null) return;
    scrollTopAnimationFrameRef.current = requestAnimationFrame((timestamp) => {
      scrollTopAnimationStepRef.current(timestamp);
    });
  }, []);

  useLayoutEffect(() => {
    scrollTopAnimationStepRef.current = (timestamp: number) => {
      scrollTopAnimationFrameRef.current = null;

      const animation = scrollTopAnimationRef.current;
      if (!animation) return;

      const nextTargetTop = resolveScrollTopTarget(animation.target);
      if (nextTargetTop == null) {
        scrollTopAnimationRef.current = null;
        return;
      }

      animation.targetTop = nextTargetTop;
      const progress = Math.min(1, (timestamp - animation.startedAt) / animation.durationMs);
      const easedProgress = easeOutCubic(progress);
      const nextScrollTop = animation.startTop + ((nextTargetTop - animation.startTop) * easedProgress);

      writeScrollTop(nextScrollTop, {
        guardMs: animation.guardMs,
        minDeltaPx: animation.minDeltaPx,
        onWrite: animation.onWrite,
      });

      if (progress >= 1 || Math.abs(nextTargetTop - nextScrollTop) < 1) {
        writeScrollTop(nextTargetTop, {
          guardMs: animation.guardMs,
          minDeltaPx: animation.minDeltaPx,
          onWrite: animation.onWrite,
        });
        scrollTopAnimationRef.current = null;
        return;
      }

      scheduleScrollTopAnimationFrame();
    };
  }, [resolveScrollTopTarget, scheduleScrollTopAnimationFrame, writeScrollTop]);

  const runScrollTopApply = useCallback((target: ChatScrollTopTarget, options: ApplyScrollTopToOptions = {}) => {
    const scrollElement = scrollContainerRef.current;
    if (!scrollElement) return null;

    const nextTargetTop = resolveScrollTopTarget(target);
    if (nextTargetTop == null) return null;

    const minDeltaPx = options.minDeltaPx ?? 0;
    if (Math.abs(scrollElement.scrollTop - nextTargetTop) <= minDeltaPx) {
      return nextTargetTop;
    }

    if ((options.easingDurationMs ?? 0) <= 0) {
      cancelScrollTopAnimation();
      return writeScrollTop(nextTargetTop, options);
    }

    cancelScrollTopAnimation();
    scrollTopAnimationRef.current = {
      durationMs: options.easingDurationMs ?? 0,
      guardMs: options.guardMs,
      minDeltaPx,
      onWrite: options.onWrite,
      startedAt: performance.now(),
      startTop: scrollElement.scrollTop,
      target,
      targetTop: nextTargetTop,
    };
    scheduleScrollTopAnimationFrame();
    return nextTargetTop;
  }, [cancelScrollTopAnimation, resolveScrollTopTarget, scheduleScrollTopAnimationFrame, scrollContainerRef, writeScrollTop]);

  const applyScrollTopTo = useCallback((target: ChatScrollTopTarget, options: ApplyScrollTopToOptions = {}) => {
    const debounceMs = options.debounceMs ?? 0;
    if (debounceMs > 0) {
      clearScheduledScrollTop();
      scheduledScrollTopTimerRef.current = setTimeout(() => {
        scheduledScrollTopTimerRef.current = null;
        runScrollTopApply(target, {
          ...options,
          debounceMs: 0,
        });
      }, debounceMs);
      return null;
    }

    clearScheduledScrollTop();
    return runScrollTopApply(target, options);
  }, [clearScheduledScrollTop, runScrollTopApply]);

  return {
    applyScrollTopTo,
    cancelScrollTopTransition,
    markProgrammaticScroll,
    bottomStateProgrammaticGuardUntilRef,
  };
}

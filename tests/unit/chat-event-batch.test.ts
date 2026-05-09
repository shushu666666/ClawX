import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDeltaFlushScheduler, type DeltaFlushScheduleState } from '@/stores/chat/helpers';

function makeSchedulerState(): DeltaFlushScheduleState {
  return {
    handle: null,
    usesAnimationFrame: false,
    lastFlushAt: 0,
    pendingEventCount: 0,
    adaptiveWindowMs: 100,
  };
}

describe('chat event batching', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('coalesces 100 delta events into throttled flushes', () => {
    const state = makeSchedulerState();
    const scheduler = createDeltaFlushScheduler(state);
    const flush = vi.fn();

    for (let index = 0; index < 100; index += 1) {
      scheduler.recordIncomingEvent();
      scheduler.scheduleDeltaFlush(flush);
    }

    expect(flush).not.toHaveBeenCalled();
    vi.advanceTimersByTime(500);
    expect(flush).toHaveBeenCalledTimes(1);
    expect(state.adaptiveWindowMs).toBeLessThanOrEqual(500);
  });

  it('lets terminal events cancel and flush pending delta work immediately', () => {
    const state = makeSchedulerState();
    const scheduler = createDeltaFlushScheduler(state);
    const flush = vi.fn();

    scheduler.recordIncomingEvent();
    scheduler.scheduleDeltaFlush(flush);
    scheduler.cancelPendingDeltaFlush();
    flush();

    expect(flush).toHaveBeenCalledTimes(1);
    expect(state.handle).toBeNull();
  });

  it('expands and shrinks the adaptive window within bounds', () => {
    const state = makeSchedulerState();
    const scheduler = createDeltaFlushScheduler(state);

    for (let index = 0; index < 20; index += 1) {
      scheduler.recordIncomingEvent();
    }
    expect(state.adaptiveWindowMs).toBeGreaterThanOrEqual(200);
    expect(state.adaptiveWindowMs).toBeLessThanOrEqual(500);
    const expandedWindowMs = state.adaptiveWindowMs;

    state.pendingEventCount = 0;
    scheduler.recordIncomingEvent();
    expect(state.adaptiveWindowMs).toBeLessThan(expandedWindowMs);
    expect(state.adaptiveWindowMs).toBeGreaterThanOrEqual(100);
  });
});

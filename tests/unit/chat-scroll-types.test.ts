import { describe, expect, it } from 'vitest';

import {
  isPrimaryPointerIntent,
  isScrollIntentKeyboardEvent,
} from '@/pages/Chat/chat-scroll-types';

describe('chat scroll event helpers', () => {
  it('normalizes keyboard events that express scroll intent', () => {
    expect(isScrollIntentKeyboardEvent({ code: 'Space', key: '' })).toBe(true);
    expect(isScrollIntentKeyboardEvent({ code: '', key: ' ' })).toBe(true);
    expect(isScrollIntentKeyboardEvent({ code: '', key: 'Spacebar' })).toBe(true);
    expect(isScrollIntentKeyboardEvent({ code: 'PageDown', key: '' })).toBe(true);
    expect(isScrollIntentKeyboardEvent({ code: '', key: 'ArrowUp' })).toBe(true);
    expect(isScrollIntentKeyboardEvent({ code: 'KeyK', key: 'k' })).toBe(false);
  });

  it('ignores secondary mouse buttons while preserving touch and pen intent', () => {
    expect(isPrimaryPointerIntent({ button: 0, pointerType: 'mouse' })).toBe(true);
    expect(isPrimaryPointerIntent({ button: 2, pointerType: 'mouse' })).toBe(false);
    expect(isPrimaryPointerIntent({ button: 0, pointerType: 'touch' })).toBe(true);
    expect(isPrimaryPointerIntent({ button: 5, pointerType: 'pen' })).toBe(true);
  });
});

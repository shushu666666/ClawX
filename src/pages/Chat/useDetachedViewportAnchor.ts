import type { Dispatch, RefObject, SetStateAction } from 'react';
import { useCallback, useRef, useState } from 'react';
import {
  SCROLL_TOP_LOCKED_ANCHOR_TYPES,
  type ApplyScrollTopToOptions,
  type ChatScrollDebugEvent,
  type ChatScrollTopTarget,
  type DetachedViewportAnchor,
} from './chat-scroll-types';

export function useDetachedViewportAnchor(params: {
  scrollContainerRef: RefObject<HTMLDivElement | null>;
  applyScrollTopTo: (target: ChatScrollTopTarget, options?: ApplyScrollTopToOptions) => number | null;
  appendDebugEvent: (event: Omit<ChatScrollDebugEvent, 'at' | 'mode'>) => void;
  sending: boolean;
}): {
  detachedViewportAnchorRef: RefObject<DetachedViewportAnchor | null>;
  detachedViewportScrollTopRef: RefObject<number | null>;
  captureSemanticAnchor: () => DetachedViewportAnchor | null;
  captureDetachedViewport: () => void;
  restoreDetachedViewport: () => void;
  clearDetachedViewport: () => void;
  hasDetachedNewContent: boolean;
  setHasDetachedNewContent: Dispatch<SetStateAction<boolean>>;
  userScrollIntentUntilRef: RefObject<number>;
  detachedViewportRefreshUntilRef: RefObject<number>;
  detachedViewportSignatureRef: RefObject<string | null>;
} {
  const { scrollContainerRef, applyScrollTopTo, appendDebugEvent, sending } = params;
  const detachedViewportAnchorRef = useRef<DetachedViewportAnchor | null>(null);
  const detachedViewportScrollTopRef = useRef<number | null>(null);
  const detachedViewportRefreshUntilRef = useRef(0);
  const userScrollIntentUntilRef = useRef(0);
  const detachedViewportSignatureRef = useRef<string | null>(null);
  const [hasDetachedNewContent, setHasDetachedNewContent] = useState(false);

  const clearDetachedViewport = useCallback(() => {
    detachedViewportAnchorRef.current = null;
    detachedViewportScrollTopRef.current = null;
    detachedViewportRefreshUntilRef.current = 0;
    userScrollIntentUntilRef.current = 0;
    setHasDetachedNewContent(false);
  }, []);

  const captureSemanticAnchor = useCallback(() => {
    const scrollElement = scrollContainerRef.current;
    if (!scrollElement) return null;

    const scrollRect = scrollElement.getBoundingClientRect();
    const anchorElements = Array.from(
      scrollElement.querySelectorAll<HTMLElement>('[data-chat-scroll-block-anchor-key],[data-chat-scroll-anchor-key]'),
    );
    const topBoundary = scrollRect.top + 24;
    const bottomBoundary = scrollRect.bottom;
    const anchorElement = anchorElements.find((element) => {
      const rect = element.getBoundingClientRect();
      return rect.bottom >= topBoundary && rect.top <= bottomBoundary;
    }) ?? anchorElements.find((element) => {
      const rect = element.getBoundingClientRect();
      return rect.bottom >= scrollRect.top && rect.top <= bottomBoundary;
    });
    const key = anchorElement?.dataset.chatScrollBlockAnchorKey ?? anchorElement?.dataset.chatScrollAnchorKey;
    if (!anchorElement || !key) return null;
    const itemAnchorElement = anchorElement.closest<HTMLElement>('[data-chat-scroll-anchor-key]');

    const anchor: DetachedViewportAnchor = {
      anchorType: anchorElement.dataset.chatScrollBlockAnchorKey ? 'block' : 'item',
      key,
      itemType: anchorElement.dataset.chatScrollAnchorType ?? itemAnchorElement?.dataset.chatScrollAnchorType ?? null,
      blockType: anchorElement.dataset.chatScrollBlockAnchorType ?? null,
      offsetTop: anchorElement.getBoundingClientRect().top - scrollRect.top,
      scrollTop: scrollElement.scrollTop,
    };
    detachedViewportAnchorRef.current = anchor;
    appendDebugEvent({
      type: 'anchor-captured',
      detail: {
        anchorType: anchor.anchorType,
        blockType: anchor.blockType,
        itemType: anchor.itemType,
      },
    });
    return anchor;
  }, [appendDebugEvent, scrollContainerRef]);

  const captureDetachedViewport = useCallback(() => {
    const scrollElement = scrollContainerRef.current;
    if (!scrollElement) return;
    captureSemanticAnchor();
    detachedViewportScrollTopRef.current = scrollElement.scrollTop;
  }, [captureSemanticAnchor, scrollContainerRef]);

  const restoreDetachedViewport = useCallback(() => {
    const scrollElement = scrollContainerRef.current;
    if (!scrollElement) return;

    const applyScrollTopLock = (scrollTop: number) => {
      const nextScrollTop = applyScrollTopTo(scrollTop, { minDeltaPx: 1 }) ?? scrollTop;
      detachedViewportScrollTopRef.current = nextScrollTop;
      if (detachedViewportAnchorRef.current) {
        detachedViewportAnchorRef.current = {
          ...detachedViewportAnchorRef.current,
          scrollTop: nextScrollTop,
        };
      }
      return nextScrollTop;
    };
    const semanticAnchor = detachedViewportAnchorRef.current;
    const restoreLockedScrollTop = (strategy: string) => {
      const lockedScrollTop = detachedViewportScrollTopRef.current;
      if (lockedScrollTop == null) return false;
      applyScrollTopLock(lockedScrollTop);
      appendDebugEvent({
        type: 'detached-restored',
        detail: {
          anchorType: semanticAnchor?.anchorType ?? null,
          blockType: semanticAnchor?.blockType ?? null,
          strategy,
        },
      });
      return true;
    };
    if (sending && restoreLockedScrollTop('sending-lock')) return;
    if (semanticAnchor && SCROLL_TOP_LOCKED_ANCHOR_TYPES.has(semanticAnchor.itemType ?? '')) {
      if (restoreLockedScrollTop('item-lock')) return;
    }
    if (semanticAnchor) {
      const scrollRect = scrollElement.getBoundingClientRect();
      const anchorElement = Array.from(
        scrollElement.querySelectorAll<HTMLElement>(
          semanticAnchor.anchorType === 'block'
            ? '[data-chat-scroll-block-anchor-key]'
            : '[data-chat-scroll-anchor-key]',
        ),
      ).find((element) => (
        semanticAnchor.anchorType === 'block'
          ? element.dataset.chatScrollBlockAnchorKey === semanticAnchor.key
          : element.dataset.chatScrollAnchorKey === semanticAnchor.key
      ));
      if (anchorElement) {
        const currentOffsetTop = anchorElement.getBoundingClientRect().top - scrollRect.top;
        const nextScrollTop = applyScrollTopLock(scrollElement.scrollTop + currentOffsetTop - semanticAnchor.offsetTop);
        detachedViewportAnchorRef.current = {
          ...semanticAnchor,
          scrollTop: nextScrollTop,
        };
        appendDebugEvent({
          type: 'detached-restored',
          detail: {
            anchorType: semanticAnchor.anchorType,
            blockType: semanticAnchor.blockType,
            strategy: 'semantic',
          },
        });
        return;
      }
    }

    if (restoreLockedScrollTop('scroll-top')) return;
    appendDebugEvent({
      type: 'detached-restored',
      detail: {
        anchorType: semanticAnchor?.anchorType ?? null,
        blockType: semanticAnchor?.blockType ?? null,
        strategy: 'missing-scroll-top',
      },
    });
  }, [appendDebugEvent, applyScrollTopTo, scrollContainerRef, sending]);

  return {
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
  };
}

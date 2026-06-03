import {
  forwardRef,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ForwardedRef,
  type ReactNode,
  type RefCallback,
  type RefObject,
  type UIEventHandler,
  type WheelEventHandler,
} from 'react';
import { Virtuoso, type ContextProp, type ItemProps, type ListProps, type ScrollerProps, type VirtuosoHandle } from 'react-virtuoso';
import { useTranslation } from 'react-i18next';
import { AppLogo } from '@/components/branding/AppLogo';
import { LoadingSpinner } from '@/components/common/LoadingSpinner';
import { cn } from '@/lib/utils';
import { CHAT_CONTENT_COLUMN_MAX_WIDTH_CLASS, CHAT_CONTENT_COLUMN_WIDTH_CSS } from './layout';
import type { ChatListItem, ChatVirtuosoContext } from './transcript-types';

const CHAT_SCROLL_TOP_BREATHING_ROOM_PX = 20;
const CHAT_SCROLL_TOP_LOAD_THRESHOLD_PX = 24;
const CHAT_HISTORY_LOAD_MORE_COOLDOWN_MS = 300;
const CHAT_VIRTUOSO_FIRST_ITEM_INDEX_BASE = 1_000_000;

type StableFirstItemIndexState = {
  sessionKey: string;
  firstItemIndex: number;
  itemKeys: string[];
};

type ChatTranscriptListProps = {
  chatListContext: ChatVirtuosoContext;
  chatListItems: ChatListItem[];
  chatListRef: RefObject<VirtuosoHandle | null>;
  currentSessionKey: string;
  isEmpty: boolean;
  hasMoreHistory: boolean;
  loadingMoreHistory: boolean;
  onLoadMoreHistory: () => void;
  renderItem: (index: number, item: ChatListItem) => ReactNode;
  setScrollContainerNode: (node: HTMLDivElement | null) => void;
  showSessionLoadingState: boolean;
  topInsetPx: number;
  /** 非 Virtuoso 分支（空会话/加载）下与会话列 DOM 同步，供顶栏宽度策略测量 */
  contentColumnMeasureRef?: RefObject<HTMLDivElement | null>;
};

function assignForwardedRef<T>(ref: ForwardedRef<T>, value: T | null) {
  if (typeof ref === 'function') {
    ref(value);
    return;
  }

  if (ref) {
    ref.current = value;
  }
}

function ChatContentMeasureRail({ horizontalOffsetPx = 0 }: { horizontalOffsetPx?: number }) {
  return (
    <div
      aria-hidden="true"
      data-testid="chat-content-measure-rail"
      className={cn(CHAT_CONTENT_COLUMN_MAX_WIDTH_CLASS, 'pointer-events-none absolute left-0 right-0 top-0 mx-auto h-px min-w-0 opacity-0')}
      style={{
        width: CHAT_CONTENT_COLUMN_WIDTH_CSS,
        transform: horizontalOffsetPx === 0 ? undefined : `translateX(${horizontalOffsetPx}px)`,
      }}
    />
  );
}

const ChatVirtuosoScroller = forwardRef<HTMLDivElement, ScrollerProps & ContextProp<ChatVirtuosoContext>>(
  function ChatVirtuosoScroller({ children, context, style, tabIndex, ...restProps }, ref) {
    const forwardedOnScroll = (restProps as { onScroll?: UIEventHandler<HTMLDivElement> }).onScroll;
    const forwardedOnWheel = (restProps as { onWheel?: WheelEventHandler<HTMLDivElement> }).onWheel;
    const resolvedClassName = (restProps as { className?: string }).className;
    const handleRef = useCallback((node: HTMLDivElement | null) => {
      assignForwardedRef(ref, node);
      context.setScrollElement(node);
    }, [context, ref]);

    return (
      <div
        ref={handleRef}
        tabIndex={tabIndex}
        {...restProps}
        onScroll={(event) => {
          forwardedOnScroll?.(event);
          if (event.currentTarget.scrollTop <= CHAT_SCROLL_TOP_LOAD_THRESHOLD_PX) {
            context.onTopBoundaryInteraction?.();
          }
        }}
        onWheel={(event) => {
          forwardedOnWheel?.(event);
          if (event.deltaY < 0 && event.currentTarget.scrollTop <= CHAT_SCROLL_TOP_LOAD_THRESHOLD_PX) {
            context.onTopBoundaryInteraction?.();
          }
        }}
        data-testid="chat-scroll-container"
        data-chat-scroll-container="true"
        className={cn('relative flex-1 min-h-0 min-w-0 overflow-x-hidden overflow-y-auto px-4 pb-8', resolvedClassName)}
        style={{
          ...style,
          overflowAnchor: context.disableOverflowAnchor ? 'none' : style?.overflowAnchor,
          overflowX: 'hidden',
          scrollbarGutter: context.scrollbarGutter ?? 'stable both-edges',
        }}
      >
        <ChatContentMeasureRail horizontalOffsetPx={context.horizontalOffsetPx} />
        {children}
      </div>
    );
  },
);

function ChatVirtuosoHeader({ context }: Partial<ContextProp<ChatVirtuosoContext>>) {
  return (
    <div
      data-testid="chat-scroll-top-inset"
      style={{ minHeight: `${context?.topInsetPx ?? CHAT_SCROLL_TOP_BREATHING_ROOM_PX}px`, flexShrink: 0 }}
      className="flex items-end justify-center pb-2"
    >
      {context?.loadingMoreHistory ? (
        <div
          data-testid="chat-history-top-loading"
          className="mb-1 inline-flex items-center gap-2 rounded-full border border-black/5 bg-background/70 px-3 py-1 text-[12px] text-muted-foreground shadow-sm backdrop-blur-sm dark:border-white/8"
        >
          <LoadingSpinner size="sm" />
          <span>{context.loadingMoreHistoryLabel}</span>
        </div>
      ) : null}
    </div>
  );
}

const ChatVirtuosoList = forwardRef<HTMLDivElement, ListProps & ContextProp<ChatVirtuosoContext>>(
  function ChatVirtuosoList({ children, context, style, ...restProps }, ref) {
    const resolvedClassName = (restProps as { className?: string }).className;
    const { contentColumnMeasureRef, horizontalOffsetPx } = context;
    const setListNode = useCallback<RefCallback<HTMLDivElement>>((node) => {
      assignForwardedRef(ref, node);
      if (contentColumnMeasureRef) {
        contentColumnMeasureRef.current = node;
      }
    }, [contentColumnMeasureRef, ref]);
    return (
      <div
        ref={setListNode}
        {...restProps}
        data-testid="chat-content-column"
        data-chat-content-column="true"
        className={cn(CHAT_CONTENT_COLUMN_MAX_WIDTH_CLASS, 'mx-auto flex min-w-0 flex-col gap-4', resolvedClassName)}
        style={{
          ...style,
          boxSizing: 'border-box',
          display: 'flex',
          flexDirection: 'column',
          gap: '1rem',
          transform: horizontalOffsetPx === 0 ? undefined : `translateX(${horizontalOffsetPx}px)`,
          width: CHAT_CONTENT_COLUMN_WIDTH_CSS,
        }}
      >
        {children}
      </div>
    );
  },
);

const ChatVirtuosoItem = forwardRef<HTMLDivElement, ItemProps<ChatListItem> & ContextProp<ChatVirtuosoContext>>(
  function ChatVirtuosoItem({ children, item, style, ...restProps }, ref) {
    return (
      <div
        ref={ref}
        {...restProps}
        data-chat-scroll-anchor="true"
        data-chat-scroll-anchor-key={item.key}
        data-chat-scroll-anchor-type={item.type}
        style={{
          ...style,
          boxSizing: 'border-box',
          marginTop: 0,
          marginLeft: 0,
          marginRight: 0,
          padding: 0,
          width: '100%',
        }}
        className="min-w-0 last:mb-10"
      >
        {children}
      </div>
    );
  },
);

function resolveStableFirstItemIndex(
  previous: StableFirstItemIndexState | null,
  sessionKey: string,
  itemKeys: string[],
): StableFirstItemIndexState {
  const resetIndex = CHAT_VIRTUOSO_FIRST_ITEM_INDEX_BASE - itemKeys.length;
  if (!previous || previous.sessionKey !== sessionKey) {
    return { sessionKey, firstItemIndex: resetIndex, itemKeys };
  }

  if (itemKeys.length === 0 || previous.itemKeys.length === 0) {
    return { sessionKey, firstItemIndex: resetIndex, itemKeys };
  }

  const previousFirstKey = previous.itemKeys[0];
  const previousFirstPosition = itemKeys.indexOf(previousFirstKey);
  if (previousFirstPosition === 0) {
    return { sessionKey, firstItemIndex: previous.firstItemIndex, itemKeys };
  }
  if (previousFirstPosition > 0) {
    return {
      sessionKey,
      firstItemIndex: previous.firstItemIndex - previousFirstPosition,
      itemKeys,
    };
  }

  return { sessionKey, firstItemIndex: resetIndex, itemKeys };
}

function areStableFirstItemIndexStatesEqual(
  left: StableFirstItemIndexState,
  right: StableFirstItemIndexState,
): boolean {
  return left.sessionKey === right.sessionKey
    && left.firstItemIndex === right.firstItemIndex
    && left.itemKeys.length === right.itemKeys.length
    && left.itemKeys.every((key, index) => key === right.itemKeys[index]);
}

function ChatLoadingTranscript({
  setScrollContainerNode,
  contentColumnMeasureRef,
  topInsetPx,
}: {
  setScrollContainerNode: (node: HTMLDivElement | null) => void;
  contentColumnMeasureRef?: RefObject<HTMLDivElement | null>;
  topInsetPx: number;
}) {
  return (
    <div
      ref={setScrollContainerNode}
      data-testid="chat-scroll-container"
      data-chat-scroll-container="true"
      className="flex-1 min-h-0 min-w-0 overflow-x-hidden overflow-y-auto px-4 pb-8"
      style={{ paddingTop: `${topInsetPx}px`, scrollbarGutter: 'stable both-edges' }}
    >
      <div
        ref={contentColumnMeasureRef ?? undefined}
        data-testid="chat-content-column"
        className={cn(CHAT_CONTENT_COLUMN_MAX_WIDTH_CLASS, 'mx-auto flex min-h-full min-w-0 items-center justify-center')}
        style={{ width: CHAT_CONTENT_COLUMN_WIDTH_CSS }}
      >
        <div data-testid="chat-session-loading" className="bg-background shadow-lg rounded-full border border-border p-2.5">
          <LoadingSpinner size="md" />
        </div>
      </div>
    </div>
  );
}

function ChatEmptyTranscript({
  setScrollContainerNode,
  contentColumnMeasureRef,
  topInsetPx,
}: {
  setScrollContainerNode: (node: HTMLDivElement | null) => void;
  contentColumnMeasureRef?: RefObject<HTMLDivElement | null>;
  topInsetPx: number;
}) {
  return (
    <div
      ref={setScrollContainerNode}
      data-testid="chat-scroll-container"
      data-chat-scroll-container="true"
      className="flex-1 min-h-0 min-w-0 overflow-x-hidden overflow-y-auto px-4 pb-8"
      style={{ paddingTop: `${topInsetPx}px`, scrollbarGutter: 'stable both-edges' }}
    >
      <div
        ref={contentColumnMeasureRef ?? undefined}
        data-testid="chat-content-column"
        className={cn(CHAT_CONTENT_COLUMN_MAX_WIDTH_CLASS, 'mx-auto min-w-0')}
        style={{ width: CHAT_CONTENT_COLUMN_WIDTH_CSS }}
      >
        <WelcomeScreenMinimal />
      </div>
    </div>
  );
}

function WelcomeScreenMinimal() {
  const { t } = useTranslation('chat');

  return (
    <div className="flex min-h-[60vh] items-center justify-center">
      <div className="w-full px-2">
        <div className="mx-auto max-w-4xl text-center">
          <AppLogo
            testId="chat-welcome-logo"
            className="mx-auto mb-8 h-10 md:mb-10 md:h-12"
          />
          <h1
            data-testid="chat-welcome-title"
            className="text-[34px] font-semibold tracking-[-0.05em] text-foreground md:text-[50px]"
          >
            {t('welcome.subtitle', '把工作交给我，我来持续推进')}
          </h1>
        </div>
      </div>
    </div>
  );
}

export function ChatTranscriptList({
  chatListContext,
  chatListItems,
  chatListRef,
  currentSessionKey,
  hasMoreHistory,
  isEmpty,
  loadingMoreHistory,
  onLoadMoreHistory,
  renderItem,
  setScrollContainerNode,
  showSessionLoadingState,
  topInsetPx,
  contentColumnMeasureRef,
}: ChatTranscriptListProps) {
  const lastTopLoadItemCountRef = useRef<number | null>(null);
  const loadMoreLockedRef = useRef(false);
  const loadingMoreHistoryRef = useRef(loadingMoreHistory);
  const previousSessionKeyRef = useRef(currentSessionKey);
  const unlockLoadMoreTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [storedFirstItemIndexState, setStoredFirstItemIndexState] = useState<StableFirstItemIndexState>(() => {
    const itemKeys = chatListItems.map((item) => item.key);
    return {
      sessionKey: currentSessionKey,
      firstItemIndex: CHAT_VIRTUOSO_FIRST_ITEM_INDEX_BASE - itemKeys.length,
      itemKeys,
    };
  });

  const clearUnlockLoadMoreTimer = useCallback(() => {
    if (unlockLoadMoreTimerRef.current == null) return;
    clearTimeout(unlockLoadMoreTimerRef.current);
    unlockLoadMoreTimerRef.current = null;
  }, []);

  const scheduleUnlockLoadMore = useCallback(() => {
    clearUnlockLoadMoreTimer();
    unlockLoadMoreTimerRef.current = setTimeout(() => {
      unlockLoadMoreTimerRef.current = null;
      if (!loadingMoreHistoryRef.current) {
        loadMoreLockedRef.current = false;
      }
    }, CHAT_HISTORY_LOAD_MORE_COOLDOWN_MS);
  }, [clearUnlockLoadMoreTimer]);

  useEffect(() => {
    loadingMoreHistoryRef.current = loadingMoreHistory;
    if (loadingMoreHistory) {
      clearUnlockLoadMoreTimer();
      return;
    }

    if (loadMoreLockedRef.current) {
      scheduleUnlockLoadMore();
    }
  }, [clearUnlockLoadMoreTimer, loadingMoreHistory, scheduleUnlockLoadMore]);

  useEffect(() => () => {
    clearUnlockLoadMoreTimer();
  }, [clearUnlockLoadMoreTimer]);

  useEffect(() => {
    if (previousSessionKeyRef.current === currentSessionKey) return;
    previousSessionKeyRef.current = currentSessionKey;
    clearUnlockLoadMoreTimer();
    loadMoreLockedRef.current = false;
    lastTopLoadItemCountRef.current = null;
  }, [clearUnlockLoadMoreTimer, currentSessionKey]);

  const requestMoreHistoryAtTop = useCallback(() => {
    if (loadMoreLockedRef.current) return;
    if (!hasMoreHistory || loadingMoreHistory) return;
    if (lastTopLoadItemCountRef.current === chatListItems.length) return;

    loadMoreLockedRef.current = true;
    lastTopLoadItemCountRef.current = chatListItems.length;
    onLoadMoreHistory();
    if (!loadingMoreHistoryRef.current) {
      scheduleUnlockLoadMore();
    }
  }, [chatListItems.length, hasMoreHistory, loadingMoreHistory, onLoadMoreHistory, scheduleUnlockLoadMore]);

  const handleTopBoundaryInteraction = useCallback(() => {
    requestMoreHistoryAtTop();
  }, [requestMoreHistoryAtTop]);

  const chatListContextWithTopBoundary = useMemo(() => ({
    ...chatListContext,
    onTopBoundaryInteraction: handleTopBoundaryInteraction,
  }), [chatListContext, handleTopBoundaryInteraction]);
  const itemKeys = useMemo(() => chatListItems.map((item) => item.key), [chatListItems]);
  const firstItemIndexState = useMemo(() => resolveStableFirstItemIndex(
    storedFirstItemIndexState,
    currentSessionKey,
    itemKeys,
  ), [currentSessionKey, itemKeys, storedFirstItemIndexState]);

  if (!areStableFirstItemIndexStatesEqual(storedFirstItemIndexState, firstItemIndexState)) {
    setStoredFirstItemIndexState(firstItemIndexState);
  }

  if (showSessionLoadingState) {
    return (
      <ChatLoadingTranscript
        setScrollContainerNode={setScrollContainerNode}
        contentColumnMeasureRef={contentColumnMeasureRef}
        topInsetPx={topInsetPx}
      />
    );
  }

  if (isEmpty) {
    return (
      <ChatEmptyTranscript
        setScrollContainerNode={setScrollContainerNode}
        contentColumnMeasureRef={contentColumnMeasureRef}
        topInsetPx={topInsetPx}
      />
    );
  }

  return (
    <Virtuoso
      ref={chatListRef}
      key={currentSessionKey}
      className="flex-1 min-h-0 min-w-0 overflow-x-hidden"
      style={{ width: '100%' }}
      data={chatListItems}
      increaseViewportBy={{ top: 0, bottom: 360 }}
      context={chatListContextWithTopBoundary}
      computeItemKey={(_, item) => item.key}
      firstItemIndex={firstItemIndexState.firstItemIndex}
      initialTopMostItemIndex={{ index: 'LAST', align: 'end' }}
      startReached={handleTopBoundaryInteraction}
      components={{
        Header: ChatVirtuosoHeader,
        Scroller: ChatVirtuosoScroller,
        List: ChatVirtuosoList,
        Item: ChatVirtuosoItem,
      }}
      itemContent={renderItem}
    />
  );
}

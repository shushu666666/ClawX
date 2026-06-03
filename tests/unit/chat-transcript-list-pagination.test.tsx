import { createRef } from 'react';
import { act, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ChatTranscriptList } from '@/pages/Chat/ChatTranscriptList';
import type { ChatListItem, ChatVirtuosoContext } from '@/pages/Chat/transcript-types';
import type { VirtuosoHandle } from 'react-virtuoso';

const { virtuosoState } = vi.hoisted(() => ({
  virtuosoState: {
    lastProps: null as Record<string, unknown> | null,
  },
}));

vi.mock('react-virtuoso', async () => {
  const React = await import('react');

  const Virtuoso = React.forwardRef<unknown, Record<string, unknown>>(function MockVirtuoso(props, ref) {
    const {
      components = {},
      context,
      data = [],
      itemContent,
    } = props as {
      components?: {
        Header?: React.ComponentType<{ context: unknown }>;
        Scroller?: React.ComponentType<React.ComponentProps<'div'> & { context?: unknown }>;
        List?: React.ComponentType<React.ComponentProps<'div'> & { context?: unknown }>;
      };
      context?: unknown;
      data?: unknown[];
      itemContent?: (index: number, item: unknown) => React.ReactNode;
    };
    const Header = components.Header ?? null;
    const Scroller = components.Scroller ?? 'div';
    const List = components.List ?? 'div';

    React.useImperativeHandle(ref, () => ({}), []);
    React.useEffect(() => {
      virtuosoState.lastProps = props;
    }, [props]);

    return (
      <Scroller context={context} data-testid="chat-scroll-container">
        {Header ? <Header context={context} /> : null}
        <List context={context}>
          {data.map((item, index) => (
            <React.Fragment key={(item as { key?: string }).key ?? index}>
              {itemContent?.(index, item)}
            </React.Fragment>
          ))}
        </List>
      </Scroller>
    );
  });

  return { Virtuoso };
});

const makeItems = (count: number, start = 1): ChatListItem[] => Array.from({ length: count }, (_, index) => ({
  type: 'activity',
  key: `item-${start + index}`,
}));

const chatListContext: ChatVirtuosoContext = {
  disableOverflowAnchor: false,
  horizontalOffsetPx: 0,
  setScrollElement: vi.fn(),
};

describe('ChatTranscriptList history pagination', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('debounces repeated top-reached events while prepended history settles', async () => {
    vi.useFakeTimers();
    const onLoadMoreHistory = vi.fn();
    const chatListRef = createRef<VirtuosoHandle | null>();

    const { rerender } = render(
      <ChatTranscriptList
        chatListContext={chatListContext}
        chatListItems={makeItems(50, 51)}
        chatListRef={chatListRef}
        currentSessionKey="agent:main:pagination-test"
        hasMoreHistory
        isEmpty={false}
        loadingMoreHistory={false}
        onLoadMoreHistory={onLoadMoreHistory}
        renderItem={(_, item) => <div>{item.key}</div>}
        setScrollContainerNode={vi.fn()}
        showSessionLoadingState={false}
      />,
    );

    await act(async () => {
      (virtuosoState.lastProps?.context as ChatVirtuosoContext).onTopBoundaryInteraction?.();
    });
    expect(onLoadMoreHistory).toHaveBeenCalledTimes(1);
    expect(virtuosoState.lastProps?.firstItemIndex).toBe(999_950);

    rerender(
      <ChatTranscriptList
        chatListContext={chatListContext}
        chatListItems={makeItems(50, 51)}
        chatListRef={chatListRef}
        currentSessionKey="agent:main:pagination-test-next"
        hasMoreHistory
        isEmpty={false}
        loadingMoreHistory={false}
        onLoadMoreHistory={onLoadMoreHistory}
        renderItem={(_, item) => <div>{item.key}</div>}
        setScrollContainerNode={vi.fn()}
        showSessionLoadingState={false}
      />,
    );

    await act(async () => {
      (virtuosoState.lastProps?.context as ChatVirtuosoContext).onTopBoundaryInteraction?.();
    });
    expect(onLoadMoreHistory).toHaveBeenCalledTimes(2);

    await act(async () => {
      (virtuosoState.lastProps?.context as ChatVirtuosoContext).onTopBoundaryInteraction?.();
    });
    expect(onLoadMoreHistory).toHaveBeenCalledTimes(2);

    rerender(
      <ChatTranscriptList
        chatListContext={chatListContext}
        chatListItems={makeItems(100, 1)}
        chatListRef={chatListRef}
        currentSessionKey="agent:main:pagination-test-next"
        hasMoreHistory
        isEmpty={false}
        loadingMoreHistory={false}
        onLoadMoreHistory={onLoadMoreHistory}
        renderItem={(_, item) => <div>{item.key}</div>}
        setScrollContainerNode={vi.fn()}
        showSessionLoadingState={false}
      />,
    );
    expect(virtuosoState.lastProps?.firstItemIndex).toBe(999_900);

    await act(async () => {
      (virtuosoState.lastProps?.context as ChatVirtuosoContext).onTopBoundaryInteraction?.();
    });

    expect(onLoadMoreHistory).toHaveBeenCalledTimes(2);

    await act(async () => {
      vi.advanceTimersByTime(301);
    });
    await act(async () => {
      (virtuosoState.lastProps?.context as ChatVirtuosoContext).onTopBoundaryInteraction?.();
    });

    expect(onLoadMoreHistory).toHaveBeenCalledTimes(3);

    rerender(
      <ChatTranscriptList
        chatListContext={chatListContext}
        chatListItems={makeItems(150, 1)}
        chatListRef={chatListRef}
        currentSessionKey="agent:main:pagination-test-next"
        hasMoreHistory={false}
        isEmpty={false}
        loadingMoreHistory={false}
        onLoadMoreHistory={onLoadMoreHistory}
        renderItem={(_, item) => <div>{item.key}</div>}
        setScrollContainerNode={vi.fn()}
        showSessionLoadingState={false}
      />,
    );

    expect(onLoadMoreHistory).toHaveBeenCalledTimes(3);
  });

  it('keeps firstItemIndex stable when new messages append at the bottom', () => {
    const onLoadMoreHistory = vi.fn();
    const chatListRef = createRef<VirtuosoHandle | null>();

    const { rerender } = render(
      <ChatTranscriptList
        chatListContext={chatListContext}
        chatListItems={makeItems(50, 1)}
        chatListRef={chatListRef}
        currentSessionKey="agent:main:append-test"
        hasMoreHistory
        isEmpty={false}
        loadingMoreHistory={false}
        onLoadMoreHistory={onLoadMoreHistory}
        renderItem={(_, item) => <div>{item.key}</div>}
        setScrollContainerNode={vi.fn()}
        showSessionLoadingState={false}
      />,
    );

    expect(virtuosoState.lastProps?.firstItemIndex).toBe(999_950);

    rerender(
      <ChatTranscriptList
        chatListContext={chatListContext}
        chatListItems={makeItems(51, 1)}
        chatListRef={chatListRef}
        currentSessionKey="agent:main:append-test"
        hasMoreHistory
        isEmpty={false}
        loadingMoreHistory={false}
        onLoadMoreHistory={onLoadMoreHistory}
        renderItem={(_, item) => <div>{item.key}</div>}
        setScrollContainerNode={vi.fn()}
        showSessionLoadingState={false}
      />,
    );

    expect(virtuosoState.lastProps?.firstItemIndex).toBe(999_950);
  });
});

import { Fragment, cloneElement, isValidElement, type ReactElement, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

export type SearchHighlightOptions = {
  query: string;
  active?: boolean;
  activeMatchOrdinal?: number | null;
};

function normalizeSearchHighlightQuery(query: string): string {
  return query.trim().toLocaleLowerCase();
}

function shouldSkipHighlightElement(element: ReactElement): boolean {
  const type = element.type;
  return type === 'code' || type === 'pre';
}

export function renderSearchHighlightedText(
  text: string,
  { query, active = false, activeMatchOrdinal = null }: SearchHighlightOptions,
  keyPrefix = 'search',
): ReactNode {
  const normalizedQuery = normalizeSearchHighlightQuery(query);
  if (!normalizedQuery) return text;

  const normalizedText = text.toLocaleLowerCase();
  const parts: ReactNode[] = [];
  let cursor = 0;
  let matchIndex = 0;

  while (cursor < text.length) {
    const nextIndex = normalizedText.indexOf(normalizedQuery, cursor);
    if (nextIndex < 0) {
      break;
    }

    if (nextIndex > cursor) {
      parts.push(text.slice(cursor, nextIndex));
    }

    const end = nextIndex + normalizedQuery.length;
    const matchIsActive = active && (
      activeMatchOrdinal == null || activeMatchOrdinal === matchIndex
    );
    parts.push(
      <mark
        key={`${keyPrefix}:${matchIndex}:${nextIndex}`}
        data-testid="chat-search-keyword-highlight"
        data-chat-search-keyword-active={matchIsActive ? 'true' : 'false'}
        className={cn(
          'rounded bg-sky-100/55 px-0.5 text-inherit decoration-clone box-decoration-clone dark:bg-sky-400/16',
          matchIsActive && 'rounded-md bg-sky-200/85 px-1 py-[0.5px] ring-1 ring-sky-300/80 shadow-[0_0_0_3px_rgba(14,165,233,0.14)] dark:bg-sky-300/26 dark:ring-sky-200/45 dark:shadow-[0_0_0_3px_rgba(125,211,252,0.12)]',
        )}
      >
        {text.slice(nextIndex, end)}
      </mark>,
    );
    cursor = end;
    matchIndex += 1;
  }

  if (matchIndex === 0) return text;
  if (cursor < text.length) {
    parts.push(text.slice(cursor));
  }

  return parts;
}

export function renderSearchHighlightedNode(
  node: ReactNode,
  options: SearchHighlightOptions,
  keyPrefix = 'search',
): ReactNode {
  if (typeof node === 'string') {
    return renderSearchHighlightedText(node, options, keyPrefix);
  }

  if (typeof node === 'number' || typeof node === 'bigint') {
    return renderSearchHighlightedText(String(node), options, keyPrefix);
  }

  if (Array.isArray(node)) {
    return node.map((child, index) => (
      <Fragment key={`${keyPrefix}:node:${index}`}>
        {renderSearchHighlightedNode(child, options, `${keyPrefix}:${index}`)}
      </Fragment>
    ));
  }

  if (isValidElement<{ children?: ReactNode }>(node)) {
    if (shouldSkipHighlightElement(node)) {
      return node;
    }

    const children = node.props.children;
    if (children == null) {
      return node;
    }

    return cloneElement(node, {
      children: renderSearchHighlightedNode(children, options, `${keyPrefix}:child`),
    });
  }

  return node;
}

import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  renderSearchHighlightedNode,
  renderSearchHighlightedText,
} from '@/pages/Chat/search-highlight';

describe('search highlight rendering', () => {
  it('highlights matches case-insensitively while preserving original text', () => {
    render(<p>{renderSearchHighlightedText('Needle and needle', { query: 'needle' })}</p>);

    const marks = screen.getAllByTestId('chat-search-keyword-highlight');
    expect(marks).toHaveLength(2);
    expect(marks[0]).toHaveTextContent('Needle');
    expect(marks[1]).toHaveTextContent('needle');
    expect(marks[0]).toHaveAttribute('data-chat-search-keyword-active', 'false');
  });

  it('uses active styling metadata for the focused message match', () => {
    render(<p>{renderSearchHighlightedText('Focus needle', { query: 'needle', active: true })}</p>);

    expect(screen.getByTestId('chat-search-keyword-highlight')).toHaveAttribute(
      'data-chat-search-keyword-active',
      'true',
    );
  });

  it('marks only the active occurrence when an ordinal is provided', () => {
    render(
      <p>
        {renderSearchHighlightedText('needle and needle', {
          query: 'needle',
          active: true,
          activeMatchOrdinal: 1,
        })}
      </p>,
    );

    const marks = screen.getAllByTestId('chat-search-keyword-highlight');
    expect(marks).toHaveLength(2);
    expect(marks[0]).toHaveAttribute('data-chat-search-keyword-active', 'false');
    expect(marks[1]).toHaveAttribute('data-chat-search-keyword-active', 'true');
  });

  it('returns unmarked text for empty and missing queries', () => {
    const { container, rerender } = render(<p>{renderSearchHighlightedText('No marks here', { query: '' })}</p>);
    expect(container.querySelector('mark')).toBeNull();

    rerender(<p>{renderSearchHighlightedText('No marks here', { query: 'needle' })}</p>);
    expect(container.querySelector('mark')).toBeNull();
  });

  it('does not highlight code descendants', () => {
    render(
      <p>
        {renderSearchHighlightedNode(
          <>
            visible needle <code>needle</code>
          </>,
          { query: 'needle' },
        )}
      </p>,
    );

    const marks = screen.getAllByTestId('chat-search-keyword-highlight');
    expect(marks).toHaveLength(1);
    expect(marks[0]).toHaveTextContent('needle');
    expect(screen.getByText('needle', { selector: 'code' }).querySelector('mark')).toBeNull();
  });
});

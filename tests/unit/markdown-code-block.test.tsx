import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { MarkdownCodeBlock } from '@/components/markdown/MarkdownCodeBlock';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
  }),
}));

describe('MarkdownCodeBlock', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('renders a copy button and copies fenced code content', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', {
      ...navigator,
      clipboard: { writeText },
    });

    render(
      <MarkdownCodeBlock copyContent={'const a = 1;\n'}>
        {'const a = 1;\n'}
      </MarkdownCodeBlock>,
    );

    fireEvent.click(screen.getByTestId('markdown-code-copy'));

    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith('const a = 1;\n');
    });
  });
});

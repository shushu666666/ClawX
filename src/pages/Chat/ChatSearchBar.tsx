import { useEffect, useRef, type KeyboardEvent } from 'react';
import { ChevronDown, ChevronUp, Search, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

type ChatSearchBarProps = {
  query: string;
  totalMatches: number;
  onChangeQuery: (query: string) => void;
  onClose: () => void;
  onNext: () => void;
  onPrevious: () => void;
  placeholder: string;
  resultLabel: string;
  previousLabel: string;
  nextLabel: string;
  closeLabel: string;
};

export function ChatSearchBar({
  query,
  totalMatches,
  onChangeQuery,
  onClose,
  onNext,
  onPrevious,
  placeholder,
  resultLabel,
  previousLabel,
  nextLabel,
  closeLabel,
}: ChatSearchBarProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const hasMatches = totalMatches > 0;

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      if (event.shiftKey) {
        onPrevious();
      } else {
        onNext();
      }
      return;
    }

    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
    }
  };

  return (
    <div
      data-testid="chat-search-bar"
      className="pointer-events-none absolute inset-x-0 top-14 z-[5] px-4 pt-2"
    >
      <div
        className={cn(
          'pointer-events-auto mx-auto flex max-w-xl items-center gap-2 rounded-2xl border border-black/8 bg-background/95 px-2.5 py-2 shadow-xl shadow-black/8 backdrop-blur-md',
          'dark:border-white/10 dark:bg-background/92 dark:shadow-black/30',
        )}
      >
        <Search className="ml-1 h-4 w-4 shrink-0 text-muted-foreground" />
        <Input
          ref={inputRef}
          type="text"
          value={query}
          onChange={(event) => onChangeQuery(event.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          aria-label={placeholder}
          data-testid="chat-search-input"
          className="h-8 border-0 bg-transparent px-1 shadow-none focus-visible:ring-0 focus-visible:ring-offset-0"
        />
        <div
          data-testid="chat-search-count"
          className="min-w-[3.75rem] shrink-0 text-center text-xs font-medium tabular-nums text-muted-foreground"
          aria-live="polite"
        >
          {resultLabel}
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={onPrevious}
          disabled={!hasMatches}
          aria-label={previousLabel}
          data-testid="chat-search-previous"
          className="h-8 w-8 rounded-xl"
        >
          <ChevronUp className="h-4 w-4" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={onNext}
          disabled={!hasMatches}
          aria-label={nextLabel}
          data-testid="chat-search-next"
          className="h-8 w-8 rounded-xl"
        >
          <ChevronDown className="h-4 w-4" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={onClose}
          aria-label={closeLabel}
          data-testid="chat-search-close"
          className="h-8 w-8 rounded-xl"
        >
          <X className="h-4 w-4" />
        </Button>
      </div>
    </div>
  );
}

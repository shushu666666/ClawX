import * as React from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Search, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

export interface SearchableSelectOption {
  value?: string;
  label: string;
  description?: string;
  disabled?: boolean;
  selectable?: boolean;
  children?: SearchableSelectOption[];
}

interface FlatOption {
  option: SearchableSelectOption;
  depth: number;
  key: string;
  path: string[];
  searchableText: string;
  selectable: boolean;
}

interface SearchableSelectProps {
  value?: string | null;
  options: SearchableSelectOption[];
  onValueChange: (value: string | null, option: SearchableSelectOption | null) => void;
  placeholder?: string;
  searchPlaceholder?: string;
  emptyText?: string;
  clearable?: boolean;
  disabled?: boolean;
  hideScrollbar?: boolean;
  dropdownMinWidth?: number;
  triggerContent?: React.ReactNode;
  triggerAriaLabel?: string;
  className?: string;
  triggerClassName?: string;
  dropdownClassName?: string;
  'data-testid'?: string;
}

function flattenOptions(
  options: SearchableSelectOption[],
  parentPath: string[] = [],
  depth = 0,
): FlatOption[] {
  return options.flatMap((option, index) => {
    const path = [...parentPath, option.label];
    const hasChildren = Boolean(option.children?.length);
    const selectable = option.selectable ?? Boolean(option.value && !hasChildren);
    const key = option.value || `${path.join('/')}:${index}`;
    const current: FlatOption = {
      option,
      depth,
      key,
      path,
      searchableText: [
        option.label,
        option.description,
        option.value,
        path.join(' '),
      ].filter(Boolean).join(' ').toLowerCase(),
      selectable,
    };

    return [
      current,
      ...flattenOptions(option.children || [], path, depth + 1),
    ];
  });
}

function findSelected(flatOptions: FlatOption[], value?: string | null) {
  if (!value) return null;
  return flatOptions.find((item) => item.option.value === value) || null;
}

export function SearchableSelect({
  value,
  options,
  onValueChange,
  placeholder = 'Select...',
  searchPlaceholder = 'Search...',
  emptyText = 'No options found',
  clearable = false,
  disabled = false,
  hideScrollbar = false,
  dropdownMinWidth = 0,
  triggerContent,
  triggerAriaLabel,
  className,
  triggerClassName,
  dropdownClassName,
  'data-testid': testId,
}: SearchableSelectProps) {
  const id = React.useId();
  const rootRef = React.useRef<HTMLDivElement>(null);
  const dropdownRef = React.useRef<HTMLDivElement>(null);
  const inputRef = React.useRef<HTMLInputElement>(null);
  const wasOpenRef = React.useRef(false);
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState('');
  const [dropdownPosition, setDropdownPosition] = React.useState<React.CSSProperties | null>(null);
  const flatOptions = React.useMemo(() => flattenOptions(options), [options]);
  const selected = React.useMemo(() => findSelected(flatOptions, value), [flatOptions, value]);
  const visibleOptions = React.useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    if (!normalizedQuery) return flatOptions;
    return flatOptions.filter((item) => item.searchableText.includes(normalizedQuery));
  }, [flatOptions, query]);
  const selectableVisibleOptions = React.useMemo(
    () => visibleOptions.filter((item) => item.selectable && !item.option.disabled && item.option.value),
    [visibleOptions],
  );
  const [activeKey, setActiveKey] = React.useState<string | null>(null);
  const selectedKey = selected?.key || null;

  React.useEffect(() => {
    if (!open) return;

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!rootRef.current?.contains(target) && !dropdownRef.current?.contains(target)) {
        setOpen(false);
      }
    };

    document.addEventListener('pointerdown', handlePointerDown);
    return () => document.removeEventListener('pointerdown', handlePointerDown);
  }, [open]);

  React.useLayoutEffect(() => {
    if (!open) return;

    const updateDropdownPosition = () => {
      const rect = rootRef.current?.getBoundingClientRect();
      if (!rect) return;
      const viewportPadding = 16;
      const width = Math.min(
        Math.max(rect.width, dropdownMinWidth),
        window.innerWidth - viewportPadding * 2,
      );
      const left = Math.min(
        Math.max(viewportPadding, rect.left),
        window.innerWidth - width - viewportPadding,
      );
      setDropdownPosition({
        left,
        top: rect.bottom + 6,
        width,
      });
    };

    updateDropdownPosition();
    window.addEventListener('resize', updateDropdownPosition);
    window.addEventListener('scroll', updateDropdownPosition, true);
    return () => {
      window.removeEventListener('resize', updateDropdownPosition);
      window.removeEventListener('scroll', updateDropdownPosition, true);
    };
  }, [dropdownMinWidth, open]);

  React.useEffect(() => {
    if (!open) {
      wasOpenRef.current = false;
      return;
    }
    if (wasOpenRef.current) return;
    wasOpenRef.current = true;
    setQuery('');
    setActiveKey(selectedKey || selectableVisibleOptions[0]?.key || null);
    window.setTimeout(() => inputRef.current?.focus(), 0);
  }, [open, selectableVisibleOptions, selectedKey]);

  React.useEffect(() => {
    if (!open) return;
    if (activeKey && selectableVisibleOptions.some((item) => item.key === activeKey)) return;
    setActiveKey(selectableVisibleOptions[0]?.key || null);
  }, [activeKey, open, selectableVisibleOptions]);

  const chooseOption = (item: FlatOption) => {
    if (!item.selectable || item.option.disabled || !item.option.value) return;
    onValueChange(item.option.value, item.option);
    setOpen(false);
  };

  const moveActive = (direction: 1 | -1) => {
    if (selectableVisibleOptions.length === 0) return;
    const currentIndex = selectableVisibleOptions.findIndex((item) => item.key === activeKey);
    const nextIndex = currentIndex < 0
      ? 0
      : (currentIndex + direction + selectableVisibleOptions.length) % selectableVisibleOptions.length;
    setActiveKey(selectableVisibleOptions[nextIndex].key);
    requestAnimationFrame(() => {
      document.getElementById(`${id}-${selectableVisibleOptions[nextIndex].key}`)
        ?.scrollIntoView({ block: 'nearest' });
    });
  };

  const handleKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      setOpen(false);
      return;
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      moveActive(1);
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      moveActive(-1);
      return;
    }
    if (event.key === 'Enter' && activeKey) {
      event.preventDefault();
      const active = selectableVisibleOptions.find((item) => item.key === activeKey);
      if (active) chooseOption(active);
    }
  };

  return (
    <div ref={rootRef} className={cn('relative w-full', className)} data-testid={testId}>
      <Button
        type="button"
        variant="outline"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={`${id}-listbox`}
        aria-label={triggerAriaLabel}
        onClick={() => setOpen((current) => !current)}
        className={cn(
          'h-10 w-full justify-between rounded-lg border-input bg-background px-3 text-left font-normal shadow-none transition-colors',
          'hover:bg-black/[0.04] focus-visible:ring-2 focus-visible:ring-black/10 dark:hover:bg-white/[0.08] dark:focus-visible:ring-white/14',
          !selected && 'text-muted-foreground',
          triggerClassName,
        )}
      >
        {triggerContent ?? (
          <>
            <span className="min-w-0 flex-1 truncate text-left">
              {selected?.option.label || placeholder}
            </span>
            <span className="ml-2 flex shrink-0 items-center gap-1">
              {clearable && selected && !disabled ? (
                <span
                  role="button"
                  tabIndex={-1}
                  aria-label="Clear selection"
                  className="rounded-sm p-0.5 text-muted-foreground transition-colors hover:bg-black/5 hover:text-foreground dark:hover:bg-white/10"
                  onClick={(event) => {
                    event.stopPropagation();
                    onValueChange(null, null);
                  }}
                >
                  <X className="h-3.5 w-3.5" />
                </span>
              ) : null}
              <ChevronDown className={cn('h-4 w-4 text-muted-foreground transition-transform duration-200', open && 'rotate-180')} />
            </span>
          </>
        )}
      </Button>

      {open && dropdownPosition && createPortal((
        <div
          ref={dropdownRef}
          className={cn(
            'fixed z-[100] overflow-hidden rounded-xl',
            'border border-black/10 bg-popover text-popover-foreground shadow-[0_12px_28px_rgba(15,23,42,0.14)]',
            'animate-in fade-in-0 zoom-in-[0.98] duration-150 ease-out',
            'dark:border-white/10 dark:shadow-[0_12px_28px_rgba(0,0,0,0.32)]',
            dropdownClassName,
          )}
          style={dropdownPosition}
          onKeyDown={handleKeyDown}
        >
          <div className="p-2">
            <div className="relative flex items-center">
              <Search className="pointer-events-none absolute left-3 h-4 w-4 text-muted-foreground" />
              <Input
                ref={inputRef}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={searchPlaceholder}
                className={cn(
                  'h-9 rounded-full border-[1.5px] border-black bg-background pl-9 text-[13px] shadow-none',
                  'focus-visible:border-black focus-visible:ring-0 focus-visible:ring-offset-0 dark:border-white/80 dark:focus-visible:border-white/80',
                )}
              />
            </div>
          </div>

          <div
            id={`${id}-listbox`}
            role="listbox"
            tabIndex={-1}
            aria-activedescendant={activeKey ? `${id}-${activeKey}` : undefined}
            className={cn(
              'max-h-72 overflow-y-auto p-1.5 outline-none',
              hideScrollbar && 'scrollbar-none',
            )}
          >
            {visibleOptions.length === 0 ? (
              <div className="px-3 py-6 text-center text-[13px] text-muted-foreground">
                {emptyText}
              </div>
            ) : visibleOptions.map((item) => {
              const isSelected = item.option.value === value;
              const isActive = item.key === activeKey;
              const canSelect = item.selectable && !item.option.disabled && item.option.value;
              return (
                <button
                  key={item.key}
                  id={`${id}-${item.key}`}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  disabled={!canSelect}
                  onMouseEnter={() => canSelect && setActiveKey(item.key)}
                  onClick={() => chooseOption(item)}
                  className={cn(
                    'flex min-h-10 w-full items-start gap-2 rounded-lg px-3 py-2 text-left text-[13px] transition-colors',
                    canSelect
                      ? 'text-foreground hover:bg-black/[0.04] dark:hover:bg-white/[0.08]'
                      : 'cursor-default text-muted-foreground/60',
                    isActive && canSelect && 'bg-black/[0.06] dark:bg-white/[0.10]',
                    isSelected && 'font-medium',
                  )}
                  style={{ paddingLeft: `${12 + item.depth * 18}px` }}
                >
                  <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center">
                    {isSelected ? (
                      <Check className="h-4 w-4" />
                    ) : null}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{item.option.label}</span>
                    {item.option.description ? (
                      <span className="mt-0.5 block truncate text-[12px] font-normal text-muted-foreground">
                        {item.option.description}
                      </span>
                    ) : null}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      ), document.body)}
    </div>
  );
}

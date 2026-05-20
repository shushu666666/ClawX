import { useEffect, useMemo, useRef, useState } from 'react';
import { Archive, Loader2, MessageSquare, Search, X } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { hostApiFetch } from '@/lib/host-api';
import { cn } from '@/lib/utils';

const DOUBLE_SHIFT_INTERVAL_MS = 350;
const GLOBAL_SEARCH_DEBOUNCE_MS = 180;
export const GLOBAL_SEARCH_ROUTE_STATE_KEY = 'globalSessionSearch';
export const OPEN_GLOBAL_SESSION_SEARCH_EVENT = 'clawx:open-global-session-search';

type GlobalSearchResult = {
  sessionKey: string;
  sessionLabel: string;
  archived: boolean;
  messageId?: string;
  role?: string;
  timestamp?: number;
  snippet: string;
};

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tagName = target.tagName.toLowerCase();
  if (tagName === 'input' || tagName === 'textarea') {
    return ((target as HTMLInputElement | HTMLTextAreaElement).value ?? '').trim().length > 0;
  }
  return tagName === 'select' || target.isContentEditable;
}

function formatResultTime(timestamp: number | undefined, locale: string): string {
  if (typeof timestamp !== 'number' || !Number.isFinite(timestamp)) return '';
  const ms = timestamp < 1e12 ? timestamp * 1000 : timestamp;
  try {
    return new Intl.DateTimeFormat(locale, {
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(ms));
  } catch {
    return new Date(ms).toLocaleString();
  }
}

export function GlobalSessionSearchDialog() {
  const { t, i18n } = useTranslation(['common', 'chat']);
  const navigate = useNavigate();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const lastShiftAtRef = useRef(0);
  const searchRequestIdRef = useRef(0);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState<GlobalSearchResult[]>([]);
  const trimmedQuery = query.trim();

  useEffect(() => {
    const handleKeyUp = (event: KeyboardEvent) => {
      const isShiftKey = event.key === 'Shift' || event.code === 'ShiftLeft' || event.code === 'ShiftRight';
      if (!isShiftKey || event.repeat || isEditableTarget(event.target)) return;

      const now = Date.now();
      if (now - lastShiftAtRef.current <= DOUBLE_SHIFT_INTERVAL_MS) {
        event.preventDefault();
        setOpen(true);
        lastShiftAtRef.current = 0;
        return;
      }

      lastShiftAtRef.current = now;
    };

    window.addEventListener('keyup', handleKeyUp);
    return () => window.removeEventListener('keyup', handleKeyUp);
  }, []);

  useEffect(() => {
    const handleOpen = () => setOpen(true);
    window.addEventListener(OPEN_GLOBAL_SESSION_SEARCH_EVENT, handleOpen);
    return () => window.removeEventListener(OPEN_GLOBAL_SESSION_SEARCH_EVENT, handleOpen);
  }, []);

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const requestId = searchRequestIdRef.current + 1;
    searchRequestIdRef.current = requestId;

    if (!trimmedQuery) {
      return;
    }

    const timer = window.setTimeout(() => {
      setLoading(true);
      void hostApiFetch<{ success?: boolean; results?: GlobalSearchResult[] }>('/api/sessions/search', {
        method: 'POST',
        body: JSON.stringify({
          query: trimmedQuery,
          includeArchived: true,
          limit: 50,
        }),
      })
        .then((response) => {
          if (searchRequestIdRef.current !== requestId) return;
          setResults(Array.isArray(response.results) ? response.results : []);
        })
        .catch(() => {
          if (searchRequestIdRef.current !== requestId) return;
          setResults([]);
        })
        .finally(() => {
          if (searchRequestIdRef.current === requestId) {
            setLoading(false);
          }
        });
    }, GLOBAL_SEARCH_DEBOUNCE_MS);

    return () => window.clearTimeout(timer);
  }, [open, trimmedQuery]);

  const resultSummary = useMemo(() => {
    if (!trimmedQuery) return t('chat:globalSearch.prompt', 'Type to search across all conversations');
    if (loading) return t('common:status.loading');
    return t('chat:globalSearch.count', '{{count}} results', { count: results.length });
  }, [loading, results.length, t, trimmedQuery]);

  const close = () => {
    setOpen(false);
    setQuery('');
    setResults([]);
    setLoading(false);
  };

  const handleQueryChange = (value: string) => {
    setQuery(value);
    if (!value.trim()) {
      searchRequestIdRef.current += 1;
      setResults([]);
      setLoading(false);
    }
  };

  const openResult = (result: GlobalSearchResult) => {
    const state = {
      [GLOBAL_SEARCH_ROUTE_STATE_KEY]: {
        query: trimmedQuery,
        messageId: result.messageId ?? null,
      },
    };

    close();
    if (result.archived) {
      const search = new URLSearchParams();
      if (trimmedQuery) search.set('q', trimmedQuery);
      if (result.messageId) search.set('message', result.messageId);
      navigate({
        pathname: `/settings/archives/${encodeURIComponent(result.sessionKey)}`,
        search: search.toString() ? `?${search.toString()}` : '',
      }, { state });
      return;
    }

    const search = new URLSearchParams({ session: result.sessionKey });
    navigate({
      pathname: '/',
      search: `?${search.toString()}`,
    }, { state });
  };

  if (!open) return null;

  return (
    <div
      data-testid="global-session-search-dialog"
      className="fixed inset-0 z-[100000] flex items-start justify-center bg-slate-950/34 px-4 pt-[11vh] backdrop-blur-sm dark:bg-black/62"
      role="dialog"
      aria-modal="true"
      aria-label={t('chat:globalSearch.title', 'Search conversations')}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) close();
      }}
    >
      <div className="w-full max-w-3xl overflow-hidden rounded-[28px] border border-black/8 bg-background shadow-2xl shadow-black/18 dark:border-white/10 dark:bg-card">
        <div className="flex items-center gap-3 border-b border-black/6 px-4 py-3 dark:border-white/10">
          <Search className="h-5 w-5 text-muted-foreground" />
          <Input
            ref={inputRef}
            value={query}
            onChange={(event) => handleQueryChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                event.preventDefault();
                close();
              }
            }}
            data-testid="global-session-search-input"
            placeholder={t('chat:globalSearch.placeholder', 'Search all conversations and archives')}
            className="h-11 border-0 bg-transparent px-0 text-[16px] shadow-none focus-visible:ring-0 focus-visible:ring-offset-0"
          />
          {loading ? <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" /> : null}
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={close}
            data-testid="global-session-search-close"
            className="h-9 w-9 rounded-full"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>

        <div className="flex items-center justify-between px-5 py-2 text-xs text-muted-foreground">
          <span data-testid="global-session-search-summary">{resultSummary}</span>
        </div>

        <div className="max-h-[58vh] overflow-y-auto px-3 pb-3">
          {results.length === 0 ? (
            <div data-testid="global-session-search-empty" className="px-6 py-12 text-center text-sm text-muted-foreground">
              {trimmedQuery
                ? t('chat:globalSearch.empty', 'No conversations match this search.')
                : t('chat:globalSearch.prompt', 'Type to search across all conversations')}
            </div>
          ) : (
            <div data-testid="global-session-search-results" className="space-y-1">
              {results.map((result, index) => (
                <button
                  key={`${result.sessionKey}:${result.messageId ?? index}:${result.snippet}`}
                  type="button"
                  data-testid={`global-session-search-result-${index}`}
                  onClick={() => openResult(result)}
                  className="group flex w-full gap-3 rounded-2xl px-3 py-3 text-left transition hover:bg-black/5 focus-visible:bg-black/5 focus-visible:outline-none dark:hover:bg-white/[0.06] dark:focus-visible:bg-white/[0.06]"
                >
                  <span className={cn(
                    'mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full',
                    result.archived ? 'bg-amber-500/12 text-amber-700 dark:text-amber-200' : 'bg-sky-500/12 text-sky-700 dark:text-sky-200',
                  )}>
                    {result.archived ? <Archive className="h-4 w-4" /> : <MessageSquare className="h-4 w-4" />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex min-w-0 items-center gap-2">
                      <span className="truncate text-sm font-semibold text-foreground">{result.sessionLabel || result.sessionKey}</span>
                      <span className={cn(
                        'shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium',
                        result.archived ? 'bg-amber-500/12 text-amber-700 dark:text-amber-200' : 'bg-sky-500/12 text-sky-700 dark:text-sky-200',
                      )}>
                        {result.archived
                          ? t('chat:globalSearch.archived', 'Archived conversations')
                          : t('chat:globalSearch.active', 'Recent conversations')}
                      </span>
                      {result.timestamp ? (
                        <span className="ml-auto shrink-0 text-[11px] text-muted-foreground">
                          {formatResultTime(result.timestamp, i18n.resolvedLanguage || i18n.language || 'zh-CN')}
                        </span>
                      ) : null}
                    </span>
                    <span className="mt-1 line-clamp-2 text-sm leading-6 text-muted-foreground">
                      {result.snippet}
                    </span>
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

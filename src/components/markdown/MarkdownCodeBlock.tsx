import {
  useCallback,
  useState,
  isValidElement,
  type ComponentPropsWithoutRef,
  type MouseEvent,
  type ReactNode,
} from 'react';
import { Check, Copy } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';

function extractReactNodeText(node: ReactNode): string {
  if (node == null || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number' || typeof node === 'bigint') {
    return String(node);
  }
  if (Array.isArray(node)) {
    return node.map((child) => extractReactNodeText(child)).join('');
  }
  if (isValidElement<{ children?: ReactNode }>(node)) {
    return extractReactNodeText(node.props.children);
  }
  return '';
}

export type MarkdownCodeBlockProps = {
  children: ReactNode;
  copyContent?: string;
  codeClassName?: string;
  codeProps?: ComponentPropsWithoutRef<'code'>;
  preClassName?: string;
  anchorProps?: Record<string, string | undefined>;
};

/** 带右上角复制按钮的 Markdown 围栏代码块容器 */
export function MarkdownCodeBlock({
  children,
  copyContent,
  codeClassName,
  codeProps,
  preClassName,
  anchorProps,
}: MarkdownCodeBlockProps) {
  const { t } = useTranslation('chat');
  const [copied, setCopied] = useState(false);
  const textToCopy = copyContent ?? extractReactNodeText(children);

  const handleCopy = useCallback(async (event: MouseEvent<HTMLButtonElement>) => {
    event.preventDefault();
    event.stopPropagation();
    if (!textToCopy) return;

    try {
      await navigator.clipboard.writeText(textToCopy);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch (error) {
      toast.error(t('markdown.copyCodeFailed', {
        error: error instanceof Error ? error.message : String(error),
      }));
    }
  }, [t, textToCopy]);

  return (
    <div className="relative max-w-full">
      <button
        type="button"
        data-testid="markdown-code-copy"
        aria-label={t('markdown.copyCode')}
        onClick={(event) => void handleCopy(event)}
        className={cn(
          'absolute right-2 top-2 z-10 flex h-7 w-7 items-center justify-center rounded-md',
          'text-slate-500 transition-colors hover:bg-slate-300/35 hover:text-slate-800',
          'dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-slate-100',
        )}
      >
        {copied
          ? <Check className="h-3.5 w-3.5 text-green-500" />
          : <Copy className="h-3.5 w-3.5" />}
      </button>
      <pre
        {...anchorProps}
        className={cn(
          'max-w-full overflow-x-auto rounded-lg border border-slate-300/70 bg-slate-200/85 px-3.5 py-3 pr-11 text-slate-800 shadow-sm',
          'dark:border-slate-600/60 dark:bg-slate-800/45 dark:text-slate-100',
          preClassName,
        )}
      >
        {codeClassName
          ? (
            <code className={codeClassName} {...codeProps}>
              {children}
            </code>
          )
          : children}
      </pre>
    </div>
  );
}

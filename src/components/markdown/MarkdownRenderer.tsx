import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { ComponentProps, MouseEvent } from 'react';
import { normalizeExternalHttpUrl } from './markdown-links';

export type MarkdownComponents = NonNullable<ComponentProps<typeof ReactMarkdown>['components']>;

const defaultMarkdownComponents: MarkdownComponents = {
  a({ href, children, node: _node, ...props }) {
    const externalHref = normalizeExternalHttpUrl(href) ?? undefined;

    const handleClick = (event: MouseEvent<HTMLAnchorElement>) => {
      if (!externalHref) {
        event.preventDefault();
        return;
      }

      event.preventDefault();
      void window.electron?.openExternal?.(externalHref);
    };

    return (
      <a
        {...props}
        href={externalHref}
        target={externalHref ? '_blank' : undefined}
        rel={externalHref ? 'noopener noreferrer' : undefined}
        onClick={handleClick}
      >
        {children}
      </a>
    );
  },
};

/** Wraps react-markdown; call sites own markdown-specific styling and code/pre overrides. */
export function MarkdownRenderer({
  content,
  components,
}: {
  content: string;
  components?: MarkdownComponents;
}) {
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      urlTransform={(url) => url}
      components={{ ...defaultMarkdownComponents, ...components }}
    >
      {content}
    </ReactMarkdown>
  );
}

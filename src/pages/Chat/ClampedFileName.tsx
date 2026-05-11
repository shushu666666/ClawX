import { useLayoutEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';
import {
  splitFileNameLines,
  type SplitFileNameLinesResult,
} from './file-name-layout';

const SECOND_LINE_META_GAP = 8;
const MIN_FADE_WIDTH = 40;

interface ClampedFileNameProps {
  text: string;
  metaText?: string;
  collapseToSingleLine?: boolean;
  textClassName?: string;
  metaClassName?: string;
  containerClassName?: string;
  fadeTestId?: string;
  textTestId?: string;
}

interface FileNameLayoutState extends SplitFileNameLinesResult {
  metaWidth: number;
  isSingleLine: boolean;
}

export function ClampedFileName({
  text,
  metaText,
  collapseToSingleLine = false,
  textClassName,
  metaClassName,
  containerClassName,
  fadeTestId,
  textTestId,
}: ClampedFileNameProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const metaRef = useRef<HTMLSpanElement | null>(null);
  const measureRef = useRef<HTMLSpanElement | null>(null);
  const [layout, setLayout] = useState<FileNameLayoutState>({
    firstLine: text,
    secondLine: '',
    truncated: false,
    metaWidth: 0,
    isSingleLine: false,
  });

  useLayoutEffect(() => {
    const containerElement = containerRef.current;
    const measureElement = measureRef.current;
    if (!containerElement || !measureElement) {
      return;
    }

    let frameId = 0;
    const measureWidth = (value: string) => {
      measureElement.textContent = value || ' ';
      return measureElement.getBoundingClientRect().width;
    };

    const updateLayout = () => {
      frameId = 0;

      const containerWidth = Math.floor(containerElement.getBoundingClientRect().width);
      if (containerWidth <= 0) {
        return;
      }

      const metaWidth = metaText && metaRef.current
        ? Math.ceil(metaRef.current.getBoundingClientRect().width)
        : 0;
      const reservedSecondLineWidth = metaWidth > 0
        ? metaWidth + SECOND_LINE_META_GAP
        : 0;
      const singleLineWidth = Math.max(0, containerWidth - reservedSecondLineWidth);
      const isSingleLine = collapseToSingleLine
        && measureWidth(text) <= (metaWidth > 0 ? singleLineWidth : containerWidth);

      const nextLayout = isSingleLine
        ? {
          firstLine: text,
          secondLine: '',
          truncated: false,
        }
        : splitFileNameLines({
          text,
          firstLineWidth: containerWidth,
          secondLineWidth: Math.max(0, containerWidth - reservedSecondLineWidth),
          measureWidth,
        });

      setLayout((current) => {
        if (
          current.firstLine === nextLayout.firstLine
          && current.secondLine === nextLayout.secondLine
          && current.truncated === nextLayout.truncated
          && current.metaWidth === metaWidth
          && current.isSingleLine === isSingleLine
        ) {
          return current;
        }

        return {
          ...nextLayout,
          metaWidth,
          isSingleLine,
        };
      });
    };

    const scheduleMeasure = () => {
      if (frameId) {
        cancelAnimationFrame(frameId);
      }
      frameId = requestAnimationFrame(updateLayout);
    };

    scheduleMeasure();

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => {
        scheduleMeasure();
      });
      resizeObserver.observe(containerElement);
      if (metaRef.current) {
        resizeObserver.observe(metaRef.current);
      }
    }

    window.addEventListener('resize', scheduleMeasure);

    return () => {
      if (frameId) {
        cancelAnimationFrame(frameId);
      }
      resizeObserver?.disconnect();
      window.removeEventListener('resize', scheduleMeasure);
    };
  }, [collapseToSingleLine, metaText, text]);

  const fadeWidth = Math.max(
    MIN_FADE_WIDTH,
    Math.min(72, layout.metaWidth > 0 ? layout.metaWidth + 18 : MIN_FADE_WIDTH),
  );

  return (
    <div
      ref={containerRef}
      data-testid={textTestId}
      className={cn('relative min-w-0 overflow-hidden', containerClassName)}
      title={text}
    >
      <span
        ref={measureRef}
        aria-hidden="true"
        className={cn(
          'pointer-events-none invisible absolute left-0 top-0 -z-10 whitespace-pre',
          textClassName,
        )}
      />
      <div className={cn('flex h-full min-w-0', layout.isSingleLine ? 'items-center' : 'flex-col justify-between')}>
        {layout.isSingleLine ? (
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <p
              data-testid={textTestId ? `${textTestId}-first-line` : undefined}
              className={cn(
                'min-w-0 flex-1 overflow-hidden whitespace-nowrap text-ellipsis',
                textClassName,
              )}
            >
              {layout.firstLine}
            </p>
            {metaText ? (
              <span
                ref={metaRef}
                data-testid={textTestId ? `${textTestId}-meta` : undefined}
                className={cn(
                  'shrink-0 whitespace-nowrap text-muted-foreground',
                  metaClassName,
                )}
              >
                {metaText}
              </span>
            ) : null}
          </div>
        ) : (
          <>
            <p
              data-testid={textTestId ? `${textTestId}-first-line` : undefined}
              className={cn(
                'min-w-0 overflow-hidden whitespace-nowrap text-ellipsis',
                textClassName,
              )}
            >
              {layout.firstLine}
            </p>
            <div className="flex min-w-0 items-center gap-2">
              <div className="relative min-w-0 flex-1">
                <p
                  data-testid={textTestId ? `${textTestId}-second-line` : undefined}
                  className={cn(
                    'min-w-0 overflow-hidden whitespace-nowrap text-ellipsis',
                    textClassName,
                  )}
                >
                  {layout.secondLine}
                </p>
                {layout.truncated ? (
                  <div
                    aria-hidden="true"
                    data-testid={fadeTestId}
                    className="pointer-events-none absolute inset-y-0 right-0 bg-gradient-to-l from-white/95 via-white/78 to-transparent dark:from-slate-950/94 dark:via-slate-950/76"
                    style={{ width: `${fadeWidth}px` }}
                  />
                ) : null}
              </div>
              {metaText ? (
                <span
                  ref={metaRef}
                  data-testid={textTestId ? `${textTestId}-meta` : undefined}
                  className={cn(
                    'shrink-0 whitespace-nowrap text-muted-foreground',
                    metaClassName,
                  )}
                >
                  {metaText}
                </span>
              ) : null}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

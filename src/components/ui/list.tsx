import * as React from 'react';
import { cn } from '@/lib/utils';

type ListProps = React.HTMLAttributes<HTMLDivElement>;

const List = React.forwardRef<HTMLDivElement, ListProps>(
  ({ className, ...props }, ref) => (
    <div
      ref={ref}
      className={cn(
        'overflow-hidden rounded-xl border border-[#e2e8f0] bg-white shadow-sm dark:border-white/10 dark:bg-white/[0.05]',
        className,
      )}
      {...props}
    />
  ),
);
List.displayName = 'List';

type ListItemProps = React.HTMLAttributes<HTMLDivElement> & {
  interactive?: boolean;
};

const ListItem = React.forwardRef<HTMLDivElement, ListItemProps>(
  ({ className, interactive = false, ...props }, ref) => (
    <div
      ref={ref}
      className={cn(
        'flex min-w-0 items-start gap-3 border-b border-[#edf1f6] px-4 py-3 last:border-b-0 dark:border-white/10',
        interactive && 'cursor-pointer transition-colors hover:bg-slate-50 dark:hover:bg-white/[0.06]',
        className,
      )}
      {...props}
    />
  ),
);
ListItem.displayName = 'ListItem';

const ListHeader = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  ({ className, ...props }, ref) => (
    <div
      ref={ref}
      className={cn('flex min-w-0 items-center gap-3 border-b border-[#edf1f6] bg-slate-50/80 px-4 py-2.5 text-[12px] font-semibold text-[#64748b] dark:border-white/10 dark:bg-white/[0.04] dark:text-white/55', className)}
      {...props}
    />
  ),
);
ListHeader.displayName = 'ListHeader';

const ListBody = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  ({ className, ...props }, ref) => (
    <div ref={ref} className={cn('min-h-0 overflow-y-auto', className)} {...props} />
  ),
);
ListBody.displayName = 'ListBody';

const ListItemLeading = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  ({ className, ...props }, ref) => (
    <div
      ref={ref}
      className={cn('flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-50 text-slate-500 dark:bg-white/10 dark:text-white/70', className)}
      {...props}
    />
  ),
);
ListItemLeading.displayName = 'ListItemLeading';

const ListItemContent = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  ({ className, ...props }, ref) => (
    <div ref={ref} className={cn('min-w-0 flex-1', className)} {...props} />
  ),
);
ListItemContent.displayName = 'ListItemContent';

const ListItemTitle = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  ({ className, ...props }, ref) => (
    <div
      ref={ref}
      className={cn('min-w-0 truncate text-[14px] font-semibold text-[#334155] dark:text-foreground', className)}
      {...props}
    />
  ),
);
ListItemTitle.displayName = 'ListItemTitle';

const ListItemDescription = React.forwardRef<HTMLParagraphElement, React.HTMLAttributes<HTMLParagraphElement>>(
  ({ className, ...props }, ref) => (
    <p
      ref={ref}
      className={cn('mt-1 line-clamp-2 text-[12px] leading-5 text-[#64748b] dark:text-white/55', className)}
      {...props}
    />
  ),
);
ListItemDescription.displayName = 'ListItemDescription';

const ListItemTrailing = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  ({ className, ...props }, ref) => (
    <div
      ref={ref}
      className={cn('ml-auto flex shrink-0 items-center gap-2', className)}
      {...props}
    />
  ),
);
ListItemTrailing.displayName = 'ListItemTrailing';

const ListEmpty = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  ({ className, ...props }, ref) => (
    <div
      ref={ref}
      className={cn('px-4 py-4 text-[13px] text-[#64748b] dark:text-white/55', className)}
      {...props}
    />
  ),
);
ListEmpty.displayName = 'ListEmpty';

export {
  List,
  ListBody,
  ListEmpty,
  ListHeader,
  ListItem,
  ListItemContent,
  ListItemDescription,
  ListItemLeading,
  ListItemTitle,
  ListItemTrailing,
};

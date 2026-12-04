import { cn } from '@/lib/utils';

/** A small red count for a navigation item ("3 unread"). Renders nothing for 0 or no value, so callers can pass it blindly. */
export default function NavBadge({ n, className }: { n?: number; className?: string }) {
  if (!n || n < 1) return null;
  return (
    <span aria-label={`${n} unread`} className={cn('inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-redpen px-1 text-[10px] font-bold leading-none text-white', className)}>
      {n > 99 ? '99+' : n}
    </span>
  );
}

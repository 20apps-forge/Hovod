import type { HTMLAttributes } from 'react';
import { cn } from '../../lib/cn.js';

export type SkeletonProps = HTMLAttributes<HTMLDivElement>;

export function Skeleton({ className, ...props }: SkeletonProps) {
  return (
    <div
      className={cn(
        'animate-pulse rounded-[var(--sd-radius-md)] bg-[var(--sd-surface-muted)]',
        className,
      )}
      aria-hidden="true"
      {...props}
    />
  );
}

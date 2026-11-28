import type { HTMLAttributes } from 'react';
import { cn } from '../../lib/cn.js';

export interface CardProps extends HTMLAttributes<HTMLDivElement> {
  interactive?: boolean;
  padded?: boolean;
}

export function Card({
  interactive = false,
  padded = true,
  className,
  children,
  ...props
}: CardProps) {
  return (
    <div
      className={cn(
        'rounded-[var(--sd-radius-md)] bg-[var(--sd-surface)] border border-[var(--sd-border)] shadow-none',
        padded && 'p-3',
        interactive && 'transition-colors hover:bg-[var(--sd-surface-hover)] hover:border-[var(--sd-border-strong)] cursor-pointer',
        className,
      )}
      {...props}
    >
      {children}
    </div>
  );
}

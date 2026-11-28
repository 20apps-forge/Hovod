import type { HTMLAttributes } from 'react';
import { cn } from '../../lib/cn.js';

export type BadgeVariant = 'neutral' | 'accent' | 'success' | 'warning' | 'danger';

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  variant?: BadgeVariant;
}

const VARIANT_CLASSES: Record<BadgeVariant, string> = {
  neutral: 'bg-[var(--sd-surface-muted)] text-[var(--sd-text-muted)] border-[var(--sd-border)]',
  accent: 'bg-[var(--sd-accent-soft)] text-[var(--sd-accent)] border-[var(--sd-border)]',
  success: 'bg-[var(--sd-success-soft)] text-[var(--sd-success)] border-[var(--sd-border)]',
  warning: 'bg-[var(--sd-warning-soft)] text-[var(--sd-warning)] border-[var(--sd-border)]',
  danger: 'bg-[var(--sd-danger-soft)] text-[var(--sd-danger)] border-[var(--sd-border)]',
};

export function Badge({ variant = 'neutral', className, children, ...props }: BadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center px-1.5 py-0.5 text-[11px] font-medium leading-tight border rounded-[var(--sd-radius-sm)] whitespace-nowrap',
        VARIANT_CLASSES[variant],
        className,
      )}
      {...props}
    >
      {children}
    </span>
  );
}

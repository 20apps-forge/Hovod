import type { HTMLAttributes } from 'react';
import { cn } from '../../lib/cn.js';

export type AlertVariant = 'info' | 'success' | 'warning' | 'danger';

export interface AlertProps extends HTMLAttributes<HTMLDivElement> {
  variant?: AlertVariant;
}

const ALERT_CLASSES: Record<AlertVariant, string> = {
  info: 'bg-[var(--sd-accent-soft)] text-[var(--sd-accent)] border-[var(--sd-border)]',
  success: 'bg-[var(--sd-success-soft)] text-[var(--sd-success)] border-[var(--sd-border)]',
  warning: 'bg-[var(--sd-warning-soft)] text-[var(--sd-warning)] border-[var(--sd-border)]',
  danger: 'bg-[var(--sd-danger-soft)] text-[var(--sd-danger)] border-[var(--sd-border)]',
};

export function Alert({ variant = 'info', className, children, ...props }: AlertProps) {
  return (
    <div
      role="alert"
      className={cn(
        'px-3 py-2 text-xs font-medium border rounded-[var(--sd-radius-md)] flex items-center justify-between gap-2',
        ALERT_CLASSES[variant],
        className,
      )}
      {...props}
    >
      {children}
    </div>
  );
}

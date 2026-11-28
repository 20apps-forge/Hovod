import type { ButtonHTMLAttributes } from 'react';
import { cn } from '../../lib/cn.js';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'lg';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  active?: boolean;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'bg-[var(--sd-accent)] text-[var(--sd-accent-text)] border border-transparent hover:bg-[var(--sd-accent-hover)]',
  secondary:
    'bg-[var(--sd-surface)] text-[var(--sd-text)] border border-[var(--sd-border)] hover:bg-[var(--sd-surface-hover)] hover:border-[var(--sd-border-strong)]',
  ghost:
    'bg-transparent text-[var(--sd-text-muted)] border border-transparent hover:bg-[var(--sd-surface-hover)] hover:text-[var(--sd-text)]',
  danger:
    'bg-[var(--sd-danger-soft)] text-[var(--sd-danger)] border border-[var(--sd-border)] hover:border-[var(--sd-danger)]',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'h-7 px-2.5 text-xs',
  md: 'h-8 px-3 text-[13px]',
  lg: 'h-9 px-4 text-sm',
};

export function Button({
  variant = 'secondary',
  size = 'md',
  active = false,
  className,
  type = 'button',
  children,
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={cn(
        'inline-flex items-center justify-center gap-1.5 font-medium rounded-[var(--sd-radius-md)] shadow-none transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap',
        VARIANT_CLASSES[variant],
        SIZE_CLASSES[size],
        active && variant !== 'primary' && 'bg-[var(--sd-accent-soft)] text-[var(--sd-accent)] border-[var(--sd-accent)]',
        className,
      )}
      {...props}
    >
      {children}
    </button>
  );
}

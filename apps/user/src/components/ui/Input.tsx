import type { InputHTMLAttributes, ReactNode } from 'react';
import { cn } from '../../lib/cn.js';

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  leadingIcon?: ReactNode;
  trailingAction?: ReactNode;
}

export function Input({
  label,
  error,
  leadingIcon,
  trailingAction,
  className,
  id,
  ...props
}: InputProps) {
  return (
    <div className="w-full space-y-1">
      {label && (
        <label htmlFor={id} className="block text-xs font-medium text-[var(--sd-text-muted)]">
          {label}
        </label>
      )}
      <div className="relative flex items-center">
        {leadingIcon && (
          <span className="pointer-events-none absolute left-2.5 flex items-center text-[var(--sd-text-subtle)]">
            {leadingIcon}
          </span>
        )}
        <input
          id={id}
          className={cn(
            'w-full h-8 rounded-[var(--sd-radius-md)] bg-[var(--sd-surface)] border border-[var(--sd-border)] text-[13px] text-[var(--sd-text)] placeholder:text-[var(--sd-text-subtle)] outline-none shadow-none transition-colors focus:border-[var(--sd-accent)]',
            leadingIcon ? 'pl-8' : 'px-3',
            trailingAction ? 'pr-8' : 'pr-3',
            error && 'border-[var(--sd-danger)]',
            className,
          )}
          {...props}
        />
        {trailingAction && (
          <span className="absolute right-2 flex items-center">
            {trailingAction}
          </span>
        )}
      </div>
      {error && <p className="text-xs text-[var(--sd-danger)]">{error}</p>}
    </div>
  );
}

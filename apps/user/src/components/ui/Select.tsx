import type { SelectHTMLAttributes } from 'react';
import { cn } from '../../lib/cn.js';

export interface SelectOption {
  label: string;
  value: string;
}

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  options: SelectOption[];
}

export function Select({ label, options, className, id, ...props }: SelectProps) {
  return (
    <div className="space-y-1">
      {label && (
        <label htmlFor={id} className="block text-xs font-medium text-[var(--sd-text-muted)]">
          {label}
        </label>
      )}
      <select
        id={id}
        className={cn(
          'h-8 px-2.5 rounded-[var(--sd-radius-md)] bg-[var(--sd-surface)] border border-[var(--sd-border)] text-[13px] text-[var(--sd-text)] outline-none shadow-none transition-colors focus:border-[var(--sd-accent)] cursor-pointer',
          className,
        )}
        {...props}
      >
        {options.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>
    </div>
  );
}

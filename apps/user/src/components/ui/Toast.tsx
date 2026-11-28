import { cn } from '../../lib/cn.js';

export type ToastVariant = 'info' | 'success' | 'error';

export interface ToastItem {
  id: number;
  message: string;
  variant: ToastVariant;
}

interface ToastStackProps {
  toasts: ToastItem[];
  onDismiss: (id: number) => void;
}

const DOT_COLOR: Record<ToastVariant, string> = {
  info: 'bg-[var(--sd-accent)]',
  success: 'bg-[var(--sd-success)]',
  error: 'bg-[var(--sd-danger)]',
};

export function ToastStack({ toasts, onDismiss }: ToastStackProps) {
  if (toasts.length === 0) return null;

  return (
    <div
      className="fixed bottom-16 md:bottom-4 left-1/2 -translate-x-1/2 z-[100] flex flex-col items-center gap-1.5 pointer-events-none px-3 w-full max-w-md"
      aria-live="polite"
      aria-atomic="true"
    >
      {toasts.map((item) => (
        <div
          key={item.id}
          role="status"
          data-testid="sd-toast"
          className={cn(
            'pointer-events-auto flex items-center justify-between gap-3 w-auto max-w-full px-3 py-2 rounded-[var(--sd-radius-md)] bg-[var(--sd-surface)] border border-[var(--sd-border-strong)] text-xs font-medium text-[var(--sd-text)] shadow-none',
          )}
        >
          <span className="flex items-center gap-2 min-w-0">
            <span className={cn('w-2 h-2 rounded-[var(--sd-radius-sm)] shrink-0', DOT_COLOR[item.variant])} />
            <span className="truncate">{item.message}</span>
          </span>
          <button
            type="button"
            onClick={() => onDismiss(item.id)}
            aria-label="Dismiss notification"
            className="text-[var(--sd-text-muted)] hover:text-[var(--sd-text)] text-xs px-1 cursor-pointer shrink-0"
          >
            ×
          </button>
        </div>
      ))}
    </div>
  );
}

import type { ReactNode } from 'react';
import { Card } from './Card.js';

export interface EmptyStateProps {
  icon?: ReactNode;
  title: string;
  action?: ReactNode;
  className?: string;
}

export function EmptyState({ icon, title, action, className }: EmptyStateProps) {
  return (
    <Card className={className}>
      <div className="py-10 px-4 flex flex-col items-center justify-center text-center gap-3">
        {icon && (
          <div className="w-9 h-9 rounded-[var(--sd-radius-md)] bg-[var(--sd-surface-muted)] border border-[var(--sd-border)] flex items-center justify-center text-[var(--sd-text-muted)]">
            {icon}
          </div>
        )}
        <p className="text-sm font-medium text-[var(--sd-text)]">{title}</p>
        {action && <div className="flex items-center gap-2">{action}</div>}
      </div>
    </Card>
  );
}

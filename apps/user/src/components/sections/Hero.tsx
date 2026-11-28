import type { ReactNode } from 'react';
import { Card } from '../ui/index.js';

export interface HeroProps {
  title: string;
  actions?: ReactNode;
}

export function Hero({ title, actions }: HeroProps) {
  return (
    <Card className="flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-base font-medium text-[var(--sd-text)] truncate">{title}</h1>
      {actions && <div className="flex items-center gap-2 shrink-0">{actions}</div>}
    </Card>
  );
}

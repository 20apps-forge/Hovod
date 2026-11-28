import { Card } from '../ui/index.js';

export interface FeatureItem {
  id: string;
  label: string;
  value: string;
}

export interface FeaturesProps {
  items: FeatureItem[];
}

export function Features({ items }: FeaturesProps) {
  return (
    <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
      {items.map((item) => (
        <Card key={item.id} className="flex items-center justify-between gap-2">
          <span className="text-xs text-[var(--sd-text-muted)] truncate">{item.label}</span>
          <span className="text-sm font-medium text-[var(--sd-text)] shrink-0">{item.value}</span>
        </Card>
      ))}
    </section>
  );
}

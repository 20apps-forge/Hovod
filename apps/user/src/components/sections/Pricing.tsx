import { Button, Card } from '../ui/index.js';

export interface PricingTier {
  id: string;
  name: string;
  price: string;
  ctaLabel: string;
}

export interface PricingProps {
  tiers: PricingTier[];
  onSelect?: (tier: PricingTier) => void;
}

export function Pricing({ tiers, onSelect }: PricingProps) {
  return (
    <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
      {tiers.map((tier) => (
        <Card key={tier.id} className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-medium text-[var(--sd-text)] truncate">{tier.name}</p>
            <p className="text-xs text-[var(--sd-text-muted)]">{tier.price}</p>
          </div>
          <Button variant="primary" size="sm" onClick={() => onSelect?.(tier)}>
            {tier.ctaLabel}
          </Button>
        </Card>
      ))}
    </section>
  );
}

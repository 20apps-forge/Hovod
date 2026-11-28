import { PORTAL_CATEGORY_TABS, normalizeCategorySlug } from '@hovod/db/constants';
import { cn } from '../../lib/cn.js';

export const STREAM_DOCK_CATEGORIES = PORTAL_CATEGORY_TABS;

export interface CategoryTab {
  slug: string;
  label: string;
  count?: number;
}

export interface CategoryStripProps {
  categories: CategoryTab[];
  activeSlug: string;
  onSelect: (slug: string) => void;
  className?: string;
}

export function CategoryStrip({ categories, activeSlug, onSelect, className }: CategoryStripProps) {
  const normalizedActive = normalizeCategorySlug(activeSlug || 'all');

  return (
    <div
      data-testid="category-strip"
      className={cn(
        'sticky top-0 z-30 bg-[var(--sd-bg)]/95 backdrop-blur-md border-b border-[var(--sd-border)]',
        className,
      )}
    >
      <div
        id="pills"
        className="mx-auto max-w-[1800px] flex items-center gap-1.5 px-2.5 sm:px-4 py-1.5 sm:py-2 overflow-x-auto no-scrollbar"
      >
        {categories.map((cat) => {
          const normalizedCat = normalizeCategorySlug(cat.slug);
          const isActive = normalizedCat === normalizedActive;
          const isPaid = normalizedCat === 'paid';
          const isFree = normalizedCat === 'free';

          return (
            <button
              key={cat.slug}
              type="button"
              data-cat={cat.label}
              onClick={() => onSelect(cat.slug)}
              className={cn(
                'h-7 px-3 rounded-[var(--sd-radius-md)] border text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer inline-flex items-center gap-1.5 shrink-0',
                isActive && isPaid
                  ? 'bg-[var(--sd-warning)] text-[#0f0f0f] border-transparent'
                  : isActive && isFree
                    ? 'bg-[var(--sd-success-text)] text-[#0f0f0f] border-transparent'
                    : isActive
                      ? 'bg-[var(--sd-pill-active-bg)] text-[var(--sd-pill-active-text)] border-transparent'
                      : isPaid
                        ? 'bg-[var(--sd-surface)] text-[var(--sd-warning-text)] border-[var(--sd-border)] hover:bg-[var(--sd-surface-hover)]'
                        : isFree
                          ? 'bg-[var(--sd-surface)] text-[var(--sd-success-text)] border-[var(--sd-border)] hover:bg-[var(--sd-surface-hover)]'
                          : 'bg-[var(--sd-surface)] text-[var(--sd-text-muted)] border-[var(--sd-border)] hover:bg-[var(--sd-surface-hover)] hover:text-[var(--sd-text)]',
              )}
            >
              <span>{cat.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

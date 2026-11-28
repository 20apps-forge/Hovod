import { cn } from '../../lib/cn.js';

export const STREAM_DOCK_CATEGORIES = [
  'All',
  'Newest',
  'Popular',
  '4K',
  'Short',
  'Free',
  'Paid',
  'Featured',
  'Music',
  'Gaming',
  'Tech',
  'Sports',
  'Travel',
  'Food',
  'Science',
  'Education',
] as const;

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
  return (
    <div
      className={cn(
        'sticky top-14 z-30 bg-[var(--sd-bg)]/95 backdrop-blur-md border-b border-[var(--sd-border)]',
        className,
      )}
    >
      <div
        id="pills"
        className="mx-auto max-w-[1800px] flex items-center gap-1.5 px-3 sm:px-4 py-2 overflow-x-auto no-scrollbar"
      >
        {categories.map((cat) => {
          const isActive = cat.slug.toLowerCase() === activeSlug.toLowerCase();
          const isPaid = cat.slug.toLowerCase() === 'paid';
          const isFree = cat.slug.toLowerCase() === 'free';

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

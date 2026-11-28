import { cn } from '../../lib/cn.js';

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
    <div className={cn('bg-[var(--sd-surface)] border-b border-[var(--sd-border)]', className)}>
      <div className="max-w-[1680px] mx-auto px-3 sm:px-4 h-10 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
        {categories.map((cat) => {
          const isActive = cat.slug.toLowerCase() === activeSlug.toLowerCase();
          return (
            <button
              key={cat.slug}
              type="button"
              onClick={() => onSelect(cat.slug)}
              className={cn(
                'h-7 px-2.5 rounded-[var(--sd-radius-sm)] border text-xs font-medium whitespace-nowrap transition-colors cursor-pointer inline-flex items-center gap-1.5 shrink-0',
                isActive
                  ? 'bg-[var(--sd-accent)] text-[var(--sd-accent-text)] border-transparent'
                  : 'bg-[var(--sd-surface-muted)] text-[var(--sd-text-muted)] border-[var(--sd-border)] hover:bg-[var(--sd-surface-hover)] hover:text-[var(--sd-text)]',
              )}
            >
              <span>{cat.label}</span>
              {typeof cat.count === 'number' && cat.count > 0 && (
                <span className={cn('text-[10px]', isActive ? 'opacity-85' : 'text-[var(--sd-text-subtle)]')}>
                  {cat.count}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

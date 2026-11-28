import { Fragment, useEffect, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { cn } from '../../lib/cn.js';
import { Divider, PlayIcon } from '../ui/index.js';

export interface SidebarItem {
  id: string;
  label: string;
  href: string;
  active?: boolean;
  icon?: ReactNode;
  accent?: 'amber' | 'default';
  sectionBreakBefore?: boolean;
}

export interface SidebarProps {
  items: SidebarItem[];
  open: boolean;
  onClose: () => void;
}

export function Sidebar({ items, open, onClose }: SidebarProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div id="drawer" className="fixed inset-0 z-50" data-testid="user-sidebar">
      <div
        className="absolute inset-0 bg-black/65 sd-fade-in"
        onClick={onClose}
        data-drawer-close="true"
        aria-hidden="true"
      />
      <aside className="absolute left-0 top-0 h-full w-64 bg-[var(--sd-surface)] border-r border-[var(--sd-border)] flex flex-col sd-slide-in">
        <div className="flex items-center justify-between px-4 h-[var(--sd-header-h)] border-b border-[var(--sd-border)]">
          <Link to="/" onClick={onClose} className="flex items-center gap-2">
            <span className="w-7 h-7 rounded-[var(--sd-radius-md)] bg-[var(--sd-accent)] grid place-items-center text-[var(--sd-accent-text)]">
              <PlayIcon className="w-3.5 h-3.5" />
            </span>
            <span className="text-[15px] font-semibold tracking-tight text-[var(--sd-text)]">
              STREAM<span className="text-[var(--sd-accent)]">DOCK</span>
            </span>
          </Link>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close menu"
            className="w-8 h-8 rounded-[var(--sd-radius-md)] text-[var(--sd-text-muted)] hover:bg-[var(--sd-surface-hover)] hover:text-[var(--sd-text)] grid place-items-center cursor-pointer"
          >
            ×
          </button>
        </div>

        <nav className="p-2 text-[13px] font-medium flex-1 overflow-y-auto space-y-0.5" aria-label="Primary navigation">
          {items.map((item) => (
            <Fragment key={item.id}>
              {item.sectionBreakBefore && <Divider className="my-2" />}
              <Link
                to={item.href}
                onClick={onClose}
                className={cn(
                  'flex items-center gap-3 px-3 h-9 rounded-[var(--sd-radius-lg)] transition-colors',
                  item.accent === 'amber'
                    ? 'text-[var(--sd-warning-text)] hover:bg-[var(--sd-surface-hover)]'
                    : item.active
                      ? 'bg-[var(--sd-surface-hover)] text-[var(--sd-text)] font-semibold'
                      : 'text-[var(--sd-text-muted)] hover:bg-[var(--sd-surface-hover)] hover:text-[var(--sd-text)]',
                )}
              >
                {item.icon && <span className="shrink-0 flex items-center">{item.icon}</span>}
                <span className="truncate">{item.label}</span>
              </Link>
            </Fragment>
          ))}
        </nav>
      </aside>
    </div>
  );
}

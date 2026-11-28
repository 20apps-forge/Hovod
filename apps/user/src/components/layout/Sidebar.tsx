import { Fragment, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { cn } from '../../lib/cn.js';
import { Button, Divider } from '../ui/index.js';

export interface SidebarItem {
  id: string;
  label: string;
  href: string;
  active?: boolean;
  icon?: ReactNode;
  sectionBreakBefore?: boolean;
}

export interface SidebarProps {
  items: SidebarItem[];
  desktopOpen: boolean;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export function Sidebar({ items, desktopOpen, mobileOpen, onCloseMobile }: SidebarProps) {
  return (
    <>
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/55 lg:hidden"
          onClick={onCloseMobile}
          aria-hidden="true"
        />
      )}
      <aside
        data-testid="user-sidebar"
        className={cn(
          'fixed lg:static top-0 left-0 z-50 h-full lg:h-auto shrink-0 bg-[var(--sd-surface)] border-r border-[var(--sd-border)] flex flex-col transition-transform lg:transition-none',
          'w-[var(--sd-sidebar-w)]',
          mobileOpen ? 'translate-x-0' : '-translate-x-full',
          desktopOpen ? 'lg:translate-x-0 lg:flex' : 'lg:hidden',
        )}
      >
        <div className="flex items-center justify-between h-[var(--sd-header-h)] px-3 border-b border-[var(--sd-border)] lg:hidden">
          <span className="text-sm font-medium text-[var(--sd-text)]">StreamDock</span>
          <Button variant="ghost" size="sm" onClick={onCloseMobile} aria-label="Close navigation">
            ×
          </Button>
        </div>
        <nav className="flex-1 p-2 space-y-0.5 overflow-y-auto" aria-label="Primary navigation">
          {items.map((item) => (
            <Fragment key={item.id}>
              {item.sectionBreakBefore && <Divider />}
              <Link
                to={item.href}
                onClick={onCloseMobile}
                className={cn(
                  'flex items-center gap-2.5 h-8 px-2.5 rounded-[var(--sd-radius-md)] text-[13px] transition-colors',
                  item.active
                    ? 'bg-[var(--sd-accent-soft)] text-[var(--sd-accent)] font-medium'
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
    </>
  );
}

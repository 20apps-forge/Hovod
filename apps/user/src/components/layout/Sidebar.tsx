import { Fragment, useEffect, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { cn } from '../../lib/cn.js';
import { PWAInstallButton } from '../PwaControls.js';
import { Divider, PlayIcon, UploadIcon } from '../ui/index.js';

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
  desktopCollapsed?: boolean;
  onClose: () => void;
  onUploadClick?: () => void;
}

export function Sidebar({
  items,
  open,
  desktopCollapsed = false,
  onClose,
  onUploadClick,
}: SidebarProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const compactRailItems = items.filter((item) =>
    [
      'home',
      'trending',
      'top-rated',
      'subscriptions',
      'premium',
      'library',
      'history',
      'watch-later',
      'liked',
      'settings',
    ].includes(item.id),
  );

  const compactLabelFor = (item: SidebarItem): string => {
    if (item.id === 'top-rated') return 'Top Rated';
    if (item.id === 'subscriptions') return 'Featured';
    if (item.id === 'watch-later') return 'Saved';
    if (item.id === 'liked') return 'Liked';
    return item.label;
  };

  return (
    <>
      {/* Persistent Desktop Sidebar (sm: 640px and up — always visible on desktop, even when window is smaller) */}
      <aside
        aria-label="Desktop sidebar navigation"
        data-testid="desktop-sidebar"
        data-collapsed={desktopCollapsed ? 'true' : 'false'}
        className={cn(
          'hidden sm:flex flex-col shrink-0 h-full overflow-hidden bg-[var(--sd-surface)] border-r border-[var(--sd-border)] select-none transition-[width] duration-150',
          desktopCollapsed ? 'w-[64px]' : 'w-40 md:w-44 lg:w-48 xl:w-52',
        )}
      >
        {desktopCollapsed ? (
          <nav
            className="p-1 text-[9.5px] font-medium flex-1 overflow-y-auto no-scrollbar space-y-0.5"
            aria-label="Compact navigation"
          >
            {compactRailItems.map((item) => (
              <Link
                key={item.id}
                to={item.href}
                title={item.label}
                data-sidebar-item={item.id}
                data-active={item.active ? 'true' : 'false'}
                className={cn(
                  'flex flex-col items-center justify-center gap-1 py-2 px-1 rounded-[var(--sd-radius-md)] transition-colors text-center',
                  item.accent === 'amber'
                    ? item.active
                      ? 'bg-[var(--sd-warning-soft)] text-[var(--sd-warning-text)] font-semibold'
                      : 'text-[var(--sd-warning-text)] hover:bg-[var(--sd-surface-hover)]'
                    : item.active
                      ? 'bg-[var(--sd-surface-hover)] text-[var(--sd-accent)] font-semibold'
                      : 'text-[var(--sd-text-muted)] hover:bg-[var(--sd-surface-hover)] hover:text-[var(--sd-text)]',
                )}
              >
                {item.icon && <span className="shrink-0 flex items-center">{item.icon}</span>}
                <span className="w-full leading-tight whitespace-nowrap">{compactLabelFor(item)}</span>
              </Link>
            ))}
          </nav>
        ) : (
          <>
            <nav
              className="p-1.5 lg:p-2 text-xs lg:text-[12.5px] font-medium flex-1 overflow-y-auto space-y-0.5"
              aria-label="Primary navigation"
            >
              {items.map((item) => (
                <Fragment key={item.id}>
                  {item.sectionBreakBefore && <Divider className="my-1.5" />}
                  <Link
                    to={item.href}
                    data-sidebar-item={item.id}
                    data-active={item.active ? 'true' : 'false'}
                    className={cn(
                      'flex items-center gap-2 lg:gap-2.5 px-2.5 lg:px-3 h-8 lg:h-8.5 rounded-[var(--sd-radius-md)] transition-colors',
                      item.accent === 'amber'
                        ? item.active
                          ? 'bg-[var(--sd-warning-soft)] text-[var(--sd-warning-text)] font-semibold'
                          : 'text-[var(--sd-warning-text)] hover:bg-[var(--sd-surface-hover)]'
                        : item.active
                          ? 'bg-[var(--sd-surface-hover)] text-[var(--sd-text)] font-semibold'
                          : 'text-[var(--sd-text-muted)] hover:bg-[var(--sd-surface-hover)] hover:text-[var(--sd-text)]',
                    )}
                  >
                    {item.icon && (
                      <span
                        className={cn(
                          'shrink-0 flex items-center',
                          item.active && item.accent !== 'amber' && 'text-[var(--sd-accent)]',
                        )}
                      >
                        {item.icon}
                      </span>
                    )}
                    <span className="truncate">{item.label}</span>
                  </Link>
                </Fragment>
              ))}

              {onUploadClick && (
                <>
                  <Divider className="my-1.5" />
                  <button
                    type="button"
                    onClick={onUploadClick}
                    className="w-full flex items-center gap-2 lg:gap-2.5 px-2.5 lg:px-3 h-8 lg:h-8.5 rounded-[var(--sd-radius-md)] text-[var(--sd-text-muted)] hover:bg-[var(--sd-surface-hover)] hover:text-[var(--sd-text)] transition-colors cursor-pointer text-left"
                  >
                    <span className="shrink-0 flex items-center">
                      <UploadIcon className="w-[14px] h-[14px]" />
                    </span>
                    <span className="truncate">Upload Video</span>
                  </button>
                </>
              )}
            </nav>

            <div className="p-2 border-t border-[var(--sd-border)] bg-[var(--sd-bg)]/40 shrink-0">
              <PWAInstallButton fullWidth />
            </div>
          </>
        )}
      </aside>

      {/* Mobile Phone Slide-Out Overlay Drawer (< 640px only) */}
      {open && (
        <div id="drawer" className="fixed inset-0 z-50 sm:hidden" data-testid="user-sidebar">
          <div
            className="absolute inset-0 bg-black/65 sd-fade-in"
            onClick={onClose}
            data-drawer-close="true"
            aria-hidden="true"
          />
          <aside className="absolute left-0 top-0 h-full w-60 max-w-[80vw] bg-[var(--sd-surface)] border-r border-[var(--sd-border)] flex flex-col sd-slide-in">
            <div className="flex items-center justify-between px-3.5 h-[var(--sd-header-h)] border-b border-[var(--sd-border)] shrink-0">
              <Link to="/" onClick={onClose} className="flex items-center gap-2">
                <span className="w-6.5 h-6.5 rounded-[var(--sd-radius-md)] bg-[var(--sd-accent)] grid place-items-center text-[var(--sd-accent-text)]">
                  <PlayIcon className="w-3 h-3" />
                </span>
                <span className="text-sm font-semibold tracking-tight text-[var(--sd-text)]">
                  STREAM<span className="text-[var(--sd-accent)]">DOCK</span>
                </span>
              </Link>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close menu"
                className="w-7 h-7 rounded-[var(--sd-radius-md)] text-[var(--sd-text-muted)] hover:bg-[var(--sd-surface-hover)] hover:text-[var(--sd-text)] grid place-items-center cursor-pointer"
              >
                ×
              </button>
            </div>

            <nav
              className="p-2 text-xs font-medium flex-1 overflow-y-auto space-y-0.5"
              aria-label="Mobile drawer navigation"
            >
              {items.map((item) => (
                <Fragment key={item.id}>
                  {item.sectionBreakBefore && <Divider className="my-1.5" />}
                  <Link
                    to={item.href}
                    onClick={onClose}
                    data-sidebar-item={item.id}
                    data-active={item.active ? 'true' : 'false'}
                    className={cn(
                      'flex items-center gap-2.5 px-2.5 h-8.5 rounded-[var(--sd-radius-md)] transition-colors',
                      item.accent === 'amber'
                        ? item.active
                          ? 'bg-[var(--sd-warning-soft)] text-[var(--sd-warning-text)] font-semibold'
                          : 'text-[var(--sd-warning-text)] hover:bg-[var(--sd-surface-hover)]'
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

              {onUploadClick && (
                <>
                  <Divider className="my-1.5" />
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onUploadClick();
                    }}
                    className="w-full flex items-center gap-2.5 px-2.5 h-8.5 rounded-[var(--sd-radius-md)] text-[var(--sd-text-muted)] hover:bg-[var(--sd-surface-hover)] hover:text-[var(--sd-text)] transition-colors cursor-pointer text-left"
                  >
                    <span className="shrink-0 flex items-center">
                      <UploadIcon className="w-[14px] h-[14px]" />
                    </span>
                    <span className="truncate">Upload Video</span>
                  </button>
                </>
              )}
            </nav>

            <div className="p-2 border-t border-[var(--sd-border)] bg-[var(--sd-bg)]/50 shrink-0 pb-safe">
              <PWAInstallButton fullWidth />
            </div>
          </aside>
        </div>
      )}
    </>
  );
}

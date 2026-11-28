import { useEffect, useRef, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { getUserInitials, usePortalAuth } from '../../lib/auth.js';
import { cn } from '../../lib/cn.js';
import type { ThemeMode } from '../../lib/preferences.js';
import { MenuIcon, MoonIcon, PlayIcon, SearchIcon, SunIcon, UploadIcon } from '../ui/index.js';

export type QuickFilterMode = 'trending' | 'top' | null;

export interface NavbarProps {
  onMenuToggle: () => void;
  searchValue: string;
  onSearchChange: (value: string) => void;
  onSearchSubmit: (value: string) => void;
  theme: ThemeMode;
  onThemeToggle: () => void;
  activePath: string;
  quickSort?: QuickFilterMode;
  hdOnly?: boolean;
  onQuickFilter?: (type: 'trending' | 'top' | 'hd') => void;
  onUploadClick?: () => void;
  rightSlot?: ReactNode;
}

export function Navbar({
  onMenuToggle,
  searchValue,
  onSearchChange,
  onSearchSubmit,
  theme,
  onThemeToggle,
  quickSort = null,
  hdOnly = false,
  onQuickFilter,
  onUploadClick,
  rightSlot,
}: NavbarProps) {
  const searchRef = useRef<HTMLInputElement | null>(null);
  const { user, openAuthModal } = usePortalAuth();

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditable =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if (e.key === '/' && !isEditable) {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    onSearchSubmit(searchValue);
  };

  return (
    <header className="sticky top-0 z-40 h-[var(--sd-header-h)] bg-[var(--sd-bg)]/95 backdrop-blur-md border-b border-[var(--sd-border)]">
      <div className="mx-auto max-w-[1800px] flex items-center gap-1.5 sm:gap-2.5 px-2.5 sm:px-4 h-full">
        {/* Menu + Brand */}
        <button
          id="menuBtn"
          type="button"
          onClick={onMenuToggle}
          aria-label="Open menu"
          data-testid="menu-toggle"
          className="w-8 h-8 sm:w-9 sm:h-9 rounded-[var(--sd-radius-md)] grid place-items-center text-[var(--sd-text-muted)] hover:bg-[var(--sd-surface-hover)] hover:text-[var(--sd-text)] transition-colors shrink-0 cursor-pointer"
        >
          <MenuIcon className="w-[18px] h-[18px] sm:w-5 sm:h-5" />
        </button>

        <Link to="/" className="flex items-center gap-1.5 sm:gap-2 shrink-0" aria-label="StreamDock Home">
          <span className="w-7 h-7 rounded-[var(--sd-radius-md)] bg-[var(--sd-accent)] grid place-items-center text-[var(--sd-accent-text)]">
            <PlayIcon className="w-3.5 h-3.5" />
          </span>
          <span className="hidden sm:block text-[15px] font-semibold tracking-tight text-[var(--sd-text)] whitespace-nowrap">
            STREAM<span className="text-[var(--sd-accent)]">DOCK</span>
          </span>
        </Link>

        {/* Search */}
        <form onSubmit={handleSubmit} className="flex-1 flex justify-center px-1 sm:px-3 min-w-0">
          <div className="relative w-full max-w-lg">
            <span className="absolute left-2.5 sm:left-3 top-1/2 -translate-y-1/2 text-[var(--sd-text-subtle)] pointer-events-none">
              <SearchIcon className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            </span>
            <input
              id="search"
              ref={searchRef}
              type="text"
              autoComplete="off"
              value={searchValue}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search videos, channels, tags…"
              aria-label="Search videos, channels, tags"
              data-testid="search-input"
              className="w-full h-8 sm:h-9 pl-8 sm:pl-9 pr-8 rounded-[var(--sd-radius-lg)] bg-[var(--sd-surface)] border border-[var(--sd-border)] text-xs sm:text-[13px] text-[var(--sd-text)] placeholder:text-[var(--sd-text-subtle)] outline-none focus:border-[var(--sd-accent)] focus:bg-[var(--sd-surface-muted)] transition-colors"
            />
            {searchValue && (
              <button
                id="clearBtn"
                type="button"
                onClick={() => {
                  onSearchChange('');
                  searchRef.current?.focus();
                }}
                aria-label="Clear search"
                className="absolute right-1.5 sm:right-2 top-1/2 -translate-y-1/2 w-5 h-5 rounded-[var(--sd-radius-sm)] bg-[var(--sd-surface-hover)] hover:bg-[var(--sd-border-strong)] text-[var(--sd-text)] grid place-items-center cursor-pointer"
              >
                ×
              </button>
            )}
          </div>
        </form>

        {/* Right actions */}
        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
          <div className="hidden md:flex items-center gap-1.5">
            <button
              type="button"
              data-quick="trending"
              onClick={() => onQuickFilter?.('trending')}
              className={cn(
                'h-[30px] px-2.5 lg:px-3 rounded-[var(--sd-radius-md)] border text-[11px] font-semibold tracking-wide whitespace-nowrap transition-colors cursor-pointer',
                quickSort === 'trending'
                  ? 'bg-[var(--sd-accent)] text-[var(--sd-accent-text)] border-transparent'
                  : 'bg-[var(--sd-surface)] text-[var(--sd-text-muted)] border-[var(--sd-border)] hover:bg-[var(--sd-surface-hover)] hover:text-[var(--sd-text)]',
              )}
            >
              Trending
            </button>
            <button
              type="button"
              data-quick="top"
              onClick={() => onQuickFilter?.('top')}
              className={cn(
                'h-[30px] px-2.5 lg:px-3 rounded-[var(--sd-radius-md)] border text-[11px] font-semibold tracking-wide whitespace-nowrap transition-colors cursor-pointer',
                quickSort === 'top'
                  ? 'bg-[var(--sd-accent)] text-[var(--sd-accent-text)] border-transparent'
                  : 'bg-[var(--sd-surface)] text-[var(--sd-text-muted)] border-[var(--sd-border)] hover:bg-[var(--sd-surface-hover)] hover:text-[var(--sd-text)]',
              )}
            >
              Top Rated
            </button>
            <button
              type="button"
              data-quick="hd"
              onClick={() => onQuickFilter?.('hd')}
              className={cn(
                'h-[30px] px-2.5 lg:px-3 rounded-[var(--sd-radius-md)] border text-[11px] font-semibold tracking-wide whitespace-nowrap transition-colors cursor-pointer',
                hdOnly
                  ? 'bg-[var(--sd-accent)] text-[var(--sd-accent-text)] border-transparent'
                  : 'bg-[var(--sd-surface)] text-[var(--sd-text-muted)] border-[var(--sd-border)] hover:bg-[var(--sd-surface-hover)] hover:text-[var(--sd-text)]',
              )}
            >
              HD
            </button>
          </div>

          {rightSlot}

          <button
            type="button"
            onClick={onUploadClick}
            aria-label="Upload"
            data-testid="upload-btn"
            className="w-8 h-8 sm:w-9 sm:h-9 rounded-[var(--sd-radius-md)] hidden sm:grid place-items-center text-[var(--sd-text-muted)] hover:bg-[var(--sd-surface-hover)] hover:text-[var(--sd-text)] transition-colors cursor-pointer"
          >
            <UploadIcon className="w-[17px] h-[17px]" />
          </button>

          <button
            type="button"
            onClick={onThemeToggle}
            data-testid="theme-toggle"
            aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
            className="h-7 sm:h-8 px-2 sm:px-2.5 rounded-[var(--sd-radius-md)] bg-[var(--sd-surface)] border border-[var(--sd-border)] hover:bg-[var(--sd-surface-hover)] text-xs font-medium text-[var(--sd-text)] inline-flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            {theme === 'dark' ? <SunIcon /> : <MoonIcon />}
            <span className="hidden lg:inline">{theme === 'dark' ? 'Light' : 'Dark'}</span>
          </button>

          <button
            id="accountBtn"
            type="button"
            onClick={openAuthModal}
            aria-label={user ? `Account (${user.name})` : 'Account'}
            data-testid="navbar-account-btn"
            className="w-7 h-7 sm:w-8 sm:h-8 rounded-[var(--sd-radius-md)] bg-[var(--sd-accent)] border border-[var(--sd-border-strong)] grid place-items-center text-[11px] font-semibold text-[var(--sd-accent-text)] hover:bg-[var(--sd-accent-hover)] transition-colors cursor-pointer shrink-0"
          >
            {user ? getUserInitials(user.name || user.email) : 'SD'}
          </button>
        </div>
      </div>
    </header>
  );
}

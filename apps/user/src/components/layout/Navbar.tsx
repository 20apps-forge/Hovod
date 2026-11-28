import type { FormEvent, ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { ThemeMode } from '../../lib/preferences.js';
import { Button, Input, MenuIcon, MoonIcon, PlayIcon, SearchIcon, SunIcon } from '../ui/index.js';

export interface NavbarProps {
  onMenuToggle: () => void;
  searchValue: string;
  onSearchChange: (value: string) => void;
  onSearchSubmit: (value: string) => void;
  theme: ThemeMode;
  onThemeToggle: () => void;
  activePath: string;
  rightSlot?: ReactNode;
}

export function Navbar({
  onMenuToggle,
  searchValue,
  onSearchChange,
  onSearchSubmit,
  theme,
  onThemeToggle,
  activePath,
  rightSlot,
}: NavbarProps) {
  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    onSearchSubmit(searchValue);
  };

  return (
    <header className="sticky top-0 z-40 h-[var(--sd-header-h)] bg-[var(--sd-surface)] border-b border-[var(--sd-border)]">
      <div className="h-full max-w-[1680px] mx-auto px-3 flex items-center gap-2 sm:gap-3">
        <div className="flex items-center gap-2 shrink-0">
          <Button
            variant="ghost"
            size="sm"
            onClick={onMenuToggle}
            aria-label="Toggle navigation"
            data-testid="menu-toggle"
          >
            <MenuIcon />
          </Button>
          <Link
            to="/"
            className="flex items-center gap-2 text-sm font-medium text-[var(--sd-text)] hover:text-[var(--sd-accent)] transition-colors"
          >
            <span className="w-6 h-6 rounded-[var(--sd-radius-sm)] bg-[var(--sd-accent)] text-[var(--sd-accent-text)] inline-flex items-center justify-center">
              <PlayIcon className="w-2.5 h-2.5" />
            </span>
            <span className="hidden sm:inline">StreamDock</span>
          </Link>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 max-w-md mx-auto min-w-0">
          <Input
            type="search"
            value={searchValue}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search videos..."
            aria-label="Search videos"
            data-testid="search-input"
            leadingIcon={<SearchIcon />}
            trailingAction={
              searchValue ? (
                <button
                  type="button"
                  onClick={() => onSearchChange('')}
                  aria-label="Clear search"
                  className="text-xs text-[var(--sd-text-muted)] hover:text-[var(--sd-text)] cursor-pointer px-1"
                >
                  ×
                </button>
              ) : undefined
            }
          />
        </form>

        <div className="flex items-center gap-1.5 shrink-0">
          <div className="hidden md:flex items-center gap-1">
            <Link to="/trending">
              <Button variant="secondary" size="sm" active={activePath === '/trending'}>
                Trending
              </Button>
            </Link>
            <Link to="/top-rated">
              <Button variant="secondary" size="sm" active={activePath === '/top-rated'}>
                Top Rated
              </Button>
            </Link>
          </div>
          {rightSlot}
          <Button
            variant="secondary"
            size="sm"
            onClick={onThemeToggle}
            data-testid="theme-toggle"
            aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
          >
            {theme === 'dark' ? <SunIcon /> : <MoonIcon />}
            <span className="hidden sm:inline">{theme === 'dark' ? 'Light' : 'Dark'}</span>
          </Button>
        </div>
      </div>
    </header>
  );
}

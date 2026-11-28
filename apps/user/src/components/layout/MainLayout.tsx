import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { cn } from '../../lib/cn.js';
import type { ThemeMode } from '../../lib/preferences.js';
import { BookmarkIcon, HomeIcon, SettingsIcon, StarIcon, TrendingIcon } from '../ui/index.js';
import { Navbar, type QuickFilterMode } from './Navbar.js';
import { Sidebar, type SidebarItem } from './Sidebar.js';
import { Footer, type FooterLink } from './Footer.js';

export interface MainLayoutProps {
  navItems: SidebarItem[];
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
  headerRight?: ReactNode;
  subHeader?: ReactNode;
  footerLinks?: FooterLink[];
  children: ReactNode;
}

export function MainLayout({
  navItems,
  searchValue,
  onSearchChange,
  onSearchSubmit,
  theme,
  onThemeToggle,
  activePath,
  quickSort,
  hdOnly,
  onQuickFilter,
  onUploadClick,
  headerRight,
  subHeader,
  footerLinks,
  children,
}: MainLayoutProps) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [desktopCollapsed, setDesktopCollapsed] = useState(false);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    scrollContainerRef.current?.scrollTo({ top: 0 });
  }, [activePath]);

  const handleMenuToggle = () => {
    if (typeof window !== 'undefined' && window.matchMedia('(min-width: 640px)').matches) {
      setDesktopCollapsed((prev) => !prev);
    } else {
      setDrawerOpen((prev) => !prev);
    }
  };

  const lowerActivePath = activePath.toLowerCase();

  const mobileTabs = [
    {
      id: 'home',
      label: 'Home',
      href: '/',
      active: (activePath === '/' && !quickSort && !hdOnly) || lowerActivePath === '/c/newest',
      icon: <HomeIcon className="w-4 h-4" />,
    },
    {
      id: 'trending',
      label: 'Trending',
      href: '/trending',
      active:
        activePath === '/trending' ||
        lowerActivePath === '/c/popular' ||
        quickSort === 'trending',
      icon: <TrendingIcon className="w-4 h-4" />,
    },
    {
      id: 'premium',
      label: 'Premium',
      href: '/c/Paid',
      active: lowerActivePath === '/c/paid',
      icon: <StarIcon className="w-4 h-4" />,
    },
    {
      id: 'library',
      label: 'Library',
      href: '/library',
      active:
        activePath === '/library' ||
        activePath === '/watch-later' ||
        activePath === '/history' ||
        activePath === '/liked',
      icon: <BookmarkIcon className="w-4 h-4" />,
    },
    {
      id: 'settings',
      label: 'Settings',
      href: '/settings',
      active: activePath === '/settings',
      icon: <SettingsIcon className="w-4 h-4" />,
    },
  ];

  return (
    <div
      data-theme={theme}
      className="h-dvh overflow-hidden flex flex-col bg-[var(--sd-bg)] text-[var(--sd-text)]"
    >
      <Navbar
        onMenuToggle={handleMenuToggle}
        searchValue={searchValue}
        onSearchChange={onSearchChange}
        onSearchSubmit={onSearchSubmit}
        theme={theme}
        onThemeToggle={onThemeToggle}
        activePath={activePath}
        quickSort={quickSort}
        hdOnly={hdOnly}
        onQuickFilter={onQuickFilter}
        onUploadClick={onUploadClick}
        rightSlot={headerRight}
      />

      <div className="flex-1 flex min-h-0 min-w-0 overflow-hidden">
        <Sidebar
          items={navItems}
          open={drawerOpen}
          desktopCollapsed={desktopCollapsed}
          onClose={() => setDrawerOpen(false)}
          onUploadClick={onUploadClick}
        />

        <div
          id="sd-main-scroll"
          ref={scrollContainerRef}
          data-testid="main-scroll-container"
          className="flex-1 flex flex-col min-w-0 min-h-0 overflow-y-auto overflow-x-hidden pb-14 sm:pb-0"
        >
          {subHeader}
          <main className="flex-1 mx-auto max-w-[1720px] w-full px-2.5 sm:px-3.5 lg:px-4 py-2.5 sm:py-3 lg:py-4">
            {children}
          </main>
          <Footer links={footerLinks} />
        </div>
      </div>

      {/* Mobile Phone Bottom Thumb-Zone Navigation (< 640px) */}
      <nav
        aria-label="Mobile navigation"
        data-testid="mobile-bottom-nav"
        className="sm:hidden fixed bottom-0 left-0 right-0 z-30 h-[var(--sd-mobile-nav-h)] bg-[var(--sd-bg)]/95 backdrop-blur-md border-t border-[var(--sd-border)] grid grid-cols-5 items-center pb-safe"
      >
        {mobileTabs.map((tab) => (
          <Link
            key={tab.id}
            to={tab.href}
            className={cn(
              'flex flex-col items-center justify-center gap-0.5 h-full transition-colors select-none',
              tab.active
                ? 'text-[var(--sd-accent)] font-semibold'
                : 'text-[var(--sd-text-muted)] hover:text-[var(--sd-text)] font-medium',
            )}
          >
            {tab.icon}
            <span className="text-[10px] leading-none tracking-tight whitespace-nowrap">
              {tab.label}
            </span>
          </Link>
        ))}
      </nav>
    </div>
  );
}

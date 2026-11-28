import { useState, type ReactNode } from 'react';
import type { ThemeMode } from '../../lib/preferences.js';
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

  return (
    <div data-theme={theme} className="min-h-screen flex flex-col bg-[var(--sd-bg)] text-[var(--sd-text)]">
      <Navbar
        onMenuToggle={() => setDrawerOpen((prev) => !prev)}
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

      <Sidebar
        items={navItems}
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
      />

      <div className="flex-1 flex flex-col min-w-0">
        {subHeader}
        <main className="flex-1 mx-auto max-w-[1800px] w-full px-3 sm:px-4 py-3 sm:py-4">
          {children}
        </main>
        <Footer links={footerLinks} />
      </div>
    </div>
  );
}

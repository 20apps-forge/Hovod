import { useState, type ReactNode } from 'react';
import type { ThemeMode } from '../../lib/preferences.js';
import { Navbar } from './Navbar.js';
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
  headerRight,
  subHeader,
  footerLinks,
  children,
}: MainLayoutProps) {
  const [desktopOpen, setDesktopOpen] = useState(true);
  const [mobileOpen, setMobileOpen] = useState(false);

  const handleMenuToggle = () => {
    if (typeof window !== 'undefined' && window.innerWidth >= 1024) {
      setDesktopOpen((prev) => !prev);
    } else {
      setMobileOpen((prev) => !prev);
    }
  };

  return (
    <div data-theme={theme} className="min-h-screen flex flex-col bg-[var(--sd-bg)] text-[var(--sd-text)]">
      <Navbar
        onMenuToggle={handleMenuToggle}
        searchValue={searchValue}
        onSearchChange={onSearchChange}
        onSearchSubmit={onSearchSubmit}
        theme={theme}
        onThemeToggle={onThemeToggle}
        activePath={activePath}
        rightSlot={headerRight}
      />

      <div className="flex-1 flex min-h-0">
        <Sidebar
          items={navItems}
          desktopOpen={desktopOpen}
          mobileOpen={mobileOpen}
          onCloseMobile={() => setMobileOpen(false)}
        />

        <div className="flex-1 flex flex-col min-w-0">
          {subHeader}
          <main className="flex-1 max-w-[1680px] w-full mx-auto p-3 sm:p-4">
            {children}
          </main>
          <Footer links={footerLinks} />
        </div>
      </div>
    </div>
  );
}

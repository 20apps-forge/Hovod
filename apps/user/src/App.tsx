import { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import {
  BrowserRouter,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useSearchParams,
} from 'react-router-dom';
import { ThemeProvider, useTheme } from './lib/theme.js';
import { ToastProvider, useToast } from './lib/toast.js';
import { buildSearchUrl, routeTitleForPath } from './lib/router.js';
import { useOnlineStatus } from './lib/pwa.js';
import { OfflineIndicator, PWAInstallButton } from './components/PwaControls.js';
import { MainLayout } from './components/layout/MainLayout.js';
import type { SidebarItem } from './components/layout/Sidebar.js';
import type { FooterLink } from './components/layout/Footer.js';
import {
  BookmarkIcon,
  ClockIcon,
  HeartIcon,
  HomeIcon,
  SettingsIcon,
  Skeleton,
  StarIcon,
  TrendingIcon,
} from './components/ui/index.js';
import { BrowsePage } from './pages/BrowsePage.js';
import { LibraryPage } from './pages/LibraryPage.js';
import { SettingsPage } from './pages/SettingsPage.js';
import { NotFoundPage } from './pages/NotFoundPage.js';

const WatchPage = lazy(() => import('./pages/WatchPage.js').then((m) => ({ default: m.WatchPage })));

const FOOTER_LINKS: FooterLink[] = [
  { label: 'Home', href: '/' },
  { label: 'Trending', href: '/trending' },
  { label: 'Top Rated', href: '/top-rated' },
  { label: 'Settings', href: '/settings' },
];

function PortalShell() {
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { theme, toggleTheme } = useTheme();
  const { showToast } = useToast();
  const isOnline = useOnlineStatus();

  const urlQuery = searchParams.get('q') ?? '';
  const [searchText, setSearchText] = useState(urlQuery);

  useEffect(() => {
    setSearchText(urlQuery);
  }, [urlQuery]);

  useEffect(() => {
    document.title = routeTitleForPath(location.pathname, location.search);
  }, [location.pathname, location.search]);

  useEffect(() => {
    const onOffline = () => showToast('Connection lost — cached content active', 'info');
    const onOnline = () => showToast('Back online', 'success');
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
    };
  }, [showToast]);
  void isOnline;

  const navItems: SidebarItem[] = useMemo(
    () => [
      {
        id: 'home',
        label: 'Home',
        href: '/',
        active: location.pathname === '/' || location.pathname.startsWith('/c/'),
        icon: <HomeIcon />,
      },
      {
        id: 'trending',
        label: 'Trending',
        href: '/trending',
        active: location.pathname === '/trending',
        icon: <TrendingIcon />,
      },
      {
        id: 'top-rated',
        label: 'Top Rated',
        href: '/top-rated',
        active: location.pathname === '/top-rated',
        icon: <StarIcon />,
      },
      {
        id: 'history',
        label: 'History',
        href: '/history',
        active: location.pathname === '/history',
        icon: <ClockIcon />,
        sectionBreakBefore: true,
      },
      {
        id: 'watch-later',
        label: 'Watch Later',
        href: '/watch-later',
        active: location.pathname === '/watch-later',
        icon: <BookmarkIcon />,
      },
      {
        id: 'liked',
        label: 'Liked Videos',
        href: '/liked',
        active: location.pathname === '/liked',
        icon: <HeartIcon />,
      },
      {
        id: 'settings',
        label: 'Settings',
        href: '/settings',
        active: location.pathname === '/settings',
        icon: <SettingsIcon />,
        sectionBreakBefore: true,
      },
    ],
    [location.pathname],
  );

  const handleSearchChange = (value: string) => {
    setSearchText(value);
    if (!value && location.pathname === '/search') {
      navigate('/');
    }
  };

  const handleSearchSubmit = (value: string) => {
    const clean = value.trim();
    if (!clean) {
      navigate('/');
      return;
    }
    navigate(buildSearchUrl({ q: clean }));
  };

  const handleThemeToggle = () => {
    const next = toggleTheme();
    showToast(`Theme switched to ${next === 'dark' ? 'Dark' : 'Light'}`, 'info');
  };

  return (
    <MainLayout
      navItems={navItems}
      searchValue={searchText}
      onSearchChange={handleSearchChange}
      onSearchSubmit={handleSearchSubmit}
      theme={theme}
      onThemeToggle={handleThemeToggle}
      activePath={location.pathname}
      headerRight={<PWAInstallButton compact />}
      footerLinks={FOOTER_LINKS}
    >
      <Routes>
        <Route path="/" element={<BrowsePage mode="all" />} />
        <Route path="/trending" element={<BrowsePage mode="trending" />} />
        <Route path="/top-rated" element={<BrowsePage mode="top-rated" />} />
        <Route path="/c/:category" element={<BrowsePage mode="category" />} />
        <Route path="/search" element={<BrowsePage mode="search" />} />
        <Route
          path="/watch/:playbackId"
          element={
            <Suspense fallback={<Skeleton className="aspect-video w-full" />}>
              <WatchPage />
            </Suspense>
          }
        />
        <Route path="/history" element={<LibraryPage kind="history" />} />
        <Route path="/watch-later" element={<LibraryPage kind="watch-later" />} />
        <Route path="/liked" element={<LibraryPage kind="liked" />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
      <OfflineIndicator />
    </MainLayout>
  );
}

export function App() {
  return (
    <ThemeProvider>
      <ToastProvider>
        <BrowserRouter>
          <PortalShell />
        </BrowserRouter>
      </ToastProvider>
    </ThemeProvider>
  );
}

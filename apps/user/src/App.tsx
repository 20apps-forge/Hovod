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
import { buildAdminPortalUrl, PortalAuthProvider, usePortalAuth } from './lib/auth.js';
import { buildSearchUrl, routeTitleForPath } from './lib/router.js';
import { useOnlineStatus } from './lib/pwa.js';
import { OfflineIndicator, PWAInstallButton } from './components/PwaControls.js';
import { AuthModal } from './components/AuthModal.js';
import { MainLayout } from './components/layout/MainLayout.js';
import type { QuickFilterMode } from './components/layout/Navbar.js';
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
import { InfoPage } from './pages/InfoPage.js';
import { NotFoundPage } from './pages/NotFoundPage.js';

const WatchPage = lazy(() => import('./pages/WatchPage.js').then((m) => ({ default: m.WatchPage })));

function PortalShell() {
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { theme, toggleTheme } = useTheme();
  const { showToast } = useToast();
  const { user, adminUrl, canAccessAdmin, openAuthModal } = usePortalAuth();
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

  const quickSort: QuickFilterMode = useMemo(() => {
    const sortParam = searchParams.get('sort');
    if (location.pathname === '/trending' || sortParam === 'popular') return 'trending';
    if (location.pathname === '/top-rated' || sortParam === 'top') return 'top';
    return null;
  }, [location.pathname, searchParams]);

  const hdOnly = useMemo(() => {
    const q = searchParams.get('quality');
    return q === 'hd' || q === '4k';
  }, [searchParams]);

  const handleQuickFilter = (type: 'trending' | 'top' | 'hd') => {
    const isBrowseRoute =
      location.pathname === '/' ||
      location.pathname === '/trending' ||
      location.pathname === '/top-rated' ||
      location.pathname === '/search' ||
      location.pathname.startsWith('/c/');

    const params = new URLSearchParams(isBrowseRoute ? searchParams : '');

    if (type === 'hd') {
      if (hdOnly) {
        params.delete('quality');
      } else {
        params.set('quality', 'hd');
      }
      const targetPath = isBrowseRoute ? location.pathname : '/';
      const qs = params.toString();
      navigate(qs ? `${targetPath}?${qs}` : targetPath);
      return;
    }

    const mappedSort = type === 'trending' ? 'popular' : 'top';
    if (quickSort === type) {
      params.delete('sort');
      const targetPath =
        location.pathname === '/trending' || location.pathname === '/top-rated'
          ? '/'
          : isBrowseRoute
            ? location.pathname
            : '/';
      const qs = params.toString();
      navigate(qs ? `${targetPath}?${qs}` : targetPath);
    } else {
      params.set('sort', mappedSort);
      const targetPath =
        location.pathname === '/trending' || location.pathname === '/top-rated'
          ? '/'
          : isBrowseRoute
            ? location.pathname
            : '/';
      const qs = params.toString();
      navigate(qs ? `${targetPath}?${qs}` : targetPath);
    }
  };

  const navItems: SidebarItem[] = useMemo(
    () => [
      {
        id: 'home',
        label: 'Home',
        href: '/',
        active: location.pathname === '/',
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
        id: 'subscriptions',
        label: 'Featured',
        href: '/c/Featured',
        active: location.pathname.toLowerCase() === '/c/featured',
        icon: <StarIcon />,
      },
      {
        id: 'premium',
        label: 'Premium',
        href: '/c/Paid',
        active: location.pathname.toLowerCase() === '/c/paid',
        accent: 'amber',
        sectionBreakBefore: true,
        icon: (
          <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
            <path d="M12 2l2.4 4.9 5.4.8-3.9 3.8.9 5.4L12 14.4 7.2 16.9l.9-5.4L4.2 7.7l5.4-.8L12 2z" />
          </svg>
        ),
      },
      {
        id: 'library',
        label: 'Library',
        href: '/history',
        active:
          location.pathname === '/history' ||
          location.pathname === '/watch-later' ||
          location.pathname === '/liked',
        icon: <BookmarkIcon />,
      },
      {
        id: 'history',
        label: 'History',
        href: '/history',
        active: location.pathname === '/history',
        icon: <ClockIcon />,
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

  const footerLinks: FooterLink[] = useMemo(
    () => [
      { label: 'About', href: '/about' },
      { label: 'Premium', href: '/c/Paid' },
      { label: 'Press', href: '/press' },
      { label: 'Terms', href: '/terms' },
      { label: 'Privacy', href: '/privacy' },
      { label: 'Contact', href: '/contact' },
    ],
    [],
  );

  const handleSearchChange = (value: string) => {
    setSearchText(value);
    const isBrowseRoute =
      location.pathname === '/' ||
      location.pathname === '/trending' ||
      location.pathname === '/top-rated' ||
      location.pathname === '/search' ||
      location.pathname.startsWith('/c/');

    if (isBrowseRoute) {
      const next = new URLSearchParams(searchParams);
      if (value.trim()) {
        next.set('q', value);
      } else {
        next.delete('q');
      }
      next.delete('page');
      setSearchParams(next, { replace: true });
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

  const handleUploadClick = () => {
    if (!user) {
      showToast('Sign in with an admin account to upload videos', 'info');
      openAuthModal();
      return;
    }
    if (!canAccessAdmin) {
      showToast('Studio uploads require an owner or admin account', 'error');
      return;
    }
    window.location.assign(buildAdminPortalUrl(adminUrl, '/videos/new'));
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
      quickSort={quickSort}
      hdOnly={hdOnly}
      onQuickFilter={handleQuickFilter}
      onUploadClick={handleUploadClick}
      headerRight={<PWAInstallButton compact />}
      footerLinks={footerLinks}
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
        <Route path="/about" element={<InfoPage section="about" />} />
        <Route path="/press" element={<InfoPage section="press" />} />
        <Route path="/terms" element={<InfoPage section="terms" />} />
        <Route path="/privacy" element={<InfoPage section="privacy" />} />
        <Route path="/contact" element={<InfoPage section="contact" />} />
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
      <AuthModal />
      <OfflineIndicator />
    </MainLayout>
  );
}

export function App() {
  return (
    <ThemeProvider>
      <ToastProvider>
        <BrowserRouter>
          <PortalAuthProvider>
            <PortalShell />
          </PortalAuthProvider>
        </BrowserRouter>
      </ToastProvider>
    </ThemeProvider>
  );
}

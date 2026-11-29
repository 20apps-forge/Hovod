import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { deleteViewerLibraryItem, fetchViewerLibrary } from '../lib/api.js';
import {
  buildAdminPortalUrl,
  getUserInitials,
  usePortalAuth,
  type DemoQuickAccount,
} from '../lib/auth.js';
import {
  clearLibraryEntries,
  HISTORY_STORAGE_KEY,
  LIKED_STORAGE_KEY,
  readLibraryEntries,
  WATCH_LATER_STORAGE_KEY,
  type ThemeMode,
} from '../lib/preferences.js';
import { useTheme } from '../lib/theme.js';
import { useToast } from '../lib/toast.js';
import { useOnlineStatus, usePWAInstall } from '../lib/pwa.js';
import { PWAInstallButton } from '../components/PwaControls.js';
import {
  Badge,
  BookmarkIcon,
  Button,
  Card,
  ClockIcon,
  HeartIcon,
  MoonIcon,
  SettingsIcon,
  SunIcon,
  UploadIcon,
} from '../components/ui/index.js';

export function SettingsPage() {
  const { theme, setTheme } = useTheme();
  const { showToast } = useToast();
  const {
    user,
    token,
    org,
    role,
    authMode,
    demoEnabled,
    demoAccounts,
    adminUrl,
    canAccessAdmin,
    openAuthModal,
    quickDemoLogin,
    logout,
  } = usePortalAuth();
  const isSignedIn = Boolean(user && token);
  const isOnline = useOnlineStatus();
  const { isInstalled } = usePWAInstall();

  const [counts, setCounts] = useState(() => ({
    history: readLibraryEntries(HISTORY_STORAGE_KEY).length,
    watchLater: readLibraryEntries(WATCH_LATER_STORAGE_KEY).length,
    liked: readLibraryEntries(LIKED_STORAGE_KEY).length,
  }));
  const [clearingKey, setClearingKey] = useState<string | null>(null);
  const [switchingEmail, setSwitchingEmail] = useState<string | null>(null);

  useEffect(() => {
    if (!isSignedIn) {
      setCounts({
        history: readLibraryEntries(HISTORY_STORAGE_KEY).length,
        watchLater: readLibraryEntries(WATCH_LATER_STORAGE_KEY).length,
        liked: readLibraryEntries(LIKED_STORAGE_KEY).length,
      });
      return;
    }

    const controller = new AbortController();
    Promise.all([
      fetchViewerLibrary('history', 100, controller.signal),
      fetchViewerLibrary('watch-later', 100, controller.signal),
      fetchViewerLibrary('liked', 100, controller.signal),
    ])
      .then(([h, w, l]) => {
        setCounts({
          history: h.length,
          watchLater: w.length,
          liked: l.length,
        });
      })
      .catch(() => {});

    return () => controller.abort();
  }, [isSignedIn]);

  const totalLibraryCount = counts.history + counts.watchLater + counts.liked;

  const handleSelectTheme = (next: ThemeMode) => {
    if (theme === next) return;
    setTheme(next);
    showToast(`Theme switched to ${next === 'dark' ? 'Dark' : 'Light'}`, 'success');
  };

  const handleClear = async (target: 'history' | 'watchLater' | 'liked' | 'all') => {
    if (clearingKey) return;
    setClearingKey(target);

    try {
      if (target === 'all') {
        if (isSignedIn) {
          await Promise.all([
            deleteViewerLibraryItem('history'),
            deleteViewerLibraryItem('watch-later'),
            deleteViewerLibraryItem('liked'),
          ]);
        } else {
          const ok =
            clearLibraryEntries(HISTORY_STORAGE_KEY) &&
            clearLibraryEntries(WATCH_LATER_STORAGE_KEY) &&
            clearLibraryEntries(LIKED_STORAGE_KEY);
          if (!ok) {
            showToast('Failed to clear library', 'error');
            return;
          }
        }
        setCounts({ history: 0, watchLater: 0, liked: 0 });
        showToast('All library lists cleared', 'success');
        return;
      }

      const map = {
        history: { key: HISTORY_STORAGE_KEY, apiKind: 'history' as const, label: 'History' },
        watchLater: {
          key: WATCH_LATER_STORAGE_KEY,
          apiKind: 'watch-later' as const,
          label: 'Watch Later',
        },
        liked: { key: LIKED_STORAGE_KEY, apiKind: 'liked' as const, label: 'Liked Videos' },
      }[target];

      if (isSignedIn) {
        await deleteViewerLibraryItem(map.apiKind);
        setCounts((prev) => ({ ...prev, [target]: 0 }));
        showToast(`${map.label} cleared`, 'success');
        return;
      }

      if (!clearLibraryEntries(map.key)) {
        showToast(`Failed to clear ${map.label}`, 'error');
        return;
      }
      setCounts((prev) => ({ ...prev, [target]: 0 }));
      showToast(`${map.label} cleared`, 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to clear library data';
      showToast(msg, 'error');
    } finally {
      setClearingKey(null);
    }
  };

  const handleQuickSwitch = async (account: DemoQuickAccount) => {
    if (switchingEmail) return;
    if (user?.email.toLowerCase() === account.email.toLowerCase()) {
      showToast(`Already signed in as ${account.name}`, 'info');
      return;
    }
    setSwitchingEmail(account.email);
    try {
      await quickDemoLogin(account);
      showToast(`Signed in as ${account.name} (${account.role})`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Quick sign-in failed', 'error');
    } finally {
      setSwitchingEmail(null);
    }
  };

  const handleSignOut = async () => {
    await logout();
    showToast('Signed out', 'info');
  };

  const libraryRows = [
    {
      id: 'history' as const,
      label: 'Watch History',
      href: '/history',
      count: counts.history,
      icon: <ClockIcon className="w-3.5 h-3.5" />,
    },
    {
      id: 'watchLater' as const,
      label: 'Watch Later',
      href: '/watch-later',
      count: counts.watchLater,
      icon: <BookmarkIcon className="w-3.5 h-3.5" />,
    },
    {
      id: 'liked' as const,
      label: 'Liked Videos',
      href: '/liked',
      count: counts.liked,
      icon: <HeartIcon className="w-3.5 h-3.5" />,
    },
  ];

  return (
    <div className="max-w-5xl mx-auto space-y-2.5" data-testid="settings-page">
      {/* Compact Page Header */}
      <Card className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="w-6 h-6 rounded-[var(--sd-radius-sm)] bg-[var(--sd-surface-hover)] border border-[var(--sd-border)] grid place-items-center text-[var(--sd-text-muted)] shrink-0">
            <SettingsIcon className="w-3.5 h-3.5" />
          </span>
          <h1 className="text-sm font-semibold text-[var(--sd-text)] truncate">Settings</h1>
          <Badge variant={isOnline ? 'success' : 'warning'}>
            {isOnline ? 'Online' : 'Offline'}
          </Badge>
          <Badge variant={authMode === 'demo' ? 'warning' : 'success'}>
            {authMode === 'demo' ? 'DEV DEMO AUTH' : 'PRODUCTION AUTH'}
          </Badge>
        </div>

        <div className="flex items-center gap-1.5">
          <Link to="/library">
            <Button variant="secondary" size="sm">
              <BookmarkIcon className="w-3.5 h-3.5" />
              <span>Library ({totalLibraryCount})</span>
            </Button>
          </Link>
          <Link to="/">
            <Button variant="ghost" size="sm">
              Home
            </Button>
          </Link>
        </div>
      </Card>

      {/* Main 2-Column Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5 items-start">
        {/* Left Column: Account, Demo Role Switcher & Studio Access */}
        <div className="lg:col-span-7 space-y-2.5">
          <Card padded={false} className="overflow-hidden" data-testid="settings-auth-card">
            <div className="px-3.5 py-2 border-b border-[var(--sd-border)] flex items-center justify-between gap-2 bg-[var(--sd-bg)]/40">
              <span className="text-xs font-semibold text-[var(--sd-text)]">
                Account &amp; Workspace
              </span>
              <Badge variant={user ? 'accent' : 'neutral'}>
                {user && role ? role.toUpperCase() : 'GUEST'}
              </Badge>
            </div>

            <div className="p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="w-9 h-9 rounded-[var(--sd-radius-md)] bg-[var(--sd-accent)] text-[var(--sd-accent-text)] text-xs font-semibold flex items-center justify-center shrink-0">
                    {user ? getUserInitials(user.name || user.email) : 'SD'}
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[var(--sd-text)] truncate">
                      {user ? user.name : 'Guest Viewer'}
                    </p>
                    <p className="text-[11px] text-[var(--sd-text-muted)] truncate">
                      {user ? user.email : 'Not signed in — using local browser storage'}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <Button
                    variant={user ? 'secondary' : 'primary'}
                    size="sm"
                    onClick={openAuthModal}
                    data-testid="settings-open-auth-btn"
                  >
                    {user ? 'Account' : 'Sign In'}
                  </Button>
                  {user && (
                    <Button
                      variant="danger"
                      size="sm"
                      onClick={handleSignOut}
                      data-testid="settings-signout-btn"
                    >
                      Sign Out
                    </Button>
                  )}
                </div>
              </div>

              {/* Compact Key-Value Metadata Strip */}
              <div className="grid grid-cols-3 gap-2 pt-2.5 border-t border-[var(--sd-border)] text-[11px]">
                <div className="min-w-0">
                  <p className="text-[var(--sd-text-subtle)]">Organization</p>
                  <p className="font-medium text-[var(--sd-text)] truncate">
                    {org?.name ?? 'Public Portal'}
                  </p>
                </div>
                <div className="min-w-0">
                  <p className="text-[var(--sd-text-subtle)]">Library Sync</p>
                  <p className="font-medium text-[var(--sd-text)] truncate">
                    {isSignedIn ? 'Cloud DB Synced' : 'Browser Local'}
                  </p>
                </div>
                <div className="min-w-0">
                  <p className="text-[var(--sd-text-subtle)]">Studio Access</p>
                  <p className="font-medium text-[var(--sd-text)] truncate">
                    {canAccessAdmin ? 'Enabled' : 'Viewer Only'}
                  </p>
                </div>
              </div>

              {/* Admin / Studio Quick Bar when signed in with owner/admin */}
              {canAccessAdmin && (
                <div className="pt-2.5 border-t border-[var(--sd-border)] flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] text-[var(--sd-text-muted)]">
                    Admin Studio controls available for your role
                  </span>
                  <div className="flex items-center gap-1.5">
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() =>
                        window.location.assign(buildAdminPortalUrl(adminUrl, '/videos/new'))
                      }
                    >
                      <UploadIcon className="w-3.5 h-3.5" />
                      <span>Upload Video</span>
                    </Button>
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => window.location.assign(buildAdminPortalUrl(adminUrl, '/'))}
                    >
                      Open Admin Studio
                    </Button>
                  </div>
                </div>
              )}

              {/* Quick Demo Role Switcher when demo mode is active */}
              {demoEnabled && demoAccounts.length > 0 && (
                <div className="pt-2.5 border-t border-[var(--sd-border)] space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-medium text-[var(--sd-text-subtle)]">
                      Quick Role Switch
                    </span>
                    <span className="text-[10px] text-[var(--sd-text-subtle)]">
                      Instant one-click session
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {demoAccounts.map((acc) => {
                      const isCurrent =
                        Boolean(user) && user?.email.toLowerCase() === acc.email.toLowerCase();
                      const isBusy = switchingEmail === acc.email;
                      return (
                        <button
                          key={acc.email}
                          type="button"
                          disabled={Boolean(switchingEmail)}
                          onClick={() => handleQuickSwitch(acc)}
                          data-testid={`settings-demo-switch-${acc.role}`}
                          className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-[var(--sd-radius-md)] border border-[var(--sd-border)] bg-[var(--sd-bg)]/50 hover:bg-[var(--sd-surface-hover)] text-left transition-colors cursor-pointer disabled:opacity-60"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-medium text-[var(--sd-text)] truncate">
                              {acc.name}
                            </p>
                            <p className="text-[10px] text-[var(--sd-text-subtle)] truncate">
                              {acc.email}
                            </p>
                          </div>
                          <Badge variant={isCurrent ? 'success' : 'neutral'}>
                            {isBusy ? '…' : isCurrent ? 'ACTIVE' : acc.role.toUpperCase()}
                          </Badge>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </Card>

          {/* Appearance & App Shell Card */}
          <Card padded={false} className="overflow-hidden">
            <div className="px-3.5 py-2 border-b border-[var(--sd-border)] flex items-center justify-between gap-2 bg-[var(--sd-bg)]/40">
              <span className="text-xs font-semibold text-[var(--sd-text)]">
                Appearance &amp; Application
              </span>
              <span className="text-[11px] text-[var(--sd-text-subtle)]">
                {theme === 'dark' ? 'Dark Mode' : 'Light Mode'}
              </span>
            </div>

            <div className="divide-y divide-[var(--sd-border)]">
              <div className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-medium text-[var(--sd-text)]">Color Theme</p>
                  <p className="text-[11px] text-[var(--sd-text-subtle)] truncate">
                    Switch interface surface and contrast palette
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <Button
                    variant="secondary"
                    size="sm"
                    active={theme === 'dark'}
                    onClick={() => handleSelectTheme('dark')}
                    data-testid="settings-theme-dark"
                  >
                    <MoonIcon className="w-3.5 h-3.5" />
                    <span>Dark</span>
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    active={theme === 'light'}
                    onClick={() => handleSelectTheme('light')}
                    data-testid="settings-theme-light"
                  >
                    <SunIcon className="w-3.5 h-3.5" />
                    <span>Light</span>
                  </Button>
                </div>
              </div>

              <div className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <p className="text-xs font-medium text-[var(--sd-text)]">
                      Progressive Web App
                    </p>
                    {isInstalled && <Badge variant="accent">Installed</Badge>}
                  </div>
                  <p className="text-[11px] text-[var(--sd-text-subtle)] truncate">
                    Offline shell cache &amp; standalone desktop/mobile launcher
                  </p>
                </div>
                <div className="shrink-0">
                  <PWAInstallButton compact />
                </div>
              </div>
            </div>
          </Card>
        </div>

        {/* Right Column: Library Data Management & Quick Links */}
        <div className="lg:col-span-5 space-y-2.5">
          <Card padded={false} className="overflow-hidden">
            <div className="px-3.5 py-2 border-b border-[var(--sd-border)] flex items-center justify-between gap-2 bg-[var(--sd-bg)]/40">
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-semibold text-[var(--sd-text)]">
                  {isSignedIn ? 'Synced Library' : 'Local Library'}
                </span>
                <Badge variant="neutral">{totalLibraryCount}</Badge>
              </div>
              <Link
                to="/library"
                className="text-[11px] font-medium text-[var(--sd-accent)] hover:underline"
              >
                View All →
              </Link>
            </div>

            <div className="divide-y divide-[var(--sd-border)]">
              {libraryRows.map((row) => (
                <div
                  key={row.id}
                  className="px-3.5 py-2 flex items-center justify-between gap-2 hover:bg-[var(--sd-surface-hover)]/40 transition-colors"
                >
                  <Link
                    to={row.href}
                    className="flex items-center gap-2 min-w-0 flex-1 text-xs font-medium text-[var(--sd-text-muted)] hover:text-[var(--sd-text)] transition-colors"
                  >
                    <span className="text-[var(--sd-text-subtle)] shrink-0">{row.icon}</span>
                    <span className="truncate">{row.label}</span>
                    <Badge variant="neutral">{row.count}</Badge>
                  </Link>

                  <div className="flex items-center gap-1 shrink-0">
                    <Link to={row.href}>
                      <Button variant="ghost" size="sm">
                        Open
                      </Button>
                    </Link>
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={row.count === 0 || Boolean(clearingKey)}
                      onClick={() => handleClear(row.id)}
                    >
                      {clearingKey === row.id ? '…' : 'Clear'}
                    </Button>
                  </div>
                </div>
              ))}
            </div>

            <div className="px-3.5 py-2 border-t border-[var(--sd-border)] bg-[var(--sd-bg)]/30 flex items-center justify-between gap-2">
              <span className="text-[11px] text-[var(--sd-text-subtle)]">
                {isSignedIn ? 'Synced with your account' : 'Stored in this browser'}
              </span>
              <Button
                variant="danger"
                size="sm"
                disabled={totalLibraryCount === 0 || Boolean(clearingKey)}
                onClick={() => handleClear('all')}
                data-testid="settings-clear-all-btn"
              >
                {clearingKey === 'all' ? 'Clearing…' : 'Clear All'}
              </Button>
            </div>
          </Card>

          {/* Compact Platform & Legal Directory Card */}
          <Card padded={false} className="overflow-hidden">
            <div className="px-3.5 py-2 border-b border-[var(--sd-border)] flex items-center justify-between gap-2 bg-[var(--sd-bg)]/40">
              <span className="text-xs font-semibold text-[var(--sd-text)]">
                Platform &amp; Policies
              </span>
              <span className="text-[11px] text-[var(--sd-text-subtle)]">StreamDock v1</span>
            </div>

            <div className="p-3 flex flex-wrap items-center gap-1.5">
              <Link to="/about">
                <Button variant="secondary" size="sm">
                  About
                </Button>
              </Link>
              <Link to="/press">
                <Button variant="secondary" size="sm">
                  Press
                </Button>
              </Link>
              <Link to="/terms">
                <Button variant="secondary" size="sm">
                  Terms
                </Button>
              </Link>
              <Link to="/privacy">
                <Button variant="secondary" size="sm">
                  Privacy
                </Button>
              </Link>
              <Link to="/contact">
                <Button variant="secondary" size="sm">
                  Contact
                </Button>
              </Link>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}

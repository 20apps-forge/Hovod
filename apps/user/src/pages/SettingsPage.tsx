import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { deleteViewerLibraryItem, fetchViewerLibrary } from '../lib/api.js';
import { getUserInitials, usePortalAuth } from '../lib/auth.js';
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
import { Badge, Button, Card, Divider, MoonIcon, SunIcon } from '../components/ui/index.js';

export function SettingsPage() {
  const { theme, setTheme } = useTheme();
  const { showToast } = useToast();
  const { user, token, org, role, authMode, openAuthModal, logout } = usePortalAuth();
  const isSignedIn = Boolean(user && token);
  const isOnline = useOnlineStatus();
  const { isInstalled } = usePWAInstall();

  const [counts, setCounts] = useState(() => ({
    history: readLibraryEntries(HISTORY_STORAGE_KEY).length,
    watchLater: readLibraryEntries(WATCH_LATER_STORAGE_KEY).length,
    liked: readLibraryEntries(LIKED_STORAGE_KEY).length,
  }));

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

  const handleSelectTheme = (next: ThemeMode) => {
    setTheme(next);
    showToast(`Theme switched to ${next === 'dark' ? 'Dark' : 'Light'}`, 'success');
  };

  const handleClear = async (target: 'history' | 'watchLater' | 'liked') => {
    const map = {
      history: { key: HISTORY_STORAGE_KEY, apiKind: 'history' as const, label: 'History' },
      watchLater: { key: WATCH_LATER_STORAGE_KEY, apiKind: 'watch-later' as const, label: 'Watch Later' },
      liked: { key: LIKED_STORAGE_KEY, apiKind: 'liked' as const, label: 'Liked Videos' },
    }[target];

    if (isSignedIn) {
      try {
        await deleteViewerLibraryItem(map.apiKind);
        setCounts((prev) => ({ ...prev, [target]: 0 }));
        showToast(`${map.label} cleared`, 'success');
      } catch (err) {
        const msg = err instanceof Error ? err.message : `Failed to clear ${map.label}`;
        showToast(msg, 'error');
      }
      return;
    }

    if (!clearLibraryEntries(map.key)) {
      showToast(`Failed to clear ${map.label}`, 'error');
      return;
    }
    setCounts((prev) => ({ ...prev, [target]: 0 }));
    showToast(`${map.label} cleared`, 'success');
  };

  const handleSignOut = async () => {
    await logout();
    showToast('Signed out', 'info');
  };

  return (
    <div className="max-w-2xl space-y-3" data-testid="settings-page">
      <Card className="flex items-center justify-between gap-2">
        <h1 className="text-base font-medium text-[var(--sd-text)]">Settings</h1>
        <Badge variant={authMode === 'demo' ? 'warning' : 'success'}>
          {authMode === 'demo' ? 'DEV DEMO AUTH' : 'PRODUCTION AUTH'}
        </Badge>
      </Card>

      <Card className="space-y-3" data-testid="settings-auth-card">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-8 h-8 rounded-[var(--sd-radius-md)] bg-[var(--sd-accent)] text-white text-xs font-semibold flex items-center justify-center shrink-0">
              {user ? getUserInitials(user.name || user.email) : 'SD'}
            </span>
            <div className="min-w-0">
              <p className="text-sm font-medium text-[var(--sd-text)] truncate">
                {user ? user.name : 'Guest Viewer'}
              </p>
              <p className="text-xs text-[var(--sd-text-muted)] truncate">
                {user ? `${user.email}${org ? ` • ${org.name}` : ''}` : 'Not signed in'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {user && role && <Badge variant="accent">{role.toUpperCase()}</Badge>}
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
      </Card>

      <Card className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <span className="text-sm font-medium text-[var(--sd-text)]">Theme</span>
          <div className="flex items-center gap-1.5">
            <Button
              variant="secondary"
              size="sm"
              active={theme === 'dark'}
              onClick={() => handleSelectTheme('dark')}
              data-testid="settings-theme-dark"
            >
              <MoonIcon />
              <span>Dark</span>
            </Button>
            <Button
              variant="secondary"
              size="sm"
              active={theme === 'light'}
              onClick={() => handleSelectTheme('light')}
              data-testid="settings-theme-light"
            >
              <SunIcon />
              <span>Light</span>
            </Button>
          </div>
        </div>

        <Divider />

        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-medium text-[var(--sd-text)]">
              {isSignedIn ? 'Synced Library' : 'Local Library'}
            </p>
            <Link
              to="/library"
              className="text-xs font-medium text-[var(--sd-accent)] hover:underline"
            >
              Open Library →
            </Link>
          </div>

          <div className="flex items-center justify-between gap-2">
            <Link
              to="/history"
              className="text-xs text-[var(--sd-text-muted)] hover:text-[var(--sd-text)] flex items-center gap-2 transition-colors"
            >
              <span>History</span>
              <Badge variant="neutral">{counts.history}</Badge>
            </Link>
            <Button
              variant="secondary"
              size="sm"
              disabled={counts.history === 0}
              onClick={() => handleClear('history')}
            >
              Clear
            </Button>
          </div>

          <div className="flex items-center justify-between gap-2">
            <Link
              to="/watch-later"
              className="text-xs text-[var(--sd-text-muted)] hover:text-[var(--sd-text)] flex items-center gap-2 transition-colors"
            >
              <span>Watch Later</span>
              <Badge variant="neutral">{counts.watchLater}</Badge>
            </Link>
            <Button
              variant="secondary"
              size="sm"
              disabled={counts.watchLater === 0}
              onClick={() => handleClear('watchLater')}
            >
              Clear
            </Button>
          </div>

          <div className="flex items-center justify-between gap-2">
            <Link
              to="/liked"
              className="text-xs text-[var(--sd-text-muted)] hover:text-[var(--sd-text)] flex items-center gap-2 transition-colors"
            >
              <span>Liked Videos</span>
              <Badge variant="neutral">{counts.liked}</Badge>
            </Link>
            <Button
              variant="secondary"
              size="sm"
              disabled={counts.liked === 0}
              onClick={() => handleClear('liked')}
            >
              Clear
            </Button>
          </div>
        </div>

        <Divider />

        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="text-sm font-medium text-[var(--sd-text)]">App &amp; Offline</span>
            <Badge variant={isOnline ? 'success' : 'warning'}>
              {isOnline ? 'Online' : 'Offline'}
            </Badge>
            {isInstalled && <Badge variant="accent">Installed</Badge>}
          </div>
          <PWAInstallButton />
        </div>
      </Card>
    </div>
  );
}

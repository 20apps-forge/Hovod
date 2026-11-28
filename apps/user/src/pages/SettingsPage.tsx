import { useState } from 'react';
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
  const isOnline = useOnlineStatus();
  const { isInstalled } = usePWAInstall();

  const [counts, setCounts] = useState(() => ({
    history: readLibraryEntries(HISTORY_STORAGE_KEY).length,
    watchLater: readLibraryEntries(WATCH_LATER_STORAGE_KEY).length,
    liked: readLibraryEntries(LIKED_STORAGE_KEY).length,
  }));

  const handleSelectTheme = (next: ThemeMode) => {
    setTheme(next);
    showToast(`Theme switched to ${next === 'dark' ? 'Dark' : 'Light'}`, 'success');
  };

  const handleClear = (target: 'history' | 'watchLater' | 'liked') => {
    const map = {
      history: { key: HISTORY_STORAGE_KEY, label: 'History' },
      watchLater: { key: WATCH_LATER_STORAGE_KEY, label: 'Watch Later' },
      liked: { key: LIKED_STORAGE_KEY, label: 'Liked Videos' },
    }[target];
    if (!clearLibraryEntries(map.key)) {
      showToast(`Failed to clear ${map.label}`, 'error');
      return;
    }
    setCounts((prev) => ({ ...prev, [target]: 0 }));
    showToast(`${map.label} cleared`, 'success');
  };

  return (
    <div className="max-w-2xl space-y-3" data-testid="settings-page">
      <Card>
        <h1 className="text-base font-medium text-[var(--sd-text)]">Settings</h1>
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
          <p className="text-sm font-medium text-[var(--sd-text)]">Local Library</p>

          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-[var(--sd-text-muted)] flex items-center gap-2">
              History <Badge variant="neutral">{counts.history}</Badge>
            </span>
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
            <span className="text-xs text-[var(--sd-text-muted)] flex items-center gap-2">
              Watch Later <Badge variant="neutral">{counts.watchLater}</Badge>
            </span>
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
            <span className="text-xs text-[var(--sd-text-muted)] flex items-center gap-2">
              Liked Videos <Badge variant="neutral">{counts.liked}</Badge>
            </span>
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

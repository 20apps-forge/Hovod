import { useState } from 'react';
import { useOnlineStatus, usePWAInstall } from '../lib/pwa.js';
import { useToast } from '../lib/toast.js';
import { AlertIcon, Button, DownloadIcon, Modal } from './ui/index.js';

export interface PwaInstallButtonProps {
  compact?: boolean;
}

export function PWAInstallButton({ compact = false }: PwaInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const { showToast } = useToast();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  const handleInstall = async () => {
    const result = await install();
    if (result === 'accepted') {
      showToast('StreamDock installed', 'success');
    } else if (result === 'dismissed') {
      showToast('App installation cancelled', 'info');
    } else {
      showToast('Install prompt unavailable in this browser', 'info');
    }
  };

  if (isInstallable) {
    return (
      <Button
        variant="secondary"
        size="sm"
        onClick={handleInstall}
        aria-label="Install StreamDock app"
        data-testid="pwa-install-button"
      >
        <DownloadIcon />
        <span className={compact ? 'hidden sm:inline' : ''}>Install App</span>
      </Button>
    );
  }

  if (isIOS) {
    return (
      <>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => setShowIOSGuide(true)}
          aria-label="Install StreamDock on iOS"
          data-testid="pwa-ios-button"
        >
          <DownloadIcon />
          <span className={compact ? 'hidden sm:inline' : ''}>Install</span>
        </Button>

        <Modal open={showIOSGuide} title="Install StreamDock" onClose={() => setShowIOSGuide(false)}>
          <div className="space-y-3 text-xs text-[var(--sd-text)]">
            <p>1. Tap the Share button in Safari.</p>
            <p>2. Select Add to Home Screen.</p>
            <div className="pt-1 flex justify-end">
              <Button variant="primary" size="sm" onClick={() => setShowIOSGuide(false)}>
                Done
              </Button>
            </div>
          </div>
        </Modal>
      </>
    );
  }

  return null;
}

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();

  if (isOnline) {
    return null;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="offline-indicator"
      className="fixed bottom-3 left-3 z-40 flex items-center gap-2 rounded-[var(--sd-radius-md)] border border-[var(--sd-warning)] bg-[var(--sd-surface)] px-3 py-1.5 text-xs text-[var(--sd-text)] shadow-none"
    >
      <AlertIcon className="w-3.5 h-3.5 text-[var(--sd-warning)] shrink-0" />
      <span>Offline — Cached data active</span>
    </div>
  );
}

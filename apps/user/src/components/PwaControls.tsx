import { useEffect, useState } from 'react';
import { useOnlineStatus, usePWAInstall } from '../lib/pwa.js';
import { useToast } from '../lib/toast.js';
import { AlertIcon, Badge, Button, Divider, DownloadIcon, Modal } from './ui/index.js';

export interface PwaInstallButtonProps {
  compact?: boolean;
  fullWidth?: boolean;
}

export function PWAInstallButton({ compact = false, fullWidth = false }: PwaInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const { showToast } = useToast();
  const [showGuide, setShowGuide] = useState(false);
  const [swReady, setSwReady] = useState(false);

  useEffect(() => {
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.getRegistration().then((reg) => {
        setSwReady(Boolean(reg));
      }).catch(() => {});
    }
  }, [showGuide]);

  if (isInstalled) {
    return null;
  }

  const handleInstallClick = async () => {
    if (isInstallable) {
      const result = await install();
      if (result === 'accepted') {
        showToast('StreamDock app installed', 'success');
      } else if (result === 'dismissed') {
        showToast('App installation cancelled', 'info');
      } else {
        setShowGuide(true);
      }
      return;
    }
    setShowGuide(true);
  };

  return (
    <>
      <Button
        variant="secondary"
        size="sm"
        onClick={handleInstallClick}
        aria-label="Install StreamDock app"
        data-testid="pwa-install-button"
        className={fullWidth ? 'w-full justify-center' : ''}
      >
        <DownloadIcon className="w-3.5 h-3.5 shrink-0" />
        <span className={compact ? 'hidden xl:inline' : ''}>Install App</span>
      </Button>

      <Modal
        open={showGuide}
        title="Install StreamDock App (PWA)"
        onClose={() => setShowGuide(false)}
      >
        <div className="space-y-3 text-xs text-[var(--sd-text)]" data-testid="pwa-install-modal">
          <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-[var(--sd-radius-md)] bg-[var(--sd-surface-muted)] border border-[var(--sd-border)]">
            <span className="font-semibold text-[var(--sd-text)]">Progressive Web App Ready</span>
            <div className="flex items-center gap-1.5">
              <Badge variant="success">{swReady ? 'SW Active' : 'Manifest Ready'}</Badge>
              <Badge variant="neutral">Offline Shell</Badge>
            </div>
          </div>

          {isIOS ? (
            <div className="space-y-2 p-3 rounded-[var(--sd-radius-md)] border border-[var(--sd-border)] bg-[var(--sd-bg)]">
              <p className="font-semibold text-[var(--sd-text)]">Install on iPhone or iPad (Safari)</p>
              <ol className="list-decimal list-inside space-y-1.5 text-[var(--sd-text-muted)]">
                <li>Tap the <strong className="text-[var(--sd-text)] font-semibold">Share</strong> button in Safari&apos;s toolbar.</li>
                <li>Scroll down and tap <strong className="text-[var(--sd-text)] font-semibold">Add to Home Screen</strong>.</li>
                <li>Tap <strong className="text-[var(--sd-text)] font-semibold">Add</strong> to launch StreamDock in full-screen standalone mode.</li>
              </ol>
            </div>
          ) : (
            <div className="space-y-2 p-3 rounded-[var(--sd-radius-md)] border border-[var(--sd-border)] bg-[var(--sd-bg)]">
              <p className="font-semibold text-[var(--sd-text)]">Install on Desktop or Android</p>
              <ol className="list-decimal list-inside space-y-1.5 text-[var(--sd-text-muted)]">
                <li>Click the <strong className="text-[var(--sd-text)] font-semibold">Install StreamDock</strong> icon in your browser&apos;s address bar (Chrome / Edge / Brave).</li>
                <li>On Android, open the browser menu (<strong className="text-[var(--sd-text)] font-semibold">⋮</strong>) and tap <strong className="text-[var(--sd-text)] font-semibold">Install app</strong> or <strong className="text-[var(--sd-text)] font-semibold">Add to Home screen</strong>.</li>
              </ol>
            </div>
          )}

          <Divider />

          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] text-[var(--sd-text-subtle)]">
              Works offline with cached catalog &amp; standalone window
            </span>
            <Button
              variant="primary"
              size="sm"
              onClick={() => setShowGuide(false)}
              data-testid="pwa-modal-done-btn"
            >
              Done
            </Button>
          </div>
        </div>
      </Modal>
    </>
  );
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
      className="fixed bottom-16 md:bottom-3 left-3 z-40 flex items-center gap-2 rounded-[var(--sd-radius-md)] border border-[var(--sd-warning)] bg-[var(--sd-surface)] px-3 py-1.5 text-xs text-[var(--sd-text)] shadow-none"
    >
      <AlertIcon className="w-3.5 h-3.5 text-[var(--sd-warning)] shrink-0" />
      <span>Offline — Cached data active</span>
    </div>
  );
}

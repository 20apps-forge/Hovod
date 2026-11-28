import { registerSW } from 'virtual:pwa-register';

export function registerPwaServiceWorker(): void {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return;
  }

  registerSW({
    immediate: true,
    onRegisteredSW(swUrl, registration) {
      if (registration) {
        registration.update().catch(() => {
          // Non-fatal background update check
        });
      }
      void swUrl;
    },
    onRegisterError() {
      // Service worker unavailable in restricted contexts
    },
  });
}

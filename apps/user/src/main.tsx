import { Component, StrictMode, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/globals.css';
import { App } from './App.js';
import { registerPwaServiceWorker } from './lib/sw-register.js';

registerPwaServiceWorker();

class RootErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error) {
    console.error('[streamdock] Unhandled portal render error:', error);
  }

  render() {
    if (this.state.error) {
      return (
        <div
          data-testid="root-error-boundary"
          className="min-h-screen flex items-center justify-center bg-[var(--sd-bg)] text-[var(--sd-text)] p-4"
        >
          <div className="max-w-md w-full rounded-[var(--sd-radius-lg)] bg-[var(--sd-surface)] border border-[var(--sd-border)] p-5 text-center space-y-3">
            <h1 className="text-base font-semibold text-[var(--sd-text)]">
              Something went wrong
            </h1>
            <p className="text-xs text-[var(--sd-text-muted)]">
              An unexpected display error occurred. Reload the page or return home.
            </p>
            <div className="flex items-center justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => window.location.assign('/')}
                className="h-8 px-3 rounded-[var(--sd-radius-md)] bg-[var(--sd-surface-muted)] hover:bg-[var(--sd-surface-hover)] border border-[var(--sd-border)] text-xs font-medium text-[var(--sd-text)] cursor-pointer"
              >
                Go Home
              </button>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="h-8 px-3 rounded-[var(--sd-radius-md)] bg-[var(--sd-accent)] hover:bg-[var(--sd-accent-hover)] text-xs font-medium text-[var(--sd-accent-text)] cursor-pointer"
              >
                Reload
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RootErrorBoundary>
      <App />
    </RootErrorBoundary>
  </StrictMode>,
);

import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  buildAdminPortalUrl,
  getUserInitials,
  usePortalAuth,
  type DemoAccountRole,
  type PortalDemoAccount,
} from '../lib/auth.js';
import { useToast } from '../lib/toast.js';
import {
  Alert,
  Badge,
  Button,
  Divider,
  Input,
  Modal,
} from './ui/index.js';

export function AuthModal() {
  const navigate = useNavigate();
  const { showToast } = useToast();
  const {
    user,
    org,
    role,
    authMode,
    demoAccounts,
    registrationEnabled,
    adminUrl,
    isDedicatedAdminDomain,
    canAccessAdmin,
    modalOpen,
    closeAuthModal,
    loginWithPassword,
    signupWithPassword,
    loginWithDemoAccount,
    logout,
  } = usePortalAuth();

  const [tab, setTab] = useState<'login' | 'signup'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [demoLoading, setDemoLoading] = useState<DemoAccountRole | null>(null);

  const busy = submitting || demoLoading !== null;
  const isDemoMode = authMode === 'demo' && demoAccounts.length > 0;
  const adminDemo = demoAccounts.find((a) => a.role === 'admin');
  const userDemos = demoAccounts.filter((a) => a.role !== 'admin');

  const handleClose = () => {
    if (busy) return;
    setErrorMsg(null);
    closeAuthModal();
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const trimmedEmail = email.trim();
    const trimmedName = name.trim();

    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setErrorMsg('Enter a valid email address');
      return;
    }
    if (password.length < 8) {
      setErrorMsg('Password must be at least 8 characters');
      return;
    }
    if (tab === 'signup' && !trimmedName) {
      setErrorMsg('Enter your name to create an account');
      return;
    }

    setSubmitting(true);
    try {
      if (tab === 'signup') {
        const created = await signupWithPassword({
          name: trimmedName,
          email: trimmedEmail,
          password,
        });
        showToast(`Account created — signed in as ${created.name}`, 'success');
      } else {
        const loggedIn = await loginWithPassword(trimmedEmail, password);
        showToast(`Signed in as ${loggedIn.name}`, 'success');
      }
      setPassword('');
      closeAuthModal();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Authentication failed';
      setErrorMsg(msg);
      showToast(msg, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDemoQuickLogin = async (account: PortalDemoAccount) => {
    setErrorMsg(null);
    setDemoLoading(account.role);
    setEmail(account.email);
    if (account.quickFillPassword) {
      setPassword(account.quickFillPassword);
    }
    try {
      const loggedIn = await loginWithDemoAccount(account);
      showToast(`Signed in as ${loggedIn.name} (${account.orgRole})`, 'success');
      setPassword('');
      closeAuthModal();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Demo login failed';
      setErrorMsg(msg);
      showToast(msg, 'error');
    } finally {
      setDemoLoading(null);
    }
  };

  const handleLogout = async () => {
    await logout();
    showToast('Signed out', 'info');
    closeAuthModal();
  };

  if (user) {
    return (
      <Modal open={modalOpen} title="Account & Session" onClose={handleClose}>
        <div className="space-y-3" data-testid="user-account-modal">
          <div className="flex items-center justify-between gap-3 p-3 rounded-[var(--sd-radius-md)] bg-[var(--sd-surface-muted)] border border-[var(--sd-border)]">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="w-8 h-8 rounded-[var(--sd-radius-md)] bg-[var(--sd-accent)] text-white text-xs font-semibold flex items-center justify-center shrink-0">
                {getUserInitials(user.name || user.email)}
              </span>
              <div className="min-w-0">
                <p className="text-xs font-semibold text-[var(--sd-text)] truncate">{user.name}</p>
                <p className="text-[11px] text-[var(--sd-text-muted)] truncate">{user.email}</p>
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {role && <Badge variant="accent">{role.toUpperCase()}</Badge>}
              <Badge variant={authMode === 'demo' ? 'warning' : 'success'}>
                {authMode === 'demo' ? 'DEV DEMO' : 'PRODUCTION'}
              </Badge>
            </div>
          </div>

          {org && (
            <div className="flex items-center justify-between px-3 py-2 rounded-[var(--sd-radius-md)] border border-[var(--sd-border)] text-xs">
              <span className="text-[var(--sd-text-muted)]">Workspace</span>
              <span className="text-[var(--sd-text)] font-medium truncate">{org.name}</span>
            </div>
          )}

          {canAccessAdmin ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <a
                href={buildAdminPortalUrl(adminUrl, '/')}
                data-testid="open-admin-panel-link"
                className="h-8 px-3 rounded-[var(--sd-radius-md)] bg-[var(--sd-accent)] hover:bg-[var(--sd-accent-hover)] text-white text-xs font-medium inline-flex items-center justify-center transition-colors"
              >
                Open Admin Studio
              </a>
              <a
                href={buildAdminPortalUrl(adminUrl, '/videos/new')}
                data-testid="open-admin-upload-link"
                className="h-8 px-3 rounded-[var(--sd-radius-md)] bg-[var(--sd-surface-muted)] hover:bg-[var(--sd-surface-hover)] border border-[var(--sd-border)] text-[var(--sd-text)] text-xs font-medium inline-flex items-center justify-center transition-colors"
              >
                Upload Video
              </a>
            </div>
          ) : (
            <div
              role="note"
              data-testid="viewer-role-notice"
              className="px-3 py-2 rounded-[var(--sd-radius-md)] bg-[var(--sd-surface-muted)] border border-[var(--sd-border)] text-xs text-[var(--sd-text-muted)]"
            >
              Signed in as a viewer account. Browse videos, comment, and manage your library.
            </div>
          )}

          <Divider />

          <div className="flex items-center justify-between gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                closeAuthModal();
                navigate('/settings');
              }}
            >
              Portal Settings
            </Button>
            <Button
              variant="danger"
              size="sm"
              onClick={handleLogout}
              data-testid="user-logout-btn"
            >
              Sign Out
            </Button>
          </div>
        </div>
      </Modal>
    );
  }

  return (
    <Modal
      open={modalOpen}
      title={tab === 'signup' ? 'Create StreamDock Account' : 'Sign In to StreamDock'}
      onClose={handleClose}
    >
      <div className="space-y-3" data-testid="user-auth-modal">
        {registrationEnabled && (
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-[var(--sd-radius-md)] bg-[var(--sd-bg)] border border-[var(--sd-border)]">
            <Button
              type="button"
              variant={tab === 'login' ? 'primary' : 'ghost'}
              size="sm"
              onClick={() => {
                setTab('login');
                setErrorMsg(null);
              }}
              data-testid="auth-tab-login"
            >
              Sign In
            </Button>
            <Button
              type="button"
              variant={tab === 'signup' ? 'primary' : 'ghost'}
              size="sm"
              onClick={() => {
                setTab('signup');
                setErrorMsg(null);
              }}
              data-testid="auth-tab-signup"
            >
              Create Account
            </Button>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-2.5">
          {tab === 'signup' && (
            <Input
              id="portal-auth-name"
              label="Name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Your name"
              autoComplete="name"
              disabled={busy}
            />
          )}

          <Input
            id="portal-auth-email"
            label="Email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            autoComplete="email"
            disabled={busy}
          />

          <Input
            id="portal-auth-password"
            label="Password"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="At least 8 characters"
            autoComplete={tab === 'signup' ? 'new-password' : 'current-password'}
            disabled={busy}
          />

          {errorMsg && <Alert variant="danger">{errorMsg}</Alert>}

          <Button
            type="submit"
            variant="primary"
            size="md"
            disabled={busy}
            className="w-full"
            data-testid="portal-auth-submit"
          >
            {submitting
              ? tab === 'signup'
                ? 'Creating account…'
                : 'Signing in…'
              : tab === 'signup'
                ? 'Create Account'
                : 'Sign In'}
          </Button>
        </form>

        {isDemoMode && (
          <div
            className="pt-3 border-t border-[var(--sd-border)] space-y-2"
            data-testid="user-demo-auth-panel"
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium uppercase tracking-wider text-[var(--sd-text-muted)]">
                Dev Demo Mode
              </span>
              <Badge variant="warning">Local Only</Badge>
            </div>

            <div className="space-y-1.5">
              {adminDemo && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleDemoQuickLogin(adminDemo)}
                  data-testid="user-demo-login-admin"
                  className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-[var(--sd-radius-md)] bg-[var(--sd-accent-subtle)] hover:bg-[var(--sd-surface-hover)] border border-[var(--sd-accent)] text-left transition-colors disabled:opacity-50"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-[var(--sd-text)]">
                      {demoLoading === 'admin' ? 'Signing in…' : 'Quick Admin Login'}
                    </div>
                    <div className="text-[11px] text-[var(--sd-text-muted)] truncate">
                      {adminDemo.email} (auto-fill)
                    </div>
                  </div>
                  <Badge variant="accent">{adminDemo.orgRole.toUpperCase()}</Badge>
                </button>
              )}

              {userDemos.map((account) => (
                <button
                  key={account.role}
                  type="button"
                  disabled={busy}
                  onClick={() => handleDemoQuickLogin(account)}
                  data-testid={`user-demo-login-${account.role}`}
                  className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-[var(--sd-radius-md)] bg-[var(--sd-surface-muted)] hover:bg-[var(--sd-surface-hover)] border border-[var(--sd-border)] text-left transition-colors disabled:opacity-50"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-[var(--sd-text)]">
                      {demoLoading === account.role ? 'Signing in…' : account.label}
                    </div>
                    <div className="text-[11px] text-[var(--sd-text-muted)] truncate">
                      {account.email}
                    </div>
                  </div>
                  <Badge variant="neutral">{account.orgRole.toUpperCase()}</Badge>
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="pt-2 border-t border-[var(--sd-border)] flex items-center justify-between text-[11px] text-[var(--sd-text-muted)]">
          <span>Admin Dashboard</span>
          <a
            href={buildAdminPortalUrl(adminUrl, '/login')}
            data-testid="open-admin-login-link"
            className="text-[var(--sd-accent)] hover:underline font-medium"
          >
            {isDedicatedAdminDomain ? 'Open Admin Studio →' : 'Open /admin/login →'}
          </a>
        </div>
      </div>
    </Modal>
  );
}

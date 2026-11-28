import { useState, useSyncExternalStore } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../lib/api.js';
import { getAuthSnapshot, isLoggedIn, setToken, stripAdminBase, subscribeAuth } from '../lib/auth.js';
import { useServerConfig } from '../lib/server-config.js';
import { useT } from '../lib/i18n/index.js';
import type { DemoAccountInfo } from '../lib/types.js';
import { AuthError, AuthField, AuthShell, AuthSubmit } from './AuthShell.js';

/** Only allow same-origin, absolute in-app paths from ?from= (no open redirect or double basename). */
export function safeRedirect(from: string | null): string {
  if (!from) return '/videos';
  if (!from.startsWith('/') || from.startsWith('//')) return '/videos';
  const normalized = stripAdminBase(from);
  if (normalized === '/' || normalized.startsWith('/login')) return '/videos';
  return normalized;
}

export function LoginPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const target = safeRedirect(searchParams.get('from'));
  useSyncExternalStore(subscribeAuth, getAuthSnapshot);
  const { authMode, demoAccounts } = useServerConfig();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [demoLoading, setDemoLoading] = useState<DemoAccountInfo['role'] | null>(null);
  const { t } = useT();

  const loginWithCredentials = async (loginEmail: string, loginPassword: string) => {
    const data = await api<{ token: string }>('/v1/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: loginEmail, password: loginPassword }),
    });
    setToken(data.token);
    navigate(target, { replace: true });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await loginWithCredentials(email, password);
    } catch (err) {
      setError(err instanceof Error ? err.message : t.common.somethingWentWrong);
    } finally {
      setLoading(false);
    }
  };

  const handleDemoLogin = async (account: DemoAccountInfo) => {
    setError('');
    setDemoLoading(account.role);
    setEmail(account.email);
    if (account.quickFillPassword) {
      setPassword(account.quickFillPassword);
    }
    try {
      if (account.quickFillPassword) {
        await loginWithCredentials(account.email, account.quickFillPassword);
      } else {
        const data = await api<{ token: string }>('/v1/auth/demo-login', {
          method: 'POST',
          body: JSON.stringify({ role: account.role }),
        });
        setToken(data.token);
        navigate(target, { replace: true });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t.common.somethingWentWrong);
    } finally {
      setDemoLoading(null);
    }
  };

  // Someone who is already signed in has nothing to do here.
  if (isLoggedIn()) return <Navigate to={target} replace />;

  const busy = loading || demoLoading !== null;
  const showDemoAuth = authMode === 'demo' && demoAccounts.length > 0;
  const adminDemo = demoAccounts.find((a) => a.role === 'admin');
  const otherDemos = demoAccounts.filter((a) => a.role !== 'admin');

  return (
    <AuthShell
      title={t.auth.signIn}
      subtitle={t.auth.enterCredentials}
      footer={
        <>
          {t.auth.noAccount}{' '}
          <Link to="/signup" className="text-accent-400 hover:text-accent-500 transition-colors font-medium">
            {t.auth.signUp}
          </Link>
        </>
      }
    >
      <form onSubmit={handleSubmit} className="space-y-3">
        <AuthField
          id="email"
          label={t.auth.email}
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
          autoComplete="email"
          placeholder={t.auth.emailPlaceholder}
        />
        <AuthField
          id="password"
          label={t.auth.password}
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
          minLength={8}
          autoComplete="current-password"
          placeholder={t.auth.yourPassword}
        />

        <div className="text-right">
          <Link to="/forgot-password" className="text-xs text-zinc-500 hover:text-zinc-300 transition-colors">
            {t.auth.forgotPassword}
          </Link>
        </div>

        {error && <AuthError message={error} />}

        <AuthSubmit disabled={busy}>{loading ? t.auth.signingIn : t.auth.signIn}</AuthSubmit>
      </form>

      {showDemoAuth && (
        <div className="mt-5 pt-4 border-t border-zinc-800/70" data-testid="demo-auth-panel">
          <div className="flex items-center justify-between mb-2.5">
            <span className="text-[11px] font-medium uppercase tracking-wider text-zinc-400">
              Dev Demo Mode
            </span>
            <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-400 border border-amber-500/20">
              Local Only
            </span>
          </div>
          <div className="grid grid-cols-1 gap-2">
            {adminDemo && (
              <button
                type="button"
                disabled={busy}
                onClick={() => handleDemoLogin(adminDemo)}
                data-testid="demo-login-admin"
                className="w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-lg bg-accent-600/15 hover:bg-accent-600/25 border border-accent-500/40 text-left transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-zinc-50">
                    {demoLoading === 'admin' ? t.auth.signingIn : 'Quick Admin Login'}
                  </div>
                  <div className="text-[11px] text-zinc-400 truncate">
                    {adminDemo.email} (auto-fill)
                  </div>
                </div>
                <span className="shrink-0 text-[10px] font-medium uppercase tracking-wide px-1.5 py-0.5 rounded bg-accent-500/20 border border-accent-500/30 text-accent-300">
                  {adminDemo.orgRole}
                </span>
              </button>
            )}

            {otherDemos.map((account) => {
              const isSigningIn = demoLoading === account.role;
              return (
                <button
                  key={account.role}
                  type="button"
                  disabled={busy}
                  onClick={() => handleDemoLogin(account)}
                  data-testid={`demo-login-${account.role}`}
                  className="w-full flex items-center justify-between gap-3 px-3 py-2 rounded-lg bg-zinc-800/50 hover:bg-zinc-800 border border-zinc-700/60 text-left transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-zinc-100">
                      {isSigningIn ? t.auth.signingIn : account.label}
                    </div>
                    <div className="text-[11px] text-zinc-500 truncate">{account.email}</div>
                  </div>
                  <span className="shrink-0 text-[10px] font-medium uppercase tracking-wide px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-700/70 text-zinc-300">
                    {account.orgRole}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </AuthShell>
  );
}

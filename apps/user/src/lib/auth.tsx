import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { writeViewerIdentity } from './preferences.js';

export type PortalAuthMode = 'demo' | 'production';
export type DemoAccountRole = 'admin' | 'user';

export interface PortalDemoAccount {
  role: DemoAccountRole;
  label: string;
  email: string;
  orgRole: 'owner' | 'member';
  quickFillPassword?: string | null;
}

export interface PortalUser {
  id: string;
  email: string;
  name: string;
}

export interface PortalOrg {
  id: string;
  name: string;
  slug: string;
  role: string;
}

export interface PortalServerConfig {
  authMode: PortalAuthMode;
  demoAccounts: PortalDemoAccount[];
  registrationEnabled: boolean;
  cloud: boolean;
  adminUrl: string;
  isDedicatedAdminDomain: boolean;
}

interface AuthResponsePayload {
  token: string;
  authMode?: PortalAuthMode;
  role?: string;
  user: PortalUser;
  org?: PortalOrg;
}

interface PortalAuthContextValue {
  user: PortalUser | null;
  org: PortalOrg | null;
  role: string | null;
  token: string | null;
  authMode: PortalAuthMode;
  demoAccounts: PortalDemoAccount[];
  registrationEnabled: boolean;
  adminUrl: string;
  isDedicatedAdminDomain: boolean;
  canAccessAdmin: boolean;
  initializing: boolean;
  modalOpen: boolean;
  openAuthModal: () => void;
  closeAuthModal: () => void;
  loginWithPassword: (email: string, password: string) => Promise<PortalUser>;
  signupWithPassword: (input: { name: string; email: string; password: string }) => Promise<PortalUser>;
  loginWithDemoAccount: (account: PortalDemoAccount) => Promise<PortalUser>;
  logout: () => Promise<void>;
}

export function resolveApiBase(
  configuredBase: string | undefined = (import.meta as { env?: { VITE_API_BASE_URL?: string } }).env
    ?.VITE_API_BASE_URL,
  currentLocation: { host: string } | undefined =
    typeof window !== 'undefined' ? window.location : undefined,
): string {
  const configured = (configuredBase || '').trim().replace(/\/+$/, '');
  if (!configured) return '';
  if (currentLocation) {
    try {
      const target = new URL(configured);
      const isLocalTarget =
        target.hostname === 'localhost' ||
        target.hostname === '127.0.0.1' ||
        target.hostname === '0.0.0.0';
      if (isLocalTarget && target.host !== currentLocation.host) {
        return '';
      }
    } catch {
      return '';
    }
  }
  return configured;
}

const API_BASE = resolveApiBase();

let memoryToken: string | null = null;

export function getPortalMemoryToken(): string | null {
  return memoryToken;
}

export function canAccessAdminStudio(role: string | null | undefined): boolean {
  const normalized = role?.trim().toLowerCase();
  return normalized === 'owner' || normalized === 'admin';
}

export function buildAdminPortalUrl(adminBaseUrl: string | null | undefined, subpath = '/'): string {
  const raw = (adminBaseUrl || '/admin').trim().replace(/\/+$/, '');
  const cleanSubpath = subpath.startsWith('/') ? subpath : `/${subpath}`;

  if (raw === '/admin') {
    return cleanSubpath === '/' ? '/admin/' : `/admin${cleanSubpath}`;
  }
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return cleanSubpath === '/' ? `${raw}/` : `${raw}${cleanSubpath}`;
    }
  } catch {
    /* ignore non-URL values and fall back safely to /admin */
  }
  return cleanSubpath === '/' ? '/admin/' : `/admin${cleanSubpath}`;
}

export function getUserInitials(nameOrEmail: string | null | undefined): string {
  const clean = (nameOrEmail || '').trim();
  if (!clean) return 'SD';
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0]![0] ?? ''}${parts[1]![0] ?? ''}`.toUpperCase();
  }
  return clean.slice(0, 2).toUpperCase();
}

const PortalAuthContext = createContext<PortalAuthContextValue | null>(null);

async function authFetchJson<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  headers.set('X-Requested-With', 'streamdock-user');
  if (memoryToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${memoryToken}`);
  }

  const res = await fetch(`${API_BASE}${path}`, {
    credentials: 'include',
    ...init,
    headers,
  });

  const body = (await res.json().catch(() => null)) as
    | { data?: T; error?: string }
    | null;

  if (!res.ok) {
    throw new Error(body?.error || `Authentication request failed (${res.status})`);
  }

  if (body && 'data' in body && body.data !== undefined) {
    return body.data;
  }
  return body as T;
}

export function PortalAuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<PortalUser | null>(null);
  const [org, setOrg] = useState<PortalOrg | null>(null);
  const [role, setRole] = useState<string | null>(null);
  const [token, setTokenState] = useState<string | null>(null);
  const [authMode, setAuthMode] = useState<PortalAuthMode>('production');
  const [demoAccounts, setDemoAccounts] = useState<PortalDemoAccount[]>([]);
  const [registrationEnabled, setRegistrationEnabled] = useState<boolean>(true);
  const [adminUrl, setAdminUrl] = useState<string>('/admin');
  const [isDedicatedAdminDomain, setIsDedicatedAdminDomain] = useState<boolean>(false);
  const [initializing, setInitializing] = useState<boolean>(true);
  const [modalOpen, setModalOpen] = useState<boolean>(false);

  const applySession = useCallback(
    (nextToken: string | null, nextUser: PortalUser | null, nextRole?: string | null, nextOrg?: PortalOrg | null) => {
      memoryToken = nextToken;
      setTokenState(nextToken);
      setUser(nextUser);
      setRole(nextRole ?? nextOrg?.role ?? null);
      setOrg(nextOrg ?? null);
      if (nextUser) {
        writeViewerIdentity({ name: nextUser.name, email: nextUser.email });
      }
    },
    [],
  );

  const hydrateMe = useCallback(async () => {
    if (!memoryToken) return;
    try {
      const me = await authFetchJson<{
        user: PortalUser;
        org: PortalOrg;
        authMode?: PortalAuthMode;
      }>('/v1/auth/me');
      if (me?.user) {
        setUser(me.user);
        writeViewerIdentity({ name: me.user.name, email: me.user.email });
      }
      if (me?.org) {
        setOrg(me.org);
        setRole(me.org.role);
      }
      if (me?.authMode === 'demo' || me?.authMode === 'production') {
        setAuthMode(me.authMode);
      }
    } catch {
      /* keep current session state */
    }
  }, []);

  useEffect(() => {
    let active = true;

    async function bootstrap() {
      try {
        const [cfgResult, sessionResult] = await Promise.allSettled([
          authFetchJson<{
            authMode?: PortalAuthMode;
            demoAccounts?: PortalDemoAccount[];
            registrationEnabled?: boolean;
            adminUrl?: string;
            isDedicatedAdminDomain?: boolean;
          }>('/v1/config'),
          authFetchJson<{
            authenticated: boolean;
            token: string | null;
            authMode?: PortalAuthMode;
            role?: string;
            user?: PortalUser;
          }>('/v1/auth/session', { method: 'POST' }),
        ]);

        if (!active) return;

        if (cfgResult.status === 'fulfilled' && cfgResult.value) {
          const cfg = cfgResult.value;
          const resolvedMode: PortalAuthMode = cfg.authMode === 'demo' ? 'demo' : 'production';
          setAuthMode(resolvedMode);
          setDemoAccounts(resolvedMode === 'demo' && Array.isArray(cfg.demoAccounts) ? cfg.demoAccounts : []);
          setRegistrationEnabled(cfg.registrationEnabled !== false);
          if (typeof cfg.adminUrl === 'string' && cfg.adminUrl.trim()) {
            setAdminUrl(cfg.adminUrl.trim());
          }
          setIsDedicatedAdminDomain(cfg.isDedicatedAdminDomain === true);
        }

        if (sessionResult.status === 'fulfilled' && sessionResult.value?.authenticated && sessionResult.value.token) {
          const s = sessionResult.value;
          applySession(s.token, s.user ?? null, s.role ?? null, null);
          await hydrateMe();
        }
      } finally {
        if (active) setInitializing(false);
      }
    }

    bootstrap();
    return () => {
      active = false;
    };
  }, [applySession, hydrateMe]);

  const loginWithPassword = useCallback(
    async (email: string, password: string): Promise<PortalUser> => {
      const data = await authFetchJson<AuthResponsePayload>('/v1/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email: email.trim(), password }),
      });
      applySession(data.token, data.user, data.role ?? null, data.org ?? null);
      await hydrateMe();
      return data.user;
    },
    [applySession, hydrateMe],
  );

  const signupWithPassword = useCallback(
    async (input: { name: string; email: string; password: string }): Promise<PortalUser> => {
      const data = await authFetchJson<AuthResponsePayload>('/v1/auth/signup', {
        method: 'POST',
        body: JSON.stringify({
          name: input.name.trim(),
          email: input.email.trim(),
          password: input.password,
        }),
      });
      applySession(data.token, data.user, data.role ?? null, data.org ?? null);
      await hydrateMe();
      return data.user;
    },
    [applySession, hydrateMe],
  );

  const loginWithDemoAccount = useCallback(
    async (account: PortalDemoAccount): Promise<PortalUser> => {
      if (authMode !== 'demo') {
        throw new Error('Demo login is disabled in production mode');
      }
      if (account.quickFillPassword) {
        return loginWithPassword(account.email, account.quickFillPassword);
      }
      const data = await authFetchJson<AuthResponsePayload>('/v1/auth/demo-login', {
        method: 'POST',
        body: JSON.stringify({ role: account.role }),
      });
      applySession(data.token, data.user, data.role ?? null, data.org ?? null);
      await hydrateMe();
      return data.user;
    },
    [authMode, applySession, hydrateMe, loginWithPassword],
  );

  const logout = useCallback(async (): Promise<void> => {
    try {
      await authFetchJson<{ success: boolean }>('/v1/auth/logout', { method: 'POST' });
    } catch {
      /* always clear client memory state */
    }
    applySession(null, null, null, null);
  }, [applySession]);

  const openAuthModal = useCallback(() => setModalOpen(true), []);
  const closeAuthModal = useCallback(() => setModalOpen(false), []);

  const canAccessAdmin = useMemo(() => canAccessAdminStudio(role), [role]);

  const value = useMemo<PortalAuthContextValue>(
    () => ({
      user,
      org,
      role,
      token,
      authMode,
      demoAccounts,
      registrationEnabled,
      adminUrl,
      isDedicatedAdminDomain,
      canAccessAdmin,
      initializing,
      modalOpen,
      openAuthModal,
      closeAuthModal,
      loginWithPassword,
      signupWithPassword,
      loginWithDemoAccount,
      logout,
    }),
    [
      user,
      org,
      role,
      token,
      authMode,
      demoAccounts,
      registrationEnabled,
      adminUrl,
      isDedicatedAdminDomain,
      canAccessAdmin,
      initializing,
      modalOpen,
      openAuthModal,
      closeAuthModal,
      loginWithPassword,
      signupWithPassword,
      loginWithDemoAccount,
      logout,
    ],
  );

  return <PortalAuthContext.Provider value={value}>{children}</PortalAuthContext.Provider>;
}

export function usePortalAuth(): PortalAuthContextValue {
  const ctx = useContext(PortalAuthContext);
  if (!ctx) {
    throw new Error('usePortalAuth must be used inside PortalAuthProvider');
  }
  return ctx;
}

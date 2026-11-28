/** Routes that are usable while logged out — never bounce them to /login. */
const PUBLIC_PATH_PREFIXES = [
  '/login',
  '/signup',
  '/forgot-password',
  '/reset-password/',
  '/invite/',
  '/embed/',
  '/watch/',
];

/** Largest value setTimeout can hold without overflowing to 0. */
const MAX_TIMEOUT_MS = 2_147_483_647;

/** Read runtime admin base path injected by the API (`'/admin'` vs `''`). */
export function getAdminBasename(): '' | '/admin' {
  if (typeof document === 'undefined') return '';
  const meta = document.querySelector('meta[name="streamdock-admin-base"]');
  const val = meta?.getAttribute('content')?.trim();
  return val === '/admin' ? '/admin' : '';
}

/** Strip the mounted admin basename from a browser pathname before matching routes. */
export function stripAdminBase(pathname: string, base: '' | '/admin' = getAdminBasename()): string {
  if (base === '/admin' && (pathname === '/admin' || pathname.startsWith('/admin/'))) {
    const stripped = pathname.slice('/admin'.length);
    return stripped || '/';
  }
  return pathname || '/';
}

/** Prefix an in-app dashboard path with the active admin basename for full-page navigations. */
export function adminPath(path: string, base: '' | '/admin' = getAdminBasename()): string {
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return `${base}${normalized}`;
}

/** Public portal origin for Watch / Embed URLs (respects split-domain `APP_URL` when injected). */
export function getPublicPortalOrigin(): string {
  if (typeof document !== 'undefined') {
    const meta = document.querySelector('meta[name="streamdock-public-url"]');
    const val = meta?.getAttribute('content')?.trim().replace(/\/+$/, '');
    if (val) return val;
  }
  return typeof window !== 'undefined' ? window.location.origin : '';
}

export function resolveApiBase(
  configuredBase: string | undefined = import.meta.env.VITE_API_BASE_URL as string | undefined,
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
let authVersion = 0;
const listeners = new Set<() => void>();
let authNavigator: ((to: string) => void) | null = null;
let restorePromise: Promise<boolean> | null = null;
let redirecting = false;

function notifyAuth(): void {
  authVersion += 1;
  for (const listener of listeners) listener();
}

export function subscribeAuth(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getAuthSnapshot(): number {
  return authVersion;
}

export function setAuthNavigator(navigator: (to: string) => void): void {
  authNavigator = navigator;
}

/* ─── Token Management (in-memory only) ──────────────────── */

export function getToken(): string | null {
  return memoryToken;
}

export function setToken(token: string): void {
  memoryToken = token;
  redirecting = false;
  scheduleExpiryLogout();
  notifyAuth();
}

export function clearToken(): void {
  const hadToken = memoryToken !== null;
  memoryToken = null;
  if (expiryTimer !== null) {
    clearTimeout(expiryTimer);
    expiryTimer = null;
  }
  if (hadToken) notifyAuth();
}

/* ─── JWT Payload ────────────────────────────────────────── */

export interface TokenPayload {
  sub: string;
  org: string;
  /** users.token_version — bumped on password change so old tokens stop working. */
  tv?: number;
  iat: number;
  exp: number;
}

function decodeToken(token: string): TokenPayload | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const json = atob(parts[1]!.replace(/-/g, '+').replace(/_/g, '/'));
    return JSON.parse(json) as TokenPayload;
  } catch {
    return null;
  }
}

/* ─── Auth Helpers ───────────────────────────────────────── */

export function isLoggedIn(): boolean {
  const token = getToken();
  if (!token) return false;
  const payload = decodeToken(token);
  if (!payload) return false;
  return payload.exp > Math.floor(Date.now() / 1000);
}

export function getUser(): TokenPayload | null {
  const token = getToken();
  if (!token) return null;
  return decodeToken(token);
}

export function getCurrentOrgId(): string | null {
  const user = getUser();
  return user?.org ?? null;
}

/* ─── Session Restore (HttpOnly cookie -> in-memory JWT) ──── */

export async function restoreSession(): Promise<boolean> {
  if (isLoggedIn()) return true;
  if (restorePromise) return restorePromise;

  restorePromise = (async () => {
    try {
      const res = await fetch(`${API_BASE}/v1/auth/session`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'X-Requested-With': 'streamdock-dashboard' },
      });
      if (!res.ok) return false;
      const json = await res.json().catch(() => null) as { data?: { token?: string } } | null;
      const token = json?.data?.token;
      if (!token) return false;
      setToken(token);
      return true;
    } catch {
      return false;
    } finally {
      restorePromise = null;
    }
  })();

  return restorePromise;
}

/* ─── Session expiry ─────────────────────────────────────── */

let expiryTimer: ReturnType<typeof setTimeout> | null = null;

function isPublicPath(pathname: string): boolean {
  const cleanPath = stripAdminBase(pathname);
  return PUBLIC_PATH_PREFIXES.some((p) => cleanPath === p || cleanPath.startsWith(p));
}

/** Build `/login?from=<current path>` for the page the user was trying to reach. */
export function loginUrlFromHere(): string {
  const cleanPath = stripAdminBase(window.location.pathname);
  const here = cleanPath + window.location.search;
  if (isPublicPath(cleanPath)) return '/login';
  return `/login?from=${encodeURIComponent(here)}`;
}

/**
 * The session is gone (expired token, or the API answered 401).
 * Drops the in-memory token and navigates to /login via SPA routing.
 */
export function handleUnauthorized(): void {
  clearToken();
  if (redirecting) return;
  if (isPublicPath(window.location.pathname)) return;
  redirecting = true;
  const target = loginUrlFromHere();
  if (authNavigator) {
    authNavigator(target);
  }
}

/**
 * Arm a timer that logs the user out the moment the JWT expires, so an idle
 * tab does not sit on a dashboard it can no longer talk to.
 * Called on every setToken(); call once at app start too.
 */
export function scheduleExpiryLogout(): void {
  if (expiryTimer !== null) {
    clearTimeout(expiryTimer);
    expiryTimer = null;
  }
  const payload = getUser();
  if (!payload) return;

  const msLeft = payload.exp * 1000 - Date.now();
  if (msLeft <= 0) {
    handleUnauthorized();
    return;
  }
  expiryTimer = setTimeout(handleUnauthorized, Math.min(msLeft, MAX_TIMEOUT_MS));
}

export function logout(): void {
  clearToken();
  fetch(`${API_BASE}/v1/auth/logout`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'X-Requested-With': 'streamdock-dashboard' },
  }).catch(() => {});
  if (authNavigator) {
    authNavigator('/login');
  }
}

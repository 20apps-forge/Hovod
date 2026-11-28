import { randomBytes } from 'node:crypto';

export const SESSION_COOKIE_NAME = 'streamdock_session';
export const AUTH_CSRF_HEADER = 'x-requested-with';
export const AUTH_CSRF_VALUE = 'streamdock-dashboard';
export const AUTH_CSRF_USER_VALUE = 'streamdock-user';

export type AuthMode = 'demo' | 'production';
export type DemoRole = 'admin' | 'user';

export interface DemoAccountDescriptor {
  role: DemoRole;
  label: string;
  email: string;
  name: string;
  orgName: string;
  orgSlug: string;
  orgRole: 'owner' | 'member';
}

export const DEMO_ACCOUNTS: readonly DemoAccountDescriptor[] = [
  {
    role: 'admin',
    label: 'Demo Admin',
    email: 'admin@demo.streamdock.local',
    name: 'Demo Admin',
    orgName: 'Demo Workspace',
    orgSlug: 'demo-workspace',
    orgRole: 'owner',
  },
  {
    role: 'user',
    label: 'Demo User',
    email: 'member@demo.streamdock.local',
    name: 'Demo User',
    orgName: 'Demo Workspace',
    orgSlug: 'demo-workspace',
    orgRole: 'member',
  },
] as const;

const devDemoPasswords: Record<DemoRole, string> = {
  admin: randomBytes(12).toString('base64url'),
  user: randomBytes(12).toString('base64url'),
};

export function getDemoAccountPassword(role: DemoRole, mode: AuthMode): string | null {
  if (mode !== 'demo') return null;
  return devDemoPasswords[role];
}

export function resolveAuthMode(nodeEnv: string | undefined): AuthMode {
  return nodeEnv === 'production' ? 'production' : 'demo';
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function generateEphemeralSecret(): string {
  return randomBytes(32).toString('hex');
}

function firstHeader(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) return value[0];
  return value;
}

export function readSessionCookie(cookieHeader: string | undefined): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const name = part.slice(0, idx).trim();
    if (name !== SESSION_COOKIE_NAME) continue;
    const raw = part.slice(idx + 1).trim();
    if (!raw) return null;
    try {
      return decodeURIComponent(raw);
    } catch {
      return raw;
    }
  }
  return null;
}

export function shouldUseSecureCookie(
  headers: Record<string, string | string[] | undefined>,
  protocol?: string,
): boolean {
  const fwdProto = firstHeader(headers['x-forwarded-proto'])?.split(',')[0]?.trim().toLowerCase();
  if (fwdProto === 'https' || protocol === 'https') return true;
  const origin = firstHeader(headers['origin'])?.trim().toLowerCase();
  if (origin?.startsWith('https://')) return true;
  const referer = firstHeader(headers['referer'])?.trim().toLowerCase();
  if (referer?.startsWith('https://')) return true;
  const hostHeader = (firstHeader(headers['x-forwarded-host']) || firstHeader(headers['host']) || '')
    .split(',')[0]
    ?.trim()
    .toLowerCase();
  const hostname = hostHeader.replace(/:\d+$/, '');
  return hostname === 'localhost' || hostname === '127.0.0.1';
}

export function buildSessionCookie(
  token: string,
  opts: { secure: boolean; maxAgeSec?: number },
): string {
  const maxAge = opts.maxAgeSec ?? 24 * 60 * 60;
  const base = `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/v1/auth; Max-Age=${maxAge}; HttpOnly`;
  return opts.secure
    ? `${base}; Secure; SameSite=None; Partitioned`
    : `${base}; SameSite=Lax`;
}

export function buildClearSessionCookie(opts: { secure: boolean }): string {
  const base = `${SESSION_COOKIE_NAME}=; Path=/v1/auth; Max-Age=0; HttpOnly`;
  return opts.secure
    ? `${base}; Secure; SameSite=None; Partitioned`
    : `${base}; SameSite=Lax`;
}

/**
 * Verify CSRF protection for cookie-authenticated auth endpoints (`/v1/auth/session`, `/v1/auth/logout`).
 * Rejects mismatched `Origin` headers and requires either a trusted-host `Origin` or the custom dashboard header.
 */
export function isTrustedCookieRequest(
  headers: Record<string, string | string[] | undefined>,
  extraTrustedHosts: readonly string[] = [],
): boolean {
  const origin = firstHeader(headers['origin'])?.trim();
  const candidateHosts = new Set<string>(
    extraTrustedHosts.map((h) => h.trim().toLowerCase()).filter(Boolean),
  );
  for (const raw of [firstHeader(headers['x-forwarded-host']), firstHeader(headers['host'])]) {
    const h = raw?.split(',')[0]?.trim().toLowerCase();
    if (h) candidateHosts.add(h);
  }

  let originMatchesHost = false;
  if (origin) {
    try {
      const originUrl = new URL(origin);
      const originHost = originUrl.host.toLowerCase();
      const originHostname = originUrl.hostname.toLowerCase();
      const matchesCandidate = Array.from(candidateHosts).some((candidate) =>
        candidate.includes(':') ? candidate === originHost : candidate === originHostname,
      );
      if (candidateHosts.size === 0 || !matchesCandidate) {
        return false;
      }
      originMatchesHost = true;
    } catch {
      return false;
    }
  }

  const csrfHeader = firstHeader(headers[AUTH_CSRF_HEADER])?.trim();
  return (
    originMatchesHost ||
    csrfHeader === AUTH_CSRF_VALUE ||
    csrfHeader === AUTH_CSRF_USER_VALUE
  );
}

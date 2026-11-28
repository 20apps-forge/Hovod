import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AUTH_CSRF_HEADER,
  AUTH_CSRF_USER_VALUE,
  AUTH_CSRF_VALUE,
  DEMO_ACCOUNTS,
  buildClearSessionCookie,
  buildSessionCookie,
  getDemoAccountPassword,
  isTrustedCookieRequest,
  readSessionCookie,
  resolveAuthMode,
  shouldUseSecureCookie,
} from '../src/services/auth-session.js';
import { parseApiEnv } from '../src/env.js';
import { getUserInitials } from '../../user/src/lib/auth.js';

test('resolveAuthMode separates development/test (demo) from production', () => {
  assert.equal(resolveAuthMode(undefined), 'demo');
  assert.equal(resolveAuthMode('development'), 'demo');
  assert.equal(resolveAuthMode('test'), 'demo');
  assert.equal(resolveAuthMode('production'), 'production');
});

test('demo account passwords are available in demo mode and strictly null in production mode', () => {
  assert.equal(DEMO_ACCOUNTS.length, 2);
  assert.equal(DEMO_ACCOUNTS[0]?.role, 'admin');
  assert.equal(DEMO_ACCOUNTS[1]?.role, 'user');

  const devAdminPass = getDemoAccountPassword('admin', 'demo');
  const devUserPass = getDemoAccountPassword('user', 'demo');
  assert.ok(devAdminPass && devAdminPass.length >= 12);
  assert.ok(devUserPass && devUserPass.length >= 12);

  assert.equal(getDemoAccountPassword('admin', 'production'), null);
  assert.equal(getDemoAccountPassword('user', 'production'), null);
});

test('parseApiEnv allows local dev mode without external infrastructure and mints ephemeral JWT_SECRET', () => {
  const devEnv = parseApiEnv({ NODE_ENV: 'development' });
  assert.equal(devEnv.NODE_ENV, 'development');
  assert.ok(devEnv.JWT_SECRET.length >= 64);
  assert.equal(devEnv.DATABASE_URL, '');
});

test('parseApiEnv strictly rejects production mode when JWT_SECRET or real DB/Redis/S3 are missing', () => {
  assert.throws(
    () => parseApiEnv({ NODE_ENV: 'production' }),
    /Production mode requires JWT_SECRET/,
  );

  assert.throws(
    () =>
      parseApiEnv({
        NODE_ENV: 'production',
        JWT_SECRET: 'a'.repeat(32),
      }),
    /Production mode requires real backend infrastructure/,
  );

  const validProd = parseApiEnv({
    NODE_ENV: 'production',
    JWT_SECRET: '0123456789abcdef0123456789abcdef',
    DATABASE_URL: 'mysql://user:pass@db.internal:3306/streamdock',
    REDIS_URL: 'redis://redis.internal:6379',
    S3_ENDPOINT: 'https://s3.internal',
    S3_BUCKET: 'streamdock-prod',
    S3_PUBLIC_BASE_URL: 'https://cdn.streamdock.example',
    S3_ACCESS_KEY_ID: 'prod-access-key',
    S3_SECRET_ACCESS_KEY: 'prod-secret-key',
  });
  assert.equal(validProd.NODE_ENV, 'production');
  assert.equal(validProd.S3_BUCKET, 'streamdock-prod');
});

test('session cookie and CSRF helpers support both Admin Dashboard and Users Portal safely', () => {
  const cookie = buildSessionCookie('jwt-token-123', { secure: true });
  assert.ok(cookie.includes('HttpOnly'));
  assert.ok(cookie.includes('Secure; SameSite=None; Partitioned'));
  assert.equal(readSessionCookie(cookie), 'jwt-token-123');

  const cleared = buildClearSessionCookie({ secure: true });
  assert.ok(cleared.includes('Max-Age=0'));

  assert.equal(
    shouldUseSecureCookie({ 'x-forwarded-proto': 'https', host: 'streamdock.example.com' }),
    true,
  );

  // Dashboard CSRF header accepted
  assert.equal(
    isTrustedCookieRequest({ [AUTH_CSRF_HEADER]: AUTH_CSRF_VALUE, host: 'localhost:3000' }),
    true,
  );
  // Users Portal CSRF header accepted
  assert.equal(
    isTrustedCookieRequest({ [AUTH_CSRF_HEADER]: AUTH_CSRF_USER_VALUE, host: 'localhost:3000' }),
    true,
  );
  // Cross-origin attacker rejected even if custom header is present
  assert.equal(
    isTrustedCookieRequest({
      origin: 'https://evil.example.com',
      host: 'streamdock.example.com',
      [AUTH_CSRF_HEADER]: AUTH_CSRF_USER_VALUE,
    }),
    false,
  );
});

test('getUserInitials formats initials for Navbar account badge', () => {
  assert.equal(getUserInitials('Demo Admin'), 'DA');
  assert.equal(getUserInitials('Demo User'), 'DU');
  assert.equal(getUserInitials('admin@demo.streamdock.local'), 'AD');
  assert.equal(getUserInitials(''), 'SD');
});

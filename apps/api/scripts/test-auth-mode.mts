import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AUTH_CSRF_HEADER,
  AUTH_CSRF_VALUE,
  DEMO_ACCOUNTS,
  SESSION_COOKIE_NAME,
  buildClearSessionCookie,
  buildSessionCookie,
  getDemoAccountPassword,
  isTrustedCookieRequest,
  normalizeEmail,
  readSessionCookie,
  resolveAuthMode,
  shouldUseSecureCookie,
} from '../src/services/auth-session.js';
import { parseApiEnv } from '../src/env.js';
import {
  buildAdminPortalUrl,
  canAccessAdminStudio,
} from '../../user/src/lib/auth.js';

const VALID_SECRET = 'a'.repeat(32);

const VALID_PROD_INFRA = {
  NODE_ENV: 'production',
  JWT_SECRET: VALID_SECRET,
  DATABASE_URL: 'mysql://hovod:secret@db.internal:3306/hovod',
  REDIS_URL: 'redis://redis.internal:6379',
  S3_ENDPOINT: 'https://s3.internal:9000',
  S3_BUCKET: 'hovod-prod',
  S3_PUBLIC_BASE_URL: 'https://cdn.hovod.example',
  S3_ACCESS_KEY_ID: 'prod-access-key',
  S3_SECRET_ACCESS_KEY: 'prod-secret-key',
};

test('resolveAuthMode separates development/test demo mode from production mode', () => {
  assert.equal(resolveAuthMode('production'), 'production');
  assert.equal(resolveAuthMode('development'), 'demo');
  assert.equal(resolveAuthMode('test'), 'demo');
  assert.equal(resolveAuthMode(undefined), 'demo');
});

test('DEMO_ACCOUNTS exposes distinct admin and user demo roles and dev-only credentials', () => {
  const admin = DEMO_ACCOUNTS.find((a) => a.role === 'admin');
  const user = DEMO_ACCOUNTS.find((a) => a.role === 'user');
  assert.ok(admin, 'admin demo account must exist');
  assert.ok(user, 'user demo account must exist');
  assert.equal(admin.orgRole, 'owner');
  assert.equal(user.orgRole, 'member');
  assert.notEqual(admin.email, user.email);

  const devAdminPass = getDemoAccountPassword('admin', 'demo');
  const devUserPass = getDemoAccountPassword('user', 'demo');
  assert.ok(devAdminPass && devAdminPass.length >= 12);
  assert.ok(devUserPass && devUserPass.length >= 12);
  assert.notEqual(devAdminPass, devUserPass);

  assert.equal(getDemoAccountPassword('admin', 'production'), null);
  assert.equal(getDemoAccountPassword('user', 'production'), null);
});

test('normalizeEmail trims whitespace and lowercases addresses', () => {
  assert.equal(normalizeEmail('  Alex.User+Tag@Example.COM  '), 'alex.user+tag@example.com');
});

test('parseApiEnv enforces strict secret and real infrastructure in production mode', () => {
  assert.throws(
    () => parseApiEnv({ ...VALID_PROD_INFRA, JWT_SECRET: undefined }),
    /JWT_SECRET/,
  );
  assert.throws(
    () => parseApiEnv({ ...VALID_PROD_INFRA, JWT_SECRET: 'too-short' }),
    /JWT_SECRET/,
  );

  for (const requiredKey of [
    'DATABASE_URL',
    'REDIS_URL',
    'S3_ENDPOINT',
    'S3_ACCESS_KEY_ID',
    'S3_SECRET_ACCESS_KEY',
  ] as const) {
    assert.throws(
      () => parseApiEnv({ ...VALID_PROD_INFRA, [requiredKey]: '' }),
      new RegExp(requiredKey),
    );
  }

  assert.throws(
    () => parseApiEnv({ ...VALID_PROD_INFRA, S3_PUBLIC_BASE_URL: undefined }),
    /S3_PUBLIC_BASE_URL/,
  );
  assert.throws(
    () => parseApiEnv({ ...VALID_PROD_INFRA, S3_PUBLIC_BASE_URL: '/local-storage' }),
    /S3_PUBLIC_BASE_URL/,
  );

  const prodEnv = parseApiEnv(VALID_PROD_INFRA);
  assert.equal(prodEnv.NODE_ENV, 'production');
  assert.equal(prodEnv.JWT_SECRET, VALID_SECRET);
  assert.equal(prodEnv.DATABASE_URL, VALID_PROD_INFRA.DATABASE_URL);
  assert.equal(prodEnv.UPLOAD_DIR, '/data/uploads');
  assert.equal(prodEnv.S3_PUBLIC_ACL, true);
  assert.equal(parseApiEnv({ ...VALID_PROD_INFRA, S3_PUBLIC_ACL: 'false' }).S3_PUBLIC_ACL, false);
});

test('parseApiEnv generates an ephemeral secret in dev/demo mode when JWT_SECRET is omitted', () => {
  const devEnv = parseApiEnv({ NODE_ENV: 'development' });
  assert.equal(devEnv.NODE_ENV, 'development');
  assert.match(devEnv.JWT_SECRET, /^[0-9a-f]{64}$/);

  const devEnv2 = parseApiEnv({ NODE_ENV: 'development' });
  assert.notEqual(devEnv.JWT_SECRET, devEnv2.JWT_SECRET);

  assert.throws(
    () => parseApiEnv({ NODE_ENV: 'development', JWT_SECRET: 'short' }),
    /JWT_SECRET/,
  );
});

test('session cookie parsing and formatting preserve HttpOnly/SameSite attributes', () => {
  const token = 'header.payload.signature+1/2=';
  const secureCookie = buildSessionCookie(token, { secure: true, maxAgeSec: 3600 });
  assert.ok(secureCookie.includes(`${SESSION_COOKIE_NAME}=`));
  assert.ok(secureCookie.includes('Path=/v1;'));
  assert.ok(!secureCookie.includes('Path=/v1/auth'));
  assert.ok(secureCookie.includes('HttpOnly'));
  assert.ok(secureCookie.includes('Secure; SameSite=None; Partitioned'));
  assert.ok(secureCookie.includes('Max-Age=3600'));

  const insecureCookie = buildSessionCookie(token, { secure: false });
  assert.ok(insecureCookie.includes('Path=/v1;'));
  assert.ok(insecureCookie.includes('HttpOnly; SameSite=Lax'));
  assert.ok(!insecureCookie.includes('Secure'));

  const clearCookie = buildClearSessionCookie({ secure: true });
  assert.ok(clearCookie.includes(`${SESSION_COOKIE_NAME}=;`));
  assert.ok(clearCookie.includes('Path=/v1;'));
  assert.ok(clearCookie.includes('Max-Age=0'));

  const parsed = readSessionCookie(
    `other=1; ${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; theme=dark`,
  );
  assert.equal(parsed, token);
  assert.equal(readSessionCookie('other=1; theme=dark'), null);
  assert.equal(readSessionCookie(undefined), null);
});

test('shouldUseSecureCookie detects HTTPS, forwarded TLS, HTTPS Origin, and localhost', () => {
  assert.equal(shouldUseSecureCookie({}, 'https'), true);
  assert.equal(shouldUseSecureCookie({ 'x-forwarded-proto': 'https' }, 'http'), true);
  assert.equal(
    shouldUseSecureCookie(
      { 'x-forwarded-proto': 'http', origin: 'https://ais-dev-example.run.app', host: 'localhost:3000' },
      'http',
    ),
    true,
  );
  assert.equal(shouldUseSecureCookie({ host: 'localhost:3000' }, 'http'), true);
  assert.equal(shouldUseSecureCookie({ host: '127.0.0.1:3000' }, 'http'), true);
  assert.equal(shouldUseSecureCookie({ host: '192.168.1.50:3000' }, 'http'), false);
});

test('isTrustedCookieRequest enforces trusted Origin or dashboard CSRF header', () => {
  assert.equal(
    isTrustedCookieRequest({
      host: 'app.example.com',
      origin: 'https://app.example.com',
    }),
    true,
  );
  assert.equal(
    isTrustedCookieRequest(
      {
        host: 'localhost:3000',
        origin: 'https://ais-dev-example.run.app',
        [AUTH_CSRF_HEADER]: AUTH_CSRF_VALUE,
      },
      ['ais-dev-example.run.app'],
    ),
    true,
  );
  assert.equal(
    isTrustedCookieRequest({
      host: 'localhost:3000',
      'x-forwarded-host': 'localhost',
      origin: 'http://localhost:8080',
      [AUTH_CSRF_HEADER]: AUTH_CSRF_VALUE,
    }),
    true,
  );
  assert.equal(
    isTrustedCookieRequest({
      host: 'app.example.com',
      [AUTH_CSRF_HEADER]: AUTH_CSRF_VALUE,
    }),
    true,
  );
  assert.equal(
    isTrustedCookieRequest({
      host: 'app.example.com',
      origin: 'https://evil.example.com',
      [AUTH_CSRF_HEADER]: AUTH_CSRF_VALUE,
    }),
    false,
  );
  assert.equal(
    isTrustedCookieRequest({
      host: 'app.example.com',
    }),
    false,
  );
});

test('canAccessAdminStudio and buildAdminPortalUrl enforce role gating and safe ADMIN_URL resolution', () => {
  assert.equal(canAccessAdminStudio('owner'), true);
  assert.equal(canAccessAdminStudio('admin'), true);
  assert.equal(canAccessAdminStudio('OWNER'), true);
  assert.equal(canAccessAdminStudio('member'), false);
  assert.equal(canAccessAdminStudio(null), false);
  assert.equal(canAccessAdminStudio(undefined), false);

  assert.equal(buildAdminPortalUrl('/admin', '/'), '/admin/');
  assert.equal(buildAdminPortalUrl('/admin', '/login'), '/admin/login');
  assert.equal(buildAdminPortalUrl('/admin', '/videos/new'), '/admin/videos/new');
  assert.equal(buildAdminPortalUrl('https://admin.stream.test/', '/'), 'https://admin.stream.test/');
  assert.equal(buildAdminPortalUrl('https://admin.stream.test', '/login'), 'https://admin.stream.test/login');
  assert.equal(buildAdminPortalUrl('https://admin.stream.test', '/videos/new'), 'https://admin.stream.test/videos/new');

  // Blocks unsafe URI schemes cleanly
  assert.equal(buildAdminPortalUrl('javascript:alert(1)', '/'), '/admin/');
  assert.equal(buildAdminPortalUrl('data:text/html,hi', '/login'), '/admin/login');
});

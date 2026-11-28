import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Fastify from 'fastify';
import { parseApiEnv } from '../src/env.js';
import {
  extractRequestHost,
  injectDashboardMeta,
  matchesHostUrl,
  parseAdminUrlConfig,
  registerPortalStatic,
  rewriteEmbedAssetsForMainHost,
} from '../src/services/portal-routing.js';

function createFixtureDirs() {
  const root = mkdtempSync(path.join(os.tmpdir(), 'streamdock-portal-test-'));
  const dashboardDir = path.join(root, 'dashboard-dist');
  const dashboardAssets = path.join(dashboardDir, 'assets');
  const userDir = path.join(root, 'user-dist');
  const userAssets = path.join(userDir, 'assets');

  mkdirSync(dashboardAssets, { recursive: true });
  mkdirSync(userAssets, { recursive: true });

  writeFileSync(
    path.join(dashboardDir, 'index.html'),
    '<!doctype html><html><head><title>Admin</title></head><body><script src="/_admin/assets/main.js"></script></body></html>',
  );
  writeFileSync(
    path.join(dashboardDir, 'embed.html'),
    '<!doctype html><html><head><title>Embed</title></head><body><script src="/_admin/assets/embed.js"></script></body></html>',
  );
  writeFileSync(path.join(dashboardAssets, 'main.js'), 'console.log("admin");');
  writeFileSync(path.join(dashboardAssets, 'embed.js'), 'console.log("embed");');

  writeFileSync(
    path.join(userDir, 'index.html'),
    '<!doctype html><html><head><title>UserPortal</title></head><body><script src="/assets/user.js"></script></body></html>',
  );
  writeFileSync(path.join(userAssets, 'user.js'), 'console.log("user");');

  return { root, dashboardDir, userDir };
}

test('portal-routing helpers parse single-domain and dedicated ADMIN_URL configs accurately', () => {
  const single = parseAdminUrlConfig('https://stream.example.com/', undefined);
  assert.equal(single.isDedicatedAdminDomain, false);
  assert.equal(single.adminUrl, 'https://stream.example.com/admin');
  assert.equal(single.adminBasePath, '/admin');

  const split = parseAdminUrlConfig('https://stream.example.com', 'https://admin.example.com/');
  assert.equal(split.isDedicatedAdminDomain, true);
  assert.equal(split.adminUrl, 'https://admin.example.com');
  assert.equal(split.adminBasePath, '/');

  assert.equal(extractRequestHost({ 'x-forwarded-host': 'Admin.Example.com, proxy.local', host: '127.0.0.1:3000' }), 'admin.example.com');
  assert.equal(matchesHostUrl('admin.example.com', 'https://admin.example.com'), true);
  assert.equal(matchesHostUrl('admin.example.com:443', 'https://admin.example.com'), true);
  assert.equal(matchesHostUrl('stream.example.com', 'https://admin.example.com'), false);
  assert.equal(matchesHostUrl('localhost:3001', 'http://localhost:3001'), true);
  assert.equal(matchesHostUrl('localhost:3000', 'http://localhost:3001'), false);

  const injected = injectDashboardMeta('<head><title>X</title></head>', {
    basename: '/admin',
    publicOrigin: 'https://stream.example.com',
  });
  assert.ok(injected.includes('<meta name="streamdock-admin-base" content="/admin" />'));
  assert.ok(injected.includes('<meta name="streamdock-public-url" content="https://stream.example.com" />'));

  assert.ok(
    rewriteEmbedAssetsForMainHost('<script src="/_admin/assets/embed.js"></script>').includes('/_embed/assets/embed.js'),
  );

  const parsedEnv = parseApiEnv({
    NODE_ENV: 'development',
    APP_URL: 'https://stream.example.com',
    ADMIN_URL: 'https://admin.example.com',
  });
  assert.equal(parsedEnv.ADMIN_URL, 'https://admin.example.com');
});

test('single-domain mode serves User Portal at / and Admin Dashboard at /admin/*', async () => {
  const fx = createFixtureDirs();
  const app = Fastify();
  await registerPortalStatic(app, {
    dashboardDir: fx.dashboardDir,
    userDir: fx.userDir,
    isDedicatedAdminDomain: false,
    adminUrl: 'http://localhost:3000/admin',
    explicitPublicAppUrl: null,
    isProduction: false,
  });

  try {
    const home = await app.inject({ method: 'GET', url: '/' });
    assert.equal(home.statusCode, 200);
    assert.ok(home.body.includes('UserPortal'));

    const userAsset = await app.inject({ method: 'GET', url: '/assets/user.js' });
    assert.equal(userAsset.statusCode, 200);
    assert.ok(userAsset.body.includes('console.log("user")'));

    const adminRoot = await app.inject({ method: 'GET', url: '/admin' });
    assert.equal(adminRoot.statusCode, 200);
    assert.ok(adminRoot.body.includes('Admin'));
    assert.ok(adminRoot.body.includes('<meta name="streamdock-admin-base" content="/admin" />'));

    const adminDeep = await app.inject({ method: 'GET', url: '/admin/videos/abc123' });
    assert.equal(adminDeep.statusCode, 200);
    assert.ok(adminDeep.body.includes('<meta name="streamdock-admin-base" content="/admin" />'));

    const adminAsset = await app.inject({ method: 'GET', url: '/_admin/assets/main.js' });
    assert.equal(adminAsset.statusCode, 200);
    assert.ok(adminAsset.body.includes('console.log("admin")'));

    const embed = await app.inject({ method: 'GET', url: '/embed/pb-1' });
    assert.equal(embed.statusCode, 200);
    assert.ok(embed.body.includes('Embed'));

    const apiMissing = await app.inject({ method: 'GET', url: '/v1/missing-route' });
    assert.equal(apiMissing.statusCode, 404);
  } finally {
    await app.close();
    rmSync(fx.root, { recursive: true, force: true });
  }
});

test('dedicated ADMIN_URL blocks {MainURL}/admin/* and /_admin/* with 404 while serving Admin at ADMIN_URL root', async () => {
  const fx = createFixtureDirs();
  const app = Fastify();
  await registerPortalStatic(app, {
    dashboardDir: fx.dashboardDir,
    userDir: fx.userDir,
    isDedicatedAdminDomain: true,
    adminUrl: 'https://admin.stream.test',
    explicitPublicAppUrl: 'https://stream.test',
    isProduction: true,
  });

  try {
    // Public domain serves User Portal at / and /watch/...
    const pubHome = await app.inject({
      method: 'GET',
      url: '/',
      headers: { host: 'stream.test' },
    });
    assert.equal(pubHome.statusCode, 200);
    assert.ok(pubHome.body.includes('UserPortal'));

    // Public domain strictly blocks /admin, /admin/*, /_admin, /_admin/* with 404
    for (const blockedPath of ['/admin', '/admin/', '/admin/videos', '/admin/login', '/_admin', '/_admin/assets/main.js']) {
      const res = await app.inject({
        method: 'GET',
        url: blockedPath,
        headers: { 'x-forwarded-host': 'stream.test' },
      });
      assert.equal(res.statusCode, 404, `expected 404 for ${blockedPath} on public host`);
    }

    // Public domain /embed/* still works cleanly via /_embed/assets/*
    const pubEmbed = await app.inject({
      method: 'GET',
      url: '/embed/pb-1',
      headers: { host: 'stream.test' },
    });
    assert.equal(pubEmbed.statusCode, 200);
    assert.ok(pubEmbed.body.includes('/_embed/assets/embed.js'));

    const embedAsset = await app.inject({
      method: 'GET',
      url: '/_embed/assets/embed.js',
      headers: { host: 'stream.test' },
    });
    assert.equal(embedAsset.statusCode, 200);

    // Dedicated admin domain serves Admin Dashboard at / with basename="/" and publicOrigin meta
    const admHome = await app.inject({
      method: 'GET',
      url: '/',
      headers: { 'x-forwarded-host': 'admin.stream.test' },
    });
    assert.equal(admHome.statusCode, 200);
    assert.ok(admHome.body.includes('Admin'));
    assert.ok(admHome.body.includes('<meta name="streamdock-admin-base" content="/" />'));
    assert.ok(admHome.body.includes('<meta name="streamdock-public-url" content="https://stream.test" />'));

    const admVideos = await app.inject({
      method: 'GET',
      url: '/videos',
      headers: { host: 'admin.stream.test' },
    });
    assert.equal(admVideos.statusCode, 200);
    assert.ok(admVideos.body.includes('<meta name="streamdock-admin-base" content="/" />'));

    const admAsset = await app.inject({
      method: 'GET',
      url: '/_admin/assets/main.js',
      headers: { host: 'admin.stream.test' },
    });
    assert.equal(admAsset.statusCode, 200);
    assert.ok(admAsset.body.includes('console.log("admin")'));
  } finally {
    await app.close();
    rmSync(fx.root, { recursive: true, force: true });
  }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import { eq } from 'drizzle-orm';
import {
  assets,
  organizations,
  users,
  ASSET_STATUS,
  ASSET_VISIBILITY,
} from '@hovod/db';
import { db, initDb } from '../src/db.js';
import { env } from '../src/env.js';
import { signJwt } from '../src/services/cloud.js';
import { buildSessionCookie } from '../src/services/auth-session.js';
import { registerErrorHandler } from '../src/middleware/error-handler.js';
import { healthRoutes } from '../src/routes/health.js';
import { playbackRoutes } from '../src/routes/playback.js';
import { commentRoutes } from '../src/routes/comments.js';
import { aiRoutes } from '../src/routes/ai.js';

test('Phase 02: /v1/config admin routing metadata & tokenVersion validation on private playback', async () => {
  await initDb({ info() {}, warn() {}, error() {} } as never);

  const orgOwner = 'org-p2-owner';
  const orgOther = 'org-p2-other';
  const userOwner = 'usr-p2-owner';
  const userOther = 'usr-p2-other';

  await db.insert(users).values([
    { id: userOwner, email: 'p2-owner@streamdock.local', passwordHash: 'h', tokenVersion: 0, name: 'P2 Owner' },
    { id: userOther, email: 'p2-other@streamdock.local', passwordHash: 'h', tokenVersion: 0, name: 'P2 Other' },
  ]);
  await db.insert(organizations).values([
    { id: orgOwner, name: 'Owner Org', slug: 'p2-owner-org', ownerId: userOwner },
    { id: orgOther, name: 'Other Org', slug: 'p2-other-org', ownerId: userOther },
  ]);
  await db.insert(assets).values([
    {
      id: 'asset-p2-priv',
      orgId: orgOwner,
      playbackId: 'pb-p2-priv',
      title: 'Private Studio Cut',
      status: ASSET_STATUS.READY,
      visibility: ASSET_VISIBILITY.PRIVATE,
    },
    {
      id: 'asset-p2-pub',
      orgId: orgOwner,
      playbackId: 'pb-p2-pub',
      title: 'Public Release Cut',
      status: ASSET_STATUS.READY,
      visibility: ASSET_VISIBILITY.PUBLIC,
    },
  ]);

  const app = Fastify();
  registerErrorHandler(app);
  await app.register(healthRoutes);
  await app.register(playbackRoutes);
  await app.register(commentRoutes);
  await app.register(aiRoutes);

  try {
    // 1. /v1/config includes adminUrl & isDedicatedAdminDomain
    const cfgRes = await app.inject({ method: 'GET', url: '/v1/config' });
    assert.equal(cfgRes.statusCode, 200);
    const cfgData = cfgRes.json().data;
    assert.equal(typeof cfgData.adminUrl, 'string');
    assert.equal(typeof cfgData.isDedicatedAdminDomain, 'boolean');

    // 2. Owner Bearer token accesses private asset and gets canEdit=true
    const ownerTokenV0 = signJwt({ sub: userOwner, org: orgOwner, tv: 0 }, env.JWT_SECRET);
    const ownerPriv = await app.inject({
      method: 'GET',
      url: '/v1/playback/pb-p2-priv',
      headers: { authorization: `Bearer ${ownerTokenV0}` },
    });
    assert.equal(ownerPriv.statusCode, 200);
    assert.equal(ownerPriv.json().data.canEdit, true);

    // 3. Owner Path=/v1 cookie accesses private asset and AI/comments endpoints
    const ownerCookie = buildSessionCookie(ownerTokenV0, { secure: false }).split(';')[0]!;
    for (const url of [
      '/v1/playback/pb-p2-priv',
      '/v1/playback/pb-p2-priv/ai',
      '/v1/playback/pb-p2-priv/comments',
      '/v1/playback/pb-p2-priv/reactions',
    ]) {
      const res = await app.inject({ method: 'GET', url, headers: { cookie: ownerCookie } });
      assert.equal(res.statusCode, 200, `expected 200 for owner cookie on ${url}`);
    }

    // 4. Other org gets 404 on private asset and canEdit=false on public asset
    const otherToken = signJwt({ sub: userOther, org: orgOther, tv: 0 }, env.JWT_SECRET);
    const otherPriv = await app.inject({
      method: 'GET',
      url: '/v1/playback/pb-p2-priv',
      headers: { authorization: `Bearer ${otherToken}` },
    });
    assert.equal(otherPriv.statusCode, 404);

    const otherPub = await app.inject({
      method: 'GET',
      url: '/v1/playback/pb-p2-pub',
      headers: { authorization: `Bearer ${otherToken}` },
    });
    assert.equal(otherPub.statusCode, 200);
    assert.equal(otherPub.json().data.canEdit, false);

    // 5. Bumping tokenVersion immediately revokes ownerTokenV0 across Bearer & Cookie
    await db.update(users).set({ tokenVersion: 1 }).where(eq(users.id, userOwner));

    const revokedBearer = await app.inject({
      method: 'GET',
      url: '/v1/playback/pb-p2-priv',
      headers: { authorization: `Bearer ${ownerTokenV0}` },
    });
    assert.equal(revokedBearer.statusCode, 404);

    const revokedCookie = await app.inject({
      method: 'GET',
      url: '/v1/playback/pb-p2-priv',
      headers: { cookie: ownerCookie },
    });
    assert.equal(revokedCookie.statusCode, 404);

    const revokedPublic = await app.inject({
      method: 'GET',
      url: '/v1/playback/pb-p2-pub',
      headers: { authorization: `Bearer ${ownerTokenV0}` },
    });
    assert.equal(revokedPublic.statusCode, 200);
    assert.equal(revokedPublic.json().data.canEdit, false);

    // 6. Fresh token with tv=1 succeeds
    const ownerTokenV1 = signJwt({ sub: userOwner, org: orgOwner, tv: 1 }, env.JWT_SECRET);
    const freshRes = await app.inject({
      method: 'GET',
      url: '/v1/playback/pb-p2-priv',
      headers: { authorization: `Bearer ${ownerTokenV1}` },
    });
    assert.equal(freshRes.statusCode, 200);
    assert.equal(freshRes.json().data.canEdit, true);
  } finally {
    await app.close();
  }
});

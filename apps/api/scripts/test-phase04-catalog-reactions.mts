import test from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import {
  assets,
  organizations,
  users,
  ASSET_STATUS,
  ASSET_VISIBILITY,
  REACTION_META,
  SUGGESTED_VIDEO_CATEGORIES,
  canonicalCategoryLabel,
  normalizeCategorySlug,
} from '@hovod/db';
import { db, initDb } from '../src/db.js';
import { registerErrorHandler } from '../src/middleware/error-handler.js';
import { registerAuth } from '../src/middleware/auth.js';
import { publicRoutes } from '../src/routes/public.js';
import { commentRoutes } from '../src/routes/comments.js';
import { encodeOffsetCursor, parseKeysetCursor } from '../src/services/public-catalog.js';

test('Phase 04 pure taxonomy: category aliases and shared reaction keys normalize cleanly', () => {
  assert.equal(normalizeCategorySlug('Tech'), 'technology');
  assert.equal(normalizeCategorySlug('Technology'), 'technology');
  assert.equal(canonicalCategoryLabel('Tech'), 'Technology');
  assert.equal(normalizeCategorySlug('Tutorials'), 'tutorials');
  assert.ok(SUGGESTED_VIDEO_CATEGORIES.includes('Technology'));
  assert.equal(REACTION_META.length, 6);
});

test('Phase 04 API: page-1 keyset pagination, >500 video scaling, category aliases, and non-comment reactions', async () => {
  await initDb({ info() {}, warn() {}, error() {} } as never);

  const orgId = 'org-phase04';
  const userId = 'usr-phase04';

  await db.insert(users).values({
    id: userId,
    email: 'phase04@streamdock.local',
    passwordHash: 'h',
    tokenVersion: 0,
    name: 'Phase 04 Owner',
  });
  await db.insert(organizations).values({
    id: orgId,
    name: 'Phase 04 Studio',
    slug: 'phase04',
    ownerId: userId,
  });

  // Insert 540 public ready assets to prove >500 items paginate cleanly without truncation
  const baseMs = Date.UTC(2026, 0, 1, 0, 0, 0);
  const rowsToInsert = [];
  for (let i = 0; i < 540; i += 1) {
    const isOldestTarget = i === 539;
    const isTechAlias = i === 0;
    const isTechCanonical = i === 1;
    rowsToInsert.push({
      id: `asset-p4-${String(i).padStart(4, '0')}`,
      orgId,
      status: ASSET_STATUS.READY,
      visibility: ASSET_VISIBILITY.PUBLIC,
      category: isTechAlias ? 'Tech' : isTechCanonical ? 'Technology' : isOldestTarget ? 'Documentary' : 'Education',
      title: isOldestTarget ? 'Deep Archive Nebula Signal 540' : `Catalog Entry ${i}`,
      playbackId: `pb-p4-${String(i).padStart(4, '0')}`,
      durationSec: 240,
      createdAt: new Date(baseMs + (540 - i) * 1000),
      updatedAt: new Date(baseMs + (540 - i) * 1000),
    });
  }
  await db.insert(assets).values(rowsToInsert);

  const app = Fastify();
  registerErrorHandler(app);
  registerAuth(app);
  await app.register(publicRoutes);
  await app.register(commentRoutes);

  try {
    // 1. Page 1 emits a true keyset cursor AND true SQL COUNT(*) total = 540
    const page1 = await app.inject({ method: 'GET', url: '/v1/public/videos?limit=12' });
    assert.equal(page1.statusCode, 200);
    const body1 = page1.json();
    assert.equal(body1.data.length, 12);
    assert.equal(body1.pagination.total, 540);
    assert.equal(body1.pagination.hasMore, true);
    assert.ok(body1.pagination.nextCursor);
    const parsedKeyset = parseKeysetCursor(body1.pagination.nextCursor);
    assert.ok(parsedKeyset, 'Page 1 default newest query must emit keyset cursor');
    assert.equal(parsedKeyset?.id, 'asset-p4-0011');

    // 2. Following keyset cursor advances cleanly without overlap
    const page2 = await app.inject({
      method: 'GET',
      url: `/v1/public/videos?limit=12&cursor=${encodeURIComponent(body1.pagination.nextCursor)}`,
    });
    assert.equal(page2.statusCode, 200);
    const body2 = page2.json();
    assert.equal(body2.data.length, 12);
    assert.equal(body2.pagination.total, 540);
    assert.equal(body2.data[0].playbackId, 'pb-p4-0012');

    // 3. Random-access offset jump > 500 reaches oldest asset #540 cleanly
    const deepCursor = encodeOffsetCursor(528);
    const deepPage = await app.inject({
      method: 'GET',
      url: `/v1/public/videos?limit=12&cursor=${encodeURIComponent(deepCursor)}`,
    });
    assert.equal(deepPage.statusCode, 200);
    const deepBody = deepPage.json();
    assert.equal(deepBody.data.length, 12);
    assert.equal(deepBody.pagination.hasMore, false);
    assert.equal(deepBody.data[11].playbackId, 'pb-p4-0539');

    // 4. Filtered/search path is NOT capped at 500 rows (finds item #540)
    const searchOldest = await app.inject({
      method: 'GET',
      url: '/v1/public/videos?q=Nebula%20Signal%20540',
    });
    assert.equal(searchOldest.statusCode, 200);
    assert.deepEqual(
      searchOldest.json().data.map((v: { playbackId: string }) => v.playbackId),
      ['pb-p4-0539'],
    );

    // 5. Category alias unification: Tech and Technology resolve together cleanly
    const techFilter = await app.inject({ method: 'GET', url: '/v1/public/videos?category=Tech' });
    assert.equal(techFilter.statusCode, 200);
    assert.deepEqual(
      techFilter.json().data.map((v: { playbackId: string }) => v.playbackId),
      ['pb-p4-0000', 'pb-p4-0001'],
    );

    const technologyFilter = await app.inject({ method: 'GET', url: '/v1/public/videos?category=Technology' });
    assert.equal(technologyFilter.statusCode, 200);
    assert.deepEqual(
      technologyFilter.json().data.map((v: { playbackId: string }) => v.playbackId),
      ['pb-p4-0000', 'pb-p4-0001'],
    );

    const cats = await app.inject({ method: 'GET', url: '/v1/public/categories' });
    assert.equal(cats.statusCode, 200);
    const techEntry = cats.json().data.find((c: { slug: string }) => c.slug === 'technology');
    assert.deepEqual(techEntry, { slug: 'technology', name: 'Technology', count: 2 });

    // 6. Featured category gracefully falls back to active videos when no explicit Featured tag exists
    const featuredRes = await app.inject({ method: 'GET', url: '/v1/public/videos?category=Featured&limit=12' });
    assert.equal(featuredRes.statusCode, 200);
    assert.equal(featuredRes.json().data.length, 12);
    assert.equal(featuredRes.json().pagination.total, 540);

    // 7. Reactions toggle adds & removes counts without writing emoji spam to comments
    const reactOn = await app.inject({
      method: 'POST',
      url: '/v1/playback/pb-p4-0000/reactions',
      payload: { emoji: 'fire', sessionId: 'dash_session_01' },
    });
    assert.equal(reactOn.statusCode, 200);
    assert.deepEqual(reactOn.json().data, { counts: { fire: 1 }, userReactions: ['fire'] });

    const commentsCheck = await app.inject({ method: 'GET', url: '/v1/playback/pb-p4-0000/comments' });
    assert.equal(commentsCheck.statusCode, 200);
    assert.equal(commentsCheck.json().data.total, 0);

    const reactOff = await app.inject({
      method: 'POST',
      url: '/v1/playback/pb-p4-0000/reactions',
      payload: { emoji: 'fire', sessionId: 'dash_session_01' },
    });
    assert.equal(reactOff.statusCode, 200);
    assert.deepEqual(reactOff.json().data, { counts: {}, userReactions: [] });
  } finally {
    await app.close();
  }
});

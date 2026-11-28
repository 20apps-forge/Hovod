import test from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import {
  assets,
  organizations,
  playbackSessions,
  reactions,
  renditions,
  users,
  ASSET_STATUS,
  ASSET_VISIBILITY,
} from '@hovod/db';
import { db, initDb } from '../src/db.js';
import { env } from '../src/env.js';
import { signJwt } from '../src/services/cloud.js';
import { buildSessionCookie } from '../src/services/auth-session.js';
import { registerErrorHandler } from '../src/middleware/error-handler.js';
import { registerAuth } from '../src/middleware/auth.js';
import { publicRoutes } from '../src/routes/public.js';
import { playbackRoutes } from '../src/routes/playback.js';
import { commentRoutes } from '../src/routes/comments.js';
import { aiRoutes } from '../src/routes/ai.js';
import { assetRoutes } from '../src/routes/assets.js';
import {
  decodeOffsetCursor,
  encodeOffsetCursor,
  formatMaxQualityLabel,
  matchesDurationBucket,
  parsePublicVideosQuery,
  qualityToMinHeight,
  scoreRelatedCandidate,
  slugifyCategory,
} from '../src/services/public-catalog.js';

test('public-catalog pure helpers validate filters and compute slugs/scores', () => {
  const q = parsePublicVideosQuery({
    q: '  hls stream  ',
    category: 'Web Dev',
    quality: '1080p',
    duration: 'short',
    sort: 'popular',
    limit: '12',
  });
  assert.equal(q.q, 'hls stream');
  assert.equal(q.category, 'Web Dev');
  assert.equal(q.quality, '1080p');
  assert.equal(q.duration, 'short');
  assert.equal(q.sort, 'popular');
  assert.equal(q.limit, 12);

  for (const bad of [{ limit: '0' }, { limit: '61' }, { quality: '8k' }, { duration: 'tiny' }, { sort: 'random' }]) {
    assert.throws(() => parsePublicVideosQuery(bad), { name: 'ZodError' });
  }

  assert.equal(slugifyCategory('  Web & Cloud Dev  '), 'web-cloud-dev');
  assert.equal(qualityToMinHeight('4k'), 2160);
  assert.equal(qualityToMinHeight('1080p'), 1080);
  assert.equal(qualityToMinHeight('all'), null);
  assert.equal(formatMaxQualityLabel(2160), '4K');
  assert.equal(formatMaxQualityLabel(1080), '1080p');
  assert.equal(matchesDurationBucket(120, 'short'), true);
  assert.equal(matchesDurationBucket(400, 'short'), false);
  assert.equal(matchesDurationBucket(600, 'medium'), true);
  assert.equal(matchesDurationBucket(1500, 'long'), true);
  assert.equal(matchesDurationBucket(null, 'short'), false);

  const cursor = encodeOffsetCursor(24);
  assert.equal(decodeOffsetCursor(cursor), 24);
  assert.equal(decodeOffsetCursor('not-valid-base64'), null);

  const sSameCat = scoreRelatedCandidate(
    { title: 'Intro to StreamDock', category: 'Tutorials' },
    { id: '2', title: 'Cooking', category: 'Tutorials', views: 5, createdAt: new Date() },
  );
  const sSameWord = scoreRelatedCandidate(
    { title: 'Intro to StreamDock', category: 'Tutorials' },
    { id: '3', title: 'StreamDock Deep Dive', category: 'Design', views: 50, createdAt: new Date() },
  );
  assert.ok(sSameCat > sSameWord);
});

test('public catalog, visibility privacy guards, and server-side showComments enforcement', async () => {
  await initDb({ info() {}, warn() {}, error() {} } as never);

  const orgA = 'org-pub-a';
  const orgB = 'org-pub-b';
  const userA = 'usr-pub-a';
  const userB = 'usr-pub-b';

  await db.insert(users).values([
    { id: userA, email: 'a@streamdock.local', passwordHash: 'h', tokenVersion: 0, name: 'Creator A' },
    { id: userB, email: 'b@streamdock.local', passwordHash: 'h', tokenVersion: 0, name: 'Creator B' },
  ]);
  await db.insert(organizations).values([
    { id: orgA, name: 'StreamDock Studio', slug: 'studio', ownerId: userA },
    { id: orgB, name: 'Other Org', slug: 'other', ownerId: userB },
  ]);

  const now = Date.now();
  await db.insert(assets).values([
    {
      id: 'asset-pub-1',
      orgId: orgA,
      status: ASSET_STATUS.READY,
      visibility: ASSET_VISIBILITY.PUBLIC,
      category: 'Web Dev',
      title: 'Building Fast Video Portals',
      description: 'HLS adaptive streaming walkthrough',
      playbackId: 'pb-pub-1',
      durationSec: 180,
      publicSettings: { allowDownload: true, showTranscript: true, showChapters: true, showComments: true },
      createdAt: new Date(now - 3000),
      updatedAt: new Date(now - 3000),
    },
    {
      id: 'asset-pub-2',
      orgId: orgA,
      status: ASSET_STATUS.READY,
      visibility: ASSET_VISIBILITY.PUBLIC,
      category: 'Design',
      title: 'Minimal Dark UI Architecture',
      description: 'Clean interface patterns',
      playbackId: 'pb-pub-2',
      durationSec: 900,
      publicSettings: { allowDownload: false, showTranscript: true, showChapters: true, showComments: false },
      createdAt: new Date(now - 2000),
      updatedAt: new Date(now - 2000),
    },
    {
      id: 'asset-pub-3',
      orgId: orgA,
      status: ASSET_STATUS.READY,
      visibility: ASSET_VISIBILITY.PUBLIC,
      category: 'Web Dev',
      title: 'Zero Downtime Video Pipeline',
      description: 'Transcoding guide',
      playbackId: 'pb-pub-3',
      durationSec: 1500,
      publicSettings: { allowDownload: false, showTranscript: true, showChapters: true, showComments: true },
      createdAt: new Date(now - 1000),
      updatedAt: new Date(now - 1000),
    },
    {
      id: 'asset-unlisted',
      orgId: orgA,
      status: ASSET_STATUS.READY,
      visibility: ASSET_VISIBILITY.UNLISTED,
      category: 'Web Dev',
      title: 'Unlisted Share Video',
      playbackId: 'pb-unlisted',
      durationSec: 120,
      createdAt: new Date(now - 500),
      updatedAt: new Date(now - 500),
    },
    {
      id: 'asset-private',
      orgId: orgA,
      status: ASSET_STATUS.READY,
      visibility: ASSET_VISIBILITY.PRIVATE,
      category: 'Internal',
      title: 'Private Internal Brief',
      playbackId: 'pb-private',
      durationSec: 90,
      sourceKey: 'sources/asset-private/input.mp4',
      publicSettings: { allowDownload: true, showTranscript: true, showChapters: true, showComments: true },
      createdAt: new Date(now - 400),
      updatedAt: new Date(now - 400),
    },
    {
      id: 'asset-processing',
      orgId: orgA,
      status: ASSET_STATUS.PROCESSING,
      visibility: ASSET_VISIBILITY.PUBLIC,
      category: 'Web Dev',
      title: 'Not Ready Yet',
      playbackId: 'pb-processing',
      createdAt: new Date(now - 300),
      updatedAt: new Date(now - 300),
    },
  ]);

  await db.insert(renditions).values([
    { id: 'r1', assetId: 'asset-pub-1', quality: '2160p', width: 3840, height: 2160, bitrateKbps: 12000, playlistPath: 'p/1/2160p.m3u8' },
    { id: 'r2', assetId: 'asset-pub-2', quality: '720p', width: 1280, height: 720, bitrateKbps: 3000, playlistPath: 'p/2/720p.m3u8' },
    { id: 'r3', assetId: 'asset-pub-3', quality: '1080p', width: 1920, height: 1080, bitrateKbps: 5000, playlistPath: 'p/3/1080p.m3u8' },
  ]);

  await db.insert(playbackSessions).values([
    { id: 's1', assetId: 'asset-pub-2', orgId: orgA, playbackId: 'pb-pub-2', watchedSec: 30, maxPositionSec: 30 },
    { id: 's2', assetId: 'asset-pub-2', orgId: orgA, playbackId: 'pb-pub-2', watchedSec: 20, maxPositionSec: 20 },
    { id: 's3', assetId: 'asset-pub-1', orgId: orgA, playbackId: 'pb-pub-1', watchedSec: 10, maxPositionSec: 10 },
  ]);

  await db.insert(reactions).values([
    { id: 'rx1', assetId: 'asset-pub-1', playbackId: 'pb-pub-1', emoji: 'fire', sessionId: 'v1' },
    { id: 'rx2', assetId: 'asset-pub-1', playbackId: 'pb-pub-1', emoji: 'heart', sessionId: 'v2' },
  ]);

  const app = Fastify();
  registerErrorHandler(app);
  registerAuth(app);
  await app.register(publicRoutes);
  await app.register(playbackRoutes);
  await app.register(commentRoutes);
  await app.register(aiRoutes);
  await app.register(assetRoutes);

  try {
    // 1. Default catalog lists ONLY public+ready videos newest-first
    const listRes = await app.inject({ method: 'GET', url: '/v1/public/videos' });
    assert.equal(listRes.statusCode, 200);
    const listBody = listRes.json();
    assert.deepEqual(listBody.data.map((v: { playbackId: string }) => v.playbackId), ['pb-pub-3', 'pb-pub-2', 'pb-pub-1']);
    assert.equal(listBody.data[2].maxQuality, '4K');
    assert.equal(listBody.data[2].channelName, 'StreamDock Studio');

    // 2. Keyset pagination limit=2 then cursor returns exact remainder
    const p1 = await app.inject({ method: 'GET', url: '/v1/public/videos?limit=2' });
    assert.equal(p1.statusCode, 200);
    const b1 = p1.json();
    assert.equal(b1.data.length, 2);
    assert.equal(b1.pagination.hasMore, true);
    const p2 = await app.inject({ method: 'GET', url: `/v1/public/videos?limit=2&cursor=${encodeURIComponent(b1.pagination.nextCursor)}` });
    assert.equal(p2.statusCode, 200);
    const b2 = p2.json();
    assert.deepEqual(b2.data.map((v: { playbackId: string }) => v.playbackId), ['pb-pub-1']);
    assert.equal(b2.pagination.hasMore, false);

    // 3. Invalid cursor -> 400
    const badCursor = await app.inject({ method: 'GET', url: '/v1/public/videos?cursor=bad_cursor_val' });
    assert.equal(badCursor.statusCode, 400);

    // 4. Category slug filter, quality filter, duration filter, search, popular sort
    const catRes = await app.inject({ method: 'GET', url: '/v1/public/videos?category=web-dev' });
    assert.deepEqual(catRes.json().data.map((v: { playbackId: string }) => v.playbackId), ['pb-pub-3', 'pb-pub-1']);

    const qualRes = await app.inject({ method: 'GET', url: '/v1/public/videos?quality=1080p' });
    assert.deepEqual(qualRes.json().data.map((v: { playbackId: string }) => v.playbackId), ['pb-pub-3', 'pb-pub-1']);

    const shortRes = await app.inject({ method: 'GET', url: '/v1/public/videos?duration=short' });
    assert.deepEqual(shortRes.json().data.map((v: { playbackId: string }) => v.playbackId), ['pb-pub-1']);

    const searchRes = await app.inject({ method: 'GET', url: '/v1/public/videos?q=adaptive' });
    assert.deepEqual(searchRes.json().data.map((v: { playbackId: string }) => v.playbackId), ['pb-pub-1']);

    const popRes = await app.inject({ method: 'GET', url: '/v1/public/videos?sort=popular' });
    assert.deepEqual(popRes.json().data.map((v: { playbackId: string }) => v.playbackId), ['pb-pub-2', 'pb-pub-1', 'pb-pub-3']);

    const topRes = await app.inject({ method: 'GET', url: '/v1/public/videos?sort=top' });
    assert.deepEqual(topRes.json().data.map((v: { playbackId: string }) => v.playbackId), ['pb-pub-1', 'pb-pub-2', 'pb-pub-3']);

    // 5. Categories aggregation excludes unlisted/private/processing
    const catsRes = await app.inject({ method: 'GET', url: '/v1/public/categories' });
    assert.equal(catsRes.statusCode, 200);
    assert.deepEqual(catsRes.json().data, [
      { slug: 'web-dev', name: 'Web Dev', count: 2 },
      { slug: 'design', name: 'Design', count: 1 },
    ]);

    // 6. Related videos rank same-category first, exclude self/unlisted/private, block private target
    const relRes = await app.inject({ method: 'GET', url: '/v1/public/videos/pb-pub-1/related' });
    assert.equal(relRes.statusCode, 200);
    assert.deepEqual(relRes.json().data.map((v: { playbackId: string }) => v.playbackId), ['pb-pub-3', 'pb-pub-2']);

    const privRel = await app.inject({ method: 'GET', url: '/v1/public/videos/pb-private/related' });
    assert.equal(privRel.statusCode, 404);

    // 7. Playback privacy: unlisted works publicly; private hidden unless owning org JWT/cookie
    const unlistedPlay = await app.inject({ method: 'GET', url: '/v1/playback/pb-unlisted' });
    assert.equal(unlistedPlay.statusCode, 200);

    for (const privUrl of [
      '/v1/playback/pb-private',
      '/v1/playback/pb-private/download',
      '/v1/playback/pb-private/ai',
      '/v1/playback/pb-private/comments',
      '/v1/playback/pb-private/reactions',
    ]) {
      const anonPriv = await app.inject({ method: 'GET', url: privUrl });
      assert.equal(anonPriv.statusCode, 404, `anon must get 404 for ${privUrl}`);
    }

    const otherOrgToken = signJwt({ sub: userB, org: orgB, tv: 0 }, env.JWT_SECRET);
    const otherPriv = await app.inject({
      method: 'GET',
      url: '/v1/playback/pb-private',
      headers: { authorization: `Bearer ${otherOrgToken}` },
    });
    assert.equal(otherPriv.statusCode, 404);

    const ownerToken = signJwt({ sub: userA, org: orgA, tv: 0 }, env.JWT_SECRET);
    const ownerPriv = await app.inject({
      method: 'GET',
      url: '/v1/playback/pb-private',
      headers: { authorization: `Bearer ${ownerToken}` },
    });
    assert.equal(ownerPriv.statusCode, 200);
    assert.equal(ownerPriv.json().data.canEdit, true);
    assert.equal(ownerPriv.json().data.visibility, 'private');

    const ownerCookiePriv = await app.inject({
      method: 'GET',
      url: '/v1/playback/pb-private',
      headers: { cookie: buildSessionCookie(ownerToken, { secure: false }).split(';')[0] },
    });
    assert.equal(ownerCookiePriv.statusCode, 200);

    // 8. showComments=false server-side 403 enforcement
    const disabledComment = await app.inject({
      method: 'POST',
      url: '/v1/playback/pb-pub-2/comments',
      payload: { authorName: 'Viewer', authorEmail: 'v@example.com', body: 'Hello!' },
    });
    assert.equal(disabledComment.statusCode, 403);

    const enabledComment = await app.inject({
      method: 'POST',
      url: '/v1/playback/pb-pub-1/comments',
      payload: { authorName: 'Viewer', authorEmail: 'v@example.com', body: 'Nice tutorial!' },
    });
    assert.equal(enabledComment.statusCode, 201);

    // 9. Admin PATCH /v1/assets/:id updates visibility & category cleanly
    const patchRes = await app.inject({
      method: 'PATCH',
      url: '/v1/assets/asset-pub-2',
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: { visibility: 'unlisted', category: 'Tutorials' },
    });
    assert.equal(patchRes.statusCode, 200);
    assert.equal(patchRes.json().data.visibility, 'unlisted');
    assert.equal(patchRes.json().data.category, 'Tutorials');

    // Now asset-pub-2 disappears from public catalog!
    const afterPatchList = await app.inject({ method: 'GET', url: '/v1/public/videos' });
    assert.deepEqual(afterPatchList.json().data.map((v: { playbackId: string }) => v.playbackId), ['pb-pub-3', 'pb-pub-1']);
  } finally {
    await app.close();
  }
});

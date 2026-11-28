import test from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import { DeleteObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { desc, eq, sql } from 'drizzle-orm';
import {
  assets,
  organizations,
  playbackSessions,
  renditions,
  settings,
  users,
  ASSET_STATUS,
  ASSET_VISIBILITY,
  DEFAULT_SETTINGS,
  S3_PATHS,
} from '@hovod/db';
import { db, initDb, pool } from '../src/db.js';
import { env, parseApiEnv } from '../src/env.js';
import { s3Client } from '../src/s3.js';
import { registerErrorHandler } from '../src/middleware/error-handler.js';
import { healthRoutes } from '../src/routes/health.js';
import { buildPublicDownloadCandidateKeys, playbackRoutes } from '../src/routes/playback.js';
import { publicRoutes } from '../src/routes/public.js';
import { settingsRoutes } from '../src/routes/settings.js';

test('Phase 03 (BUG-13): parseApiEnv aligns AI_ENABLED default & AI config fields + /v1/config chaptersAvailable', async () => {
  const defaultParsed = parseApiEnv({});
  assert.equal(defaultParsed.AI_ENABLED, true);
  assert.equal(defaultParsed.WHISPER_MODEL, 'whisper-1');

  const disabledParsed = parseApiEnv({ AI_ENABLED: 'false', LLM_PROVIDER: 'openai', LLM_API_KEY: 'k', LLM_MODEL: 'gpt-4o-mini' });
  assert.equal(disabledParsed.AI_ENABLED, false);
  assert.equal(disabledParsed.LLM_MODEL, 'gpt-4o-mini');

  await initDb({ info() {}, warn() {}, error() {} } as never);
  const app = Fastify();
  registerErrorHandler(app);
  await app.register(healthRoutes);

  const prevAiEnabled = env.AI_ENABLED;
  const prevProvider = env.LLM_PROVIDER;
  const prevKey = env.LLM_API_KEY;
  const prevModel = env.LLM_MODEL;

  try {
    env.AI_ENABLED = true;
    env.LLM_PROVIDER = 'openai';
    env.LLM_API_KEY = 'test-key';
    env.LLM_MODEL = undefined;
    const missingModelRes = await app.inject({ method: 'GET', url: '/v1/config' });
    assert.equal(missingModelRes.statusCode, 200);
    assert.equal(missingModelRes.json().data.chaptersAvailable, false);

    env.LLM_MODEL = 'gpt-4o-mini';
    const readyRes = await app.inject({ method: 'GET', url: '/v1/config' });
    assert.equal(readyRes.statusCode, 200);
    assert.equal(readyRes.json().data.chaptersAvailable, true);

    env.AI_ENABLED = false;
    const disabledRes = await app.inject({ method: 'GET', url: '/v1/config' });
    assert.equal(disabledRes.statusCode, 200);
    assert.equal(disabledRes.json().data.chaptersAvailable, false);
  } finally {
    env.AI_ENABLED = prevAiEnabled;
    env.LLM_PROVIDER = prevProvider;
    env.LLM_API_KEY = prevKey;
    env.LLM_MODEL = prevModel;
    await app.close();
  }
});

test('Phase 03 (BUG-10, BUG-14, BUG-16): public branding resolution, URL-import downloads, and exact quality labels', async () => {
  await initDb({ info() {}, warn() {}, error() {} } as never);

  const orgPrimary = 'org-p3-default';
  const orgSecond = 'org-p3-second';
  const userPrimary = 'usr-p3-default';
  const userSecond = 'usr-p3-second';

  await db.insert(users).values([
    { id: userPrimary, email: 'p3-primary@streamdock.local', passwordHash: 'h', tokenVersion: 0, name: 'P3 Primary' },
    { id: userSecond, email: 'p3-second@streamdock.local', passwordHash: 'h', tokenVersion: 0, name: 'P3 Second' },
  ]);
  await db.insert(organizations).values([
    { id: orgPrimary, name: 'Primary Brand Studio', slug: 'default', ownerId: userPrimary, createdAt: new Date(1_700_000_000_000) },
    { id: orgSecond, name: 'Second Brand Studio', slug: 'p3-second', ownerId: userSecond, createdAt: new Date(1_700_000_100_000) },
  ]);
  await db.insert(settings).values([
    {
      id: 'set-p3-primary',
      orgId: orgPrimary,
      primaryColor: '#2563eb',
      theme: 'light',
      logoKey: 'settings/set-p3-primary/logo.png',
      aiAutoTranscribe: 'true',
      aiAutoChapter: 'true',
    },
    {
      id: 'set-p3-second',
      orgId: orgSecond,
      primaryColor: '#16a34a',
      theme: 'dark',
      logoKey: null,
      aiAutoTranscribe: 'false',
      aiAutoChapter: 'false',
    },
  ]);

  const urlImportedId = 'asset-p3-url';
  const sourceFallbackId = 'asset-p3-src';
  const missingDownloadId = 'asset-p3-missing';
  const privateSecondId = 'asset-p3-priv';

  await db.insert(assets).values([
    {
      id: urlImportedId,
      orgId: orgPrimary,
      status: ASSET_STATUS.READY,
      visibility: ASSET_VISIBILITY.PUBLIC,
      sourceType: 'url',
      sourceKey: null,
      title: 'URL Imported 1080p Video',
      playbackId: 'pb-p3-url',
      publicSettings: { allowDownload: true, showTranscript: true, showChapters: true, showComments: true },
      createdAt: new Date(1_700_000_200_000),
    },
    {
      id: sourceFallbackId,
      orgId: orgSecond,
      status: ASSET_STATUS.READY,
      visibility: ASSET_VISIBILITY.PUBLIC,
      sourceType: 'upload',
      sourceKey: `sources/${sourceFallbackId}/original.mp4`,
      title: 'Upload Fallback 1440p Video',
      playbackId: 'pb-p3-src',
      publicSettings: { allowDownload: true, showTranscript: true, showChapters: true, showComments: true },
      createdAt: new Date(1_700_000_300_000),
    },
    {
      id: missingDownloadId,
      orgId: orgPrimary,
      status: ASSET_STATUS.READY,
      visibility: ASSET_VISIBILITY.PUBLIC,
      sourceType: 'url',
      sourceKey: null,
      title: 'Missing Object Video',
      playbackId: 'pb-p3-missing',
      publicSettings: { allowDownload: true, showTranscript: true, showChapters: true, showComments: true },
      createdAt: new Date(1_700_000_400_000),
    },
    {
      id: privateSecondId,
      orgId: orgSecond,
      status: ASSET_STATUS.READY,
      visibility: ASSET_VISIBILITY.PRIVATE,
      title: 'Private Second Org Video',
      playbackId: 'pb-p3-priv',
      createdAt: new Date(1_700_000_500_000),
    },
  ]);

  await db.insert(renditions).values([
    { id: 'rend-p3-1080', assetId: urlImportedId, quality: '1080p', width: 1920, height: 1080, bitrateKbps: 5000, playlistPath: 'p/1/1080p.m3u8' },
    { id: 'rend-p3-1440', assetId: sourceFallbackId, quality: '1440p', width: 2560, height: 1440, bitrateKbps: 8000, playlistPath: 'p/2/1440p.m3u8' },
    { id: 'rend-p3-720', assetId: missingDownloadId, quality: '720p', width: 1280, height: 720, bitrateKbps: 3000, playlistPath: 'p/3/720p.m3u8' },
  ]);

  assert.deepEqual(buildPublicDownloadCandidateKeys(urlImportedId, null), [
    `${S3_PATHS.PLAYBACK_PREFIX}/${urlImportedId}/download.mp4`,
  ]);
  assert.deepEqual(buildPublicDownloadCandidateKeys(sourceFallbackId, `sources/${sourceFallbackId}/original.mp4`), [
    `${S3_PATHS.PLAYBACK_PREFIX}/${sourceFallbackId}/download.mp4`,
    `sources/${sourceFallbackId}/original.mp4`,
  ]);

  const urlDownloadKey = `${S3_PATHS.PLAYBACK_PREFIX}/${urlImportedId}/download.mp4`;
  const srcFallbackKey = `sources/${sourceFallbackId}/original.mp4`;
  await s3Client.send(new PutObjectCommand({ Bucket: env.S3_BUCKET, Key: urlDownloadKey, Body: Buffer.from('mp4-remux'), ContentType: 'video/mp4' }));
  await s3Client.send(new PutObjectCommand({ Bucket: env.S3_BUCKET, Key: srcFallbackKey, Body: Buffer.from('mp4-source'), ContentType: 'video/mp4' }));

  const app = Fastify();
  registerErrorHandler(app);
  await app.register(settingsRoutes);
  await app.register(playbackRoutes);
  await app.register(publicRoutes);

  try {
    // 1. BUG-10: /v1/settings/public returns primary org branding when org_id IS NULL does not exist
    const defaultSettingsRes = await app.inject({ method: 'GET', url: '/v1/settings/public' });
    assert.equal(defaultSettingsRes.statusCode, 200);
    assert.deepEqual(defaultSettingsRes.json().data, {
      primaryColor: '#2563eb',
      theme: 'light',
      logoUrl: `${env.S3_PUBLIC_BASE_URL}/settings/set-p3-primary/logo.png`,
    });

    // Query by orgId and playbackId returns second org branding
    const byOrgRes = await app.inject({ method: 'GET', url: `/v1/settings/public?orgId=${orgSecond}` });
    assert.equal(byOrgRes.json().data.primaryColor, '#16a34a');

    const byPlaybackRes = await app.inject({ method: 'GET', url: '/v1/settings/public?playbackId=pb-p3-src' });
    assert.equal(byPlaybackRes.json().data.primaryColor, '#16a34a');

    // Private playbackId never leaks second org branding
    const byPrivateRes = await app.inject({ method: 'GET', url: '/v1/settings/public?playbackId=pb-p3-priv' });
    assert.equal(byPrivateRes.json().data.primaryColor, DEFAULT_SETTINGS.PRIMARY_COLOR);

    // 2. BUG-14: URL-imported video with sourceKey=null downloads playback/{id}/download.mp4
    const urlDlRes = await app.inject({ method: 'GET', url: '/v1/playback/pb-p3-url/download' });
    assert.equal(urlDlRes.statusCode, 200);
    assert.ok(urlDlRes.json().data.downloadUrl.includes(`/${urlDownloadKey}`));

    // Fallback to sourceKey when download.mp4 is absent
    const srcDlRes = await app.inject({ method: 'GET', url: '/v1/playback/pb-p3-src/download' });
    assert.equal(srcDlRes.statusCode, 200);
    assert.ok(srcDlRes.json().data.downloadUrl.includes(`/${srcFallbackKey}`));

    // 404 when neither exists
    const missingDlRes = await app.inject({ method: 'GET', url: '/v1/playback/pb-p3-missing/download' });
    assert.equal(missingDlRes.statusCode, 404);

    // 3. BUG-16: Exact resolution quality labels preserved in both public catalog & playback metadata
    const pb1080 = await app.inject({ method: 'GET', url: '/v1/playback/pb-p3-url' });
    assert.equal(pb1080.json().data.qualityLabel, '1080p');

    const pb1440 = await app.inject({ method: 'GET', url: '/v1/playback/pb-p3-src' });
    assert.equal(pb1440.json().data.qualityLabel, '1440p');

    const pb720 = await app.inject({ method: 'GET', url: '/v1/playback/pb-p3-missing' });
    assert.equal(pb720.json().data.qualityLabel, '720p');

    const catalogRes = await app.inject({ method: 'GET', url: '/v1/public/videos' });
    assert.equal(catalogRes.statusCode, 200);
    const byPb = new Map(
      (catalogRes.json().data as Array<{ playbackId: string; maxQuality: string }>).map((v) => [v.playbackId, v.maxQuality]),
    );
    assert.equal(byPb.get('pb-p3-url'), '1080p');
    assert.equal(byPb.get('pb-p3-src'), '1440p');
    assert.equal(byPb.get('pb-p3-missing'), '720p');
  } finally {
    await s3Client.send(new DeleteObjectCommand({ Bucket: env.S3_BUCKET, Key: urlDownloadKey })).catch(() => {});
    await s3Client.send(new DeleteObjectCommand({ Bucket: env.S3_BUCKET, Key: srcFallbackKey })).catch(() => {});
    await app.close();
  }
});

test('Phase 03 (BUG-18 / ERR-06): mock-db applies orderBy, offset, and limit after groupBy & warns on unhandled SQL', async () => {
  await initDb({ info() {}, warn() {}, error() {} } as never);

  await db.insert(playbackSessions).values([
    { id: 'p3-s1', assetId: 'p3-grp-a', orgId: 'org-p3-default', playbackId: 'pb-p3-url', watchedSec: 10 },
    { id: 'p3-s2', assetId: 'p3-grp-b', orgId: 'org-p3-default', playbackId: 'pb-p3-src', watchedSec: 10 },
    { id: 'p3-s3', assetId: 'p3-grp-b', orgId: 'org-p3-default', playbackId: 'pb-p3-src', watchedSec: 10 },
    { id: 'p3-s4', assetId: 'p3-grp-c', orgId: 'org-p3-default', playbackId: 'pb-p3-missing', watchedSec: 10 },
    { id: 'p3-s5', assetId: 'p3-grp-c', orgId: 'org-p3-default', playbackId: 'pb-p3-missing', watchedSec: 10 },
    { id: 'p3-s6', assetId: 'p3-grp-c', orgId: 'org-p3-default', playbackId: 'pb-p3-missing', watchedSec: 10 },
  ]);

  const ordered = await db
    .select({
      assetId: playbackSessions.assetId,
      cnt: sql<number>`COUNT(*)`,
    })
    .from(playbackSessions)
    .where(eq(playbackSessions.orgId, 'org-p3-default'))
    .groupBy(playbackSessions.assetId)
    .orderBy(desc(playbackSessions.assetId))
    .offset(1)
    .limit(1);

  assert.equal(ordered.length, 1);
  assert.equal(ordered[0]!.assetId, 'p3-grp-b');
  assert.equal(ordered[0]!.cnt, 2);

  // Also test unhandled mockPool.query emits warning
  const warnings: string[] = [];
  const origWarn = console.warn;
  console.warn = (...args: unknown[]) => {
    warnings.push(args.map(String).join(' '));
  };
  try {
    const [rows] = await pool.query('SELECT some_unhandled_column FROM unknown_table');
    assert.deepEqual(rows, []);
    assert.ok(warnings.some((w) => w.includes('Unhandled mockPool.query SQL statement')));
  } finally {
    console.warn = origWarn;
  }
});

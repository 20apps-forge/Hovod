import test from 'node:test';
import assert from 'node:assert/strict';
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
import { DEMO_RAW_VIDEOS } from '../src/services/demo-catalog-seed.js';
import {
  isVideoUnlocked,
  normalizeTheme,
  readUnlockedIds,
  unlockVideoId,
  upsertLibraryEntry,
  readLibraryEntries,
  HISTORY_STORAGE_KEY,
} from '../../user/src/lib/preferences.js';
import {
  buildCategoryUrl,
  buildSearchUrl,
  buildWatchUrl,
  parseBrowseParams,
} from '../../user/src/lib/router.js';

test('DEMO_RAW_VIDEOS seeds all 30 videos from StreamDock_UI.html reference', () => {
  assert.equal(DEMO_RAW_VIDEOS.length, 30);
  const first = DEMO_RAW_VIDEOS[0];
  assert.equal(first?.[0], 'Neon Nights: A Cinematic City Walk');
  assert.equal(first?.[1], 'PixelDrift');
  assert.equal(first?.[4], '4K');
  assert.equal(first?.[9], 0);

  const paidVideos = DEMO_RAW_VIDEOS.filter((v) => v[9] > 0);
  const freeVideos = DEMO_RAW_VIDEOS.filter((v) => v[9] === 0);
  assert.ok(paidVideos.length > 0, 'Expected paid videos in reference catalog');
  assert.ok(freeVideos.length > 0, 'Expected free videos in reference catalog');

  const third = DEMO_RAW_VIDEOS[2];
  assert.equal(third?.[0], 'The Physics of a Perfect Free Kick');
  assert.equal(third?.[9], 4.99);
});

test('public-catalog quality filter supports 4k and hd', () => {
  assert.equal(qualityToMinHeight('4k'), 2160);
  assert.equal(qualityToMinHeight('hd'), 720);
  assert.equal(qualityToMinHeight('all'), null);

  const parsed = parsePublicVideosQuery({ quality: 'hd', sort: 'popular', limit: '12' });
  assert.equal(parsed.quality, 'hd');
  assert.equal(parsed.sort, 'popular');
  assert.equal(parsed.limit, 12);
});

test('public-catalog helpers format quality, duration, offset cursor, and related scoring', () => {
  assert.equal(formatMaxQualityLabel(2160), '4K');
  assert.equal(formatMaxQualityLabel(1080), '1080p');
  assert.equal(matchesDurationBucket(240, 'short'), true);
  assert.equal(matchesDurationBucket(600, 'short'), false);

  const cursor = encodeOffsetCursor(12);
  assert.equal(decodeOffsetCursor(cursor), 12);

  const score = scoreRelatedCandidate(
    { title: 'Neon Nights City Walk', category: 'Featured' },
    { id: '2', title: 'Neon Dreams', category: 'Featured', views: 5000, createdAt: new Date() },
  );
  assert.ok(score >= 110);
  assert.equal(slugifyCategory('Top Rated'), 'top-rated');
});

test('user portal unlocked videos and library persistence work with memory storage', () => {
  const store = new Map<string, string>();
  const mockStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
  };

  assert.equal(isVideoUnlocked('sd-video-3', mockStorage), false);
  assert.equal(unlockVideoId('sd-video-3', mockStorage), true);
  assert.equal(isVideoUnlocked('sd-video-3', mockStorage), true);
  assert.deepEqual([...readUnlockedIds(mockStorage)], ['sd-video-3']);

  assert.equal(normalizeTheme('light'), 'light');
  assert.equal(normalizeTheme('dark'), 'dark');

  upsertLibraryEntry(
    HISTORY_STORAGE_KEY,
    {
      playbackId: 'sd-video-1',
      title: 'Neon Nights: A Cinematic City Walk',
      channelName: 'PixelDrift',
      qualityLabel: '4K',
      price: 0,
      paid: false,
    },
    mockStorage,
  );
  const history = readLibraryEntries(HISTORY_STORAGE_KEY, mockStorage);
  assert.equal(history.length, 1);
  assert.equal(history[0]?.playbackId, 'sd-video-1');
  assert.equal(history[0]?.channelName, 'PixelDrift');
});

test('user portal router builds and parses URLs cleanly', () => {
  assert.equal(buildCategoryUrl('All'), '/');
  assert.equal(buildCategoryUrl('Paid'), '/c/Paid');
  assert.equal(buildWatchUrl('sd-video-3'), '/watch/sd-video-3');
  assert.equal(buildSearchUrl({ q: 'neon', quality: 'hd', sort: 'popular' }), '/search?q=neon&sort=popular&quality=hd');

  const parsed = parseBrowseParams('?q=lofi&sort=top&quality=hd');
  assert.equal(parsed.q, 'lofi');
  assert.equal(parsed.sort, 'top');
  assert.equal(parsed.quality, 'hd');
});

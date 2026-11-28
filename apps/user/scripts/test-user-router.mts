import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCategoryUrl,
  buildPageWindow,
  buildSearchUrl,
  buildWatchUrl,
  decodeCategoryParam,
  encodePageOffsetCursor,
  parseBrowseParams,
  routeTitleForPath,
} from '../src/lib/router.js';
import {
  clearLibraryEntries,
  HISTORY_STORAGE_KEY,
  normalizeTheme,
  readLibraryEntries,
  readStoredTheme,
  readViewerIdentity,
  THEME_STORAGE_KEY,
  upsertLibraryEntry,
  writeLibraryEntries,
  writeStoredTheme,
  writeViewerIdentity,
} from '../src/lib/preferences.js';
import { formatRelativeTime, htmlToCleanText } from '../src/lib/api.js';
import { isAppleMobileUA, isStandaloneDisplay, shouldBypassOfflineAction } from '../src/lib/pwa.js';

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
    removeItem(key: string) {
      map.delete(key);
    },
  };
}

test('router builders generate clean reload-safe URLs', () => {
  assert.equal(buildCategoryUrl('All'), '/');
  assert.equal(buildCategoryUrl(''), '/');
  assert.equal(buildCategoryUrl('4K'), '/c/4K');
  assert.equal(buildCategoryUrl('Tech & AI'), '/c/Tech%20%26%20AI');

  assert.equal(buildSearchUrl({}), '/search');
  assert.equal(buildSearchUrl({ q: 'hls', sort: 'popular', quality: '4k' }), '/search?q=hls&sort=popular&quality=4k');
  assert.equal(buildWatchUrl('vid_123'), '/watch/vid_123');

  const cursor24 = encodePageOffsetCursor(24);
  assert.equal(JSON.parse(Buffer.from(cursor24, 'base64url').toString('utf8')).o, 24);
  assert.deepEqual(buildPageWindow(1, 3), [1, 2, 3]);
  assert.deepEqual(buildPageWindow(1, 20), [1, 2, 3, 4, 5, 6, 7]);
  assert.deepEqual(buildPageWindow(10, 20), [7, 8, 9, 10, 11, 12, 13]);
  assert.deepEqual(buildPageWindow(20, 20), [14, 15, 16, 17, 18, 19, 20]);
});

test('parseBrowseParams validates query params and applies defaults cleanly', () => {
  assert.deepEqual(parseBrowseParams('', 'popular'), {
    q: '',
    sort: 'popular',
    quality: 'all',
    duration: 'all',
  });

  assert.deepEqual(parseBrowseParams('?q=demo&sort=invalid&quality=4k&duration=short', 'newest'), {
    q: 'demo',
    sort: 'newest',
    quality: '4k',
    duration: 'short',
  });

  assert.equal(decodeCategoryParam('Tech%20%26%20AI'), 'Tech & AI');
  assert.equal(decodeCategoryParam('%E0%A4%A'), '%E0%A4%A');
  assert.equal(routeTitleForPath('/trending'), 'Trending — StreamDock');
  assert.equal(routeTitleForPath('/top-rated'), 'Top Rated — StreamDock');
  assert.equal(routeTitleForPath('/library'), 'Library — StreamDock');
  assert.equal(routeTitleForPath('/history'), 'History — StreamDock');
  assert.equal(routeTitleForPath('/about'), 'About — StreamDock');
  assert.equal(routeTitleForPath('/terms'), 'Terms of Service — StreamDock');
  assert.equal(routeTitleForPath('/privacy'), 'Privacy Policy — StreamDock');
  assert.equal(routeTitleForPath('/contact'), 'Contact — StreamDock');
  assert.equal(routeTitleForPath('/press'), 'Press — StreamDock');
  assert.equal(routeTitleForPath('/search', '?q=stream'), 'stream — Search — StreamDock');
  assert.equal(routeTitleForPath('/unknown-route'), 'Not Found — StreamDock');
});

test('preferences safely persist themes, library deduplication, and viewer identity', () => {
  const storage = createMemoryStorage();
  assert.equal(normalizeTheme('light'), 'light');
  assert.equal(normalizeTheme('weird'), 'dark');
  assert.equal(readStoredTheme(storage), 'dark');

  assert.equal(writeStoredTheme('light', storage), true);
  assert.equal(storage.getItem(THEME_STORAGE_KEY), 'light');
  assert.equal(readStoredTheme(storage), 'light');

  assert.equal(
    writeLibraryEntries(
      HISTORY_STORAGE_KEY,
      [{ playbackId: 'pb1', title: 'Sample Video', savedAt: 1000 }],
      storage,
    ),
    true,
  );
  assert.equal(upsertLibraryEntry(HISTORY_STORAGE_KEY, { playbackId: 'pb1', title: 'Updated', savedAt: 2000 }, storage), true);
  const history = readLibraryEntries(HISTORY_STORAGE_KEY, storage);
  assert.equal(history.length, 1);
  assert.equal(history[0]?.title, 'Updated');

  storage.setItem(HISTORY_STORAGE_KEY, '{broken json');
  assert.deepEqual(readLibraryEntries(HISTORY_STORAGE_KEY, storage), []);

  assert.equal(clearLibraryEntries(HISTORY_STORAGE_KEY, storage), true);
  assert.deepEqual(readLibraryEntries(HISTORY_STORAGE_KEY, storage), []);

  assert.equal(writeViewerIdentity({ name: 'Alice', email: 'alice@example.com' }, storage), true);
  assert.deepEqual(readViewerIdentity(storage), { name: 'Alice', email: 'alice@example.com' });
});

test('api formatting helpers sanitize HTML safely and format relative timestamps', () => {
  assert.equal(
    htmlToCleanText('<p>Hello &amp; welcome<br/>Line 2</p><script>alert(1)</script>'),
    'Hello & welcome\nLine 2\nalert(1)',
  );
  assert.equal(htmlToCleanText(null), '');

  const now = Date.UTC(2026, 10, 27, 12, 0, 0);
  assert.equal(formatRelativeTime(new Date(now - 30_000).toISOString(), now), 'Just now');
  assert.equal(formatRelativeTime(new Date(now - 3_600_000 * 3).toISOString(), now), '3h ago');
  assert.equal(formatRelativeTime(new Date(now - 86_400_000 * 5).toISOString(), now), '5d ago');
});

test('pwa helpers accurately detect standalone mode, iOS user agents, and offline guards', () => {
  assert.equal(isStandaloneDisplay(true, false), true);
  assert.equal(isStandaloneDisplay(false, true), true);
  assert.equal(isStandaloneDisplay(false, false), false);

  assert.equal(
    isAppleMobileUA('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15'),
    true,
  );
  assert.equal(
    isAppleMobileUA('Mozilla/5.0 (Linux; Android 14; Pixel 8) Chrome/126.0.0.0 Mobile Safari/537.36'),
    false,
  );

  assert.equal(shouldBypassOfflineAction(false), true);
  assert.equal(shouldBypassOfflineAction(true), false);
});

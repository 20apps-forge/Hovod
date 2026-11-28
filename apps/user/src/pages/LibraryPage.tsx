import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  deleteViewerLibraryItem,
  fetchViewerLibrary,
  formatRelativeTime,
  type ViewerLibraryVideoItem,
} from '../lib/api.js';
import { usePortalAuth } from '../lib/auth.js';
import {
  clearLibraryEntries,
  HISTORY_STORAGE_KEY,
  LIKED_STORAGE_KEY,
  readLibraryEntries,
  WATCH_LATER_STORAGE_KEY,
  type LibraryEntry,
} from '../lib/preferences.js';
import { useToast } from '../lib/toast.js';
import {
  Alert,
  AlertIcon,
  Badge,
  BookmarkIcon,
  Button,
  Card,
  ClockIcon,
  EmptyState,
  HeartIcon,
  VideoCard,
  VideoCardSkeleton,
} from '../components/ui/index.js';

export type LibraryKind = 'history' | 'watch-later' | 'liked';

const LIBRARY_META: Record<
  LibraryKind,
  { title: string; key: string; emptyLabel: string }
> = {
  history: {
    title: 'History',
    key: HISTORY_STORAGE_KEY,
    emptyLabel: 'No watch history yet',
  },
  'watch-later': {
    title: 'Watch Later',
    key: WATCH_LATER_STORAGE_KEY,
    emptyLabel: 'No saved videos yet',
  },
  liked: {
    title: 'Liked Videos',
    key: LIKED_STORAGE_KEY,
    emptyLabel: 'No liked videos yet',
  },
};

function mapServerLibraryToEntries(items: ViewerLibraryVideoItem[]): LibraryEntry[] {
  return items.map((v) => ({
    playbackId: v.playbackId,
    title: v.title,
    thumbnailUrl: v.thumbnailUrl,
    durationSec: v.durationSec,
    durationLabel: v.durationLabel ?? null,
    qualityLabel: v.maxQuality ?? null,
    category: v.category ?? null,
    channelName: v.channelName ?? null,
    viewsCount: v.views,
    rating: v.rating,
    timeAgo: v.timeAgoLabel || formatRelativeTime(v.createdAt),
    price: v.price,
    paid: v.paid,
    savedAt: Date.parse(v.savedAt) || Date.now(),
  }));
}

export function LibraryPage({ kind }: { kind: LibraryKind }) {
  const meta = LIBRARY_META[kind];
  const { showToast } = useToast();
  const { user, token, initializing, openAuthModal } = usePortalAuth();
  const isSignedIn = Boolean(user && token);

  const [entries, setEntries] = useState<LibraryEntry[]>(() => readLibraryEntries(meta.key));
  const [serverUnlockedMap, setServerUnlockedMap] = useState<Map<string, boolean>>(new Map());
  const [loading, setLoading] = useState<boolean>(initializing);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [clearing, setClearing] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);

  useEffect(() => {
    if (initializing) {
      setLoading(true);
      return;
    }

    if (!isSignedIn) {
      setEntries(readLibraryEntries(meta.key));
      setServerUnlockedMap(new Map());
      setErrorMsg(null);
      setLoading(false);
      return;
    }

    const controller = new AbortController();
    setLoading(true);
    setErrorMsg(null);

    fetchViewerLibrary(kind, 100, controller.signal)
      .then((items) => {
        const unlocked = new Map<string, boolean>();
        for (const item of items) {
          unlocked.set(item.playbackId, Boolean(item.unlocked));
        }
        setServerUnlockedMap(unlocked);
        setEntries(mapServerLibraryToEntries(items));
        setLoading(false);
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setErrorMsg(err instanceof Error ? err.message : `Failed to load ${meta.title}`);
        setLoading(false);
      });

    return () => controller.abort();
  }, [kind, meta.key, meta.title, initializing, isSignedIn, reloadNonce]);

  const handleClear = async () => {
    if (clearing) return;
    if (isSignedIn) {
      setClearing(true);
      try {
        await deleteViewerLibraryItem(kind);
        setEntries([]);
        showToast(`${meta.title} cleared`, 'success');
      } catch (err) {
        const msg = err instanceof Error ? err.message : `Failed to clear ${meta.title}`;
        showToast(msg, 'error');
      } finally {
        setClearing(false);
      }
      return;
    }

    const ok = clearLibraryEntries(meta.key);
    if (!ok) {
      showToast(`Failed to clear ${meta.title}`, 'error');
      return;
    }
    setEntries([]);
    showToast(`${meta.title} cleared`, 'success');
  };

  const icon =
    kind === 'history' ? <ClockIcon /> : kind === 'watch-later' ? <BookmarkIcon /> : <HeartIcon />;

  const libraryTabs: Array<{ kind: LibraryKind; label: string; href: string }> = [
    { kind: 'history', label: 'History', href: '/history' },
    { kind: 'watch-later', label: 'Watch Later', href: '/watch-later' },
    { kind: 'liked', label: 'Liked Videos', href: '/liked' },
  ];

  return (
    <div className="space-y-3" data-testid={`library-page-${kind}`}>
      <Card className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-[var(--sd-text-muted)] flex items-center">{icon}</span>
          <h1 className="text-base font-medium text-[var(--sd-text)] truncate">{meta.title}</h1>
          <Badge variant="neutral">{entries.length}</Badge>
          {isSignedIn && (
            <span
              data-testid="library-sync-badge"
              className="text-[10px] font-medium px-1.5 py-0.5 rounded-[var(--sd-radius-sm)] bg-[var(--sd-success-soft)] text-[var(--sd-success-text)] border border-[var(--sd-success)]/30"
            >
              Synced
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          {libraryTabs.map((tab) => (
            <Link key={tab.kind} to={tab.href}>
              <Button variant="secondary" size="sm" active={tab.kind === kind}>
                {tab.label}
              </Button>
            </Link>
          ))}

          {entries.length > 0 && (
            <Button
              variant="danger"
              size="sm"
              disabled={clearing}
              onClick={handleClear}
              data-testid="library-clear-btn"
            >
              {clearing ? 'Clearing…' : 'Clear'}
            </Button>
          )}
        </div>
      </Card>

      {!initializing && !isSignedIn && (
        <div
          className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-[var(--sd-radius-md)] bg-[var(--sd-surface)] border border-[var(--sd-border)] text-xs text-[var(--sd-text-muted)]"
          data-testid="library-signin-hint"
        >
          <span>Saved locally in this browser. Sign in to sync your library across devices.</span>
          <Button variant="secondary" size="sm" onClick={openAuthModal}>
            Sign in
          </Button>
        </div>
      )}

      {errorMsg && (
        <Alert variant="danger">
          <span className="flex items-center gap-2">
            <AlertIcon />
            <span>{errorMsg}</span>
          </span>
          <Button variant="secondary" size="sm" onClick={() => setReloadNonce((n) => n + 1)}>
            Retry
          </Button>
        </Alert>
      )}

      {loading ? (
        <div className="grid grid-cols-2 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-6 gap-x-2.5 sm:gap-x-3 lg:gap-x-3.5 gap-y-3.5 sm:gap-y-4 lg:gap-y-5">
          {Array.from({ length: 8 }).map((_, i) => (
            <VideoCardSkeleton key={i} />
          ))}
        </div>
      ) : entries.length === 0 && !errorMsg ? (
        <EmptyState
          icon={icon}
          title={meta.emptyLabel}
          action={
            <Link to="/">
              <Button variant="secondary" size="sm">
                Browse videos
              </Button>
            </Link>
          }
        />
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-6 gap-x-2.5 sm:gap-x-3 lg:gap-x-3.5 gap-y-3.5 sm:gap-y-4 lg:gap-y-5">
          {entries.map((entry) => (
            <VideoCard
              key={entry.playbackId}
              item={{
                playbackId: entry.playbackId,
                title: entry.title,
                thumbnailUrl: entry.thumbnailUrl,
                durationSec: entry.durationSec,
                durationLabel: entry.durationLabel,
                qualityLabel: entry.qualityLabel,
                channelName: entry.channelName,
                viewsCount: entry.viewsCount,
                rating: entry.rating,
                timeAgo: entry.timeAgo,
                price: entry.price,
                paid: entry.paid,
                unlocked: isSignedIn
                  ? serverUnlockedMap.get(entry.playbackId) ?? false
                  : !entry.paid,
                category: entry.category,
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
}

import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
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
  Badge,
  BookmarkIcon,
  Button,
  Card,
  ClockIcon,
  EmptyState,
  HeartIcon,
  VideoCard,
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

export function LibraryPage({ kind }: { kind: LibraryKind }) {
  const meta = LIBRARY_META[kind];
  const { showToast } = useToast();
  const [entries, setEntries] = useState<LibraryEntry[]>(() => readLibraryEntries(meta.key));

  useEffect(() => {
    setEntries(readLibraryEntries(meta.key));
  }, [meta.key]);

  const handleClear = () => {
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

  return (
    <div className="space-y-3" data-testid={`library-page-${kind}`}>
      <Card className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-[var(--sd-text-muted)] flex items-center">{icon}</span>
          <h1 className="text-base font-medium text-[var(--sd-text)] truncate">{meta.title}</h1>
          <Badge variant="neutral">{entries.length}</Badge>
        </div>

        {entries.length > 0 && (
          <Button variant="danger" size="sm" onClick={handleClear}>
            Clear
          </Button>
        )}
      </Card>

      {entries.length === 0 ? (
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
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6 gap-3">
          {entries.map((entry) => (
            <VideoCard
              key={entry.playbackId}
              item={{
                playbackId: entry.playbackId,
                title: entry.title,
                thumbnailUrl: entry.thumbnailUrl,
                durationSec: entry.durationSec,
                category: entry.category,
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
}

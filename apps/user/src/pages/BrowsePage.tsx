import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  fetchPublicCategories,
  fetchPublicVideos,
  formatRelativeTime,
  type PublicCategoryItem,
  type PublicVideoItem,
} from '../lib/api.js';
import {
  buildCategoryUrl,
  buildSearchUrl,
  decodeCategoryParam,
  parseBrowseParams,
  type DurationFilter,
  type QualityFilter,
  type SortMode,
} from '../lib/router.js';
import { useToast } from '../lib/toast.js';
import {
  Alert,
  AlertIcon,
  Badge,
  Button,
  Card,
  CategoryStrip,
  EmptyState,
  PlayIcon,
  Select,
  VideoCard,
  VideoCardSkeleton,
  type CategoryTab,
} from '../components/ui/index.js';

export type BrowseMode = 'all' | 'trending' | 'top-rated' | 'category' | 'search';

export interface BrowsePageProps {
  mode: BrowseMode;
}

const DEFAULT_SORT_BY_MODE: Record<BrowseMode, SortMode> = {
  all: 'newest',
  trending: 'popular',
  'top-rated': 'top',
  category: 'newest',
  search: 'newest',
};

const TITLE_BY_MODE: Record<BrowseMode, string> = {
  all: 'Browse Videos',
  trending: 'Trending',
  'top-rated': 'Top Rated',
  category: 'Category',
  search: 'Search',
};

const PAGE_LIMIT = 24;

export function BrowsePage({ mode }: BrowsePageProps) {
  const navigate = useNavigate();
  const { showToast } = useToast();
  const { category: rawCategory } = useParams<{ category?: string }>();
  const [searchParams, setSearchParams] = useSearchParams();

  const activeCategory = mode === 'category' ? decodeCategoryParam(rawCategory) : 'All';
  const filters = useMemo(
    () => parseBrowseParams(searchParams.toString(), DEFAULT_SORT_BY_MODE[mode]),
    [searchParams, mode],
  );

  const [serverCategories, setServerCategories] = useState<PublicCategoryItem[]>([]);
  const [videos, setVideos] = useState<PublicVideoItem[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);

  // Load real active public categories
  useEffect(() => {
    const controller = new AbortController();
    fetchPublicCategories(controller.signal)
      .then(setServerCategories)
      .catch((err) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        // Keep base All tab silently without breaking browse view
      });
    return () => controller.abort();
  }, [reloadNonce]);

  // Load real paginated catalog matching route + filters
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setErrorMsg(null);

    fetchPublicVideos(
      {
        q: mode === 'search' ? filters.q : undefined,
        category: activeCategory !== 'All' ? activeCategory : undefined,
        quality: filters.quality,
        duration: filters.duration,
        sort: filters.sort,
        limit: PAGE_LIMIT,
      },
      controller.signal,
    )
      .then((res) => {
        setVideos(res.data);
        setNextCursor(res.pagination.nextCursor);
        setHasMore(res.pagination.hasMore);
        setLoading(false);
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        const msg = err instanceof Error ? err.message : 'Failed to load videos';
        setErrorMsg(msg);
        setVideos([]);
        setHasMore(false);
        setNextCursor(null);
        setLoading(false);
      });

    return () => controller.abort();
  }, [
    mode,
    activeCategory,
    filters.q,
    filters.quality,
    filters.duration,
    filters.sort,
    reloadNonce,
  ]);

  const handleLoadMore = useCallback(async () => {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const res = await fetchPublicVideos({
        q: mode === 'search' ? filters.q : undefined,
        category: activeCategory !== 'All' ? activeCategory : undefined,
        quality: filters.quality,
        duration: filters.duration,
        sort: filters.sort,
        limit: PAGE_LIMIT,
        cursor: nextCursor,
      });
      setVideos((prev) => {
        const seen = new Set(prev.map((v) => v.playbackId));
        return [...prev, ...res.data.filter((v) => !seen.has(v.playbackId))];
      });
      setNextCursor(res.pagination.nextCursor);
      setHasMore(res.pagination.hasMore);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to load more videos';
      showToast(msg, 'error');
    } finally {
      setLoadingMore(false);
    }
  }, [
    nextCursor,
    loadingMore,
    mode,
    filters.q,
    filters.quality,
    filters.duration,
    filters.sort,
    activeCategory,
    showToast,
  ]);

  const categoryTabs: CategoryTab[] = useMemo(() => {
    const tabs: CategoryTab[] = [
      { slug: 'All', label: 'All' },
      ...serverCategories.map((c) => ({ slug: c.slug, label: c.name, count: c.count })),
    ];
    if (
      activeCategory !== 'All' &&
      !tabs.some((tab) => tab.slug.toLowerCase() === activeCategory.toLowerCase())
    ) {
      tabs.push({ slug: activeCategory, label: activeCategory });
    }
    return tabs;
  }, [serverCategories, activeCategory]);

  const updateFilter = (
    patch: Partial<{ sort: SortMode; quality: QualityFilter; duration: DurationFilter }>,
  ) => {
    const next = { ...filters, ...patch };
    if (mode === 'search') {
      navigate(buildSearchUrl(next), { replace: true });
      return;
    }
    const params = new URLSearchParams(searchParams);
    if (next.sort && next.sort !== DEFAULT_SORT_BY_MODE[mode]) {
      params.set('sort', next.sort);
    } else {
      params.delete('sort');
    }
    if (next.quality !== 'all') {
      params.set('quality', next.quality);
    } else {
      params.delete('quality');
    }
    if (next.duration !== 'all') {
      params.set('duration', next.duration);
    } else {
      params.delete('duration');
    }
    setSearchParams(params, { replace: true });
  };

  const resetFilters = () => {
    if (mode === 'search') {
      navigate('/search', { replace: true });
      return;
    }
    if (mode === 'category') {
      navigate('/', { replace: true });
      return;
    }
    setSearchParams({}, { replace: true });
  };

  const heading =
    mode === 'category'
      ? serverCategories.find((c) => c.slug.toLowerCase() === activeCategory.toLowerCase())?.name ||
        activeCategory
      : mode === 'search' && filters.q.trim()
        ? `Search: ${filters.q.trim()}`
        : TITLE_BY_MODE[mode];

  const hasActiveFilters =
    filters.quality !== 'all' ||
    filters.duration !== 'all' ||
    filters.sort !== DEFAULT_SORT_BY_MODE[mode] ||
    (mode === 'search' && Boolean(filters.q.trim()));

  return (
    <div className="space-y-3" data-testid={`browse-page-${mode}`}>
      <CategoryStrip
        categories={categoryTabs}
        activeSlug={activeCategory}
        onSelect={(slug) => navigate(buildCategoryUrl(slug))}
        className="-mx-3 sm:-mx-4 -mt-3 sm:-mt-4 mb-3"
      />

      <Card className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <h1 className="text-base font-medium text-[var(--sd-text)] truncate">{heading}</h1>
          <Badge variant="neutral">
            {loading ? '...' : `${videos.length}${hasMore ? '+' : ''} videos`}
          </Badge>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Select
            aria-label="Sort videos"
            value={filters.sort}
            onChange={(e) => updateFilter({ sort: e.target.value as SortMode })}
            options={[
              { label: 'Newest', value: 'newest' },
              { label: 'Popular', value: 'popular' },
              { label: 'Top Rated', value: 'top' },
            ]}
          />
          <Select
            aria-label="Filter quality"
            value={filters.quality}
            onChange={(e) => updateFilter({ quality: e.target.value as QualityFilter })}
            options={[
              { label: 'All Quality', value: 'all' },
              { label: '4K', value: '4k' },
              { label: 'HD+', value: 'hd' },
            ]}
          />
          <Select
            aria-label="Filter duration"
            value={filters.duration}
            onChange={(e) => updateFilter({ duration: e.target.value as DurationFilter })}
            options={[
              { label: 'Any Length', value: 'all' },
              { label: 'Short (<=5m)', value: 'short' },
              { label: 'Medium (5-20m)', value: 'medium' },
              { label: 'Long (20m+)', value: 'long' },
            ]}
          />
          {hasActiveFilters && (
            <Button variant="ghost" size="sm" onClick={resetFilters}>
              Reset
            </Button>
          )}
        </div>
      </Card>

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
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6 gap-3">
          {Array.from({ length: 12 }).map((_, i) => (
            <VideoCardSkeleton key={i} />
          ))}
        </div>
      ) : videos.length === 0 && !errorMsg ? (
        <EmptyState
          icon={<PlayIcon className="w-4 h-4" />}
          title="No videos found"
          action={
            <>
              {hasActiveFilters && (
                <Button variant="secondary" size="sm" onClick={resetFilters}>
                  Clear filters
                </Button>
              )}
              <Link to="/settings">
                <Button variant="secondary" size="sm">
                  Settings
                </Button>
              </Link>
            </>
          }
        />
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6 gap-3">
            {videos.map((v) => (
              <VideoCard
                key={v.playbackId}
                item={{
                  playbackId: v.playbackId,
                  title: v.title,
                  thumbnailUrl: v.thumbnailUrl,
                  durationSec: v.durationSec,
                  qualityLabel: v.maxQuality,
                  category: v.category,
                  viewsCount: v.views,
                  timeAgo: formatRelativeTime(v.createdAt),
                  channelName: v.channelName,
                }}
              />
            ))}
          </div>

          {hasMore && (
            <div className="pt-2 flex justify-center">
              <Button
                variant="secondary"
                size="md"
                disabled={loadingMore}
                onClick={handleLoadMore}
                data-testid="load-more-btn"
              >
                {loadingMore ? 'Loading...' : 'Load more'}
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

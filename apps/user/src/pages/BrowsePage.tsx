import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  fetchPublicCategories,
  fetchPublicVideos,
  formatRelativeTime,
  type PublicCategoryItem,
  type PublicVideoItem,
} from '../lib/api.js';
import { cn } from '../lib/cn.js';
import { readUnlockedIds } from '../lib/preferences.js';
import {
  buildCategoryUrl,
  decodeCategoryParam,
  parseBrowseParams,
  type SortMode,
} from '../lib/router.js';
import {
  Alert,
  AlertIcon,
  Button,
  CategoryStrip,
  STREAM_DOCK_CATEGORIES,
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

const FETCH_LIMIT = 60;
const PER_PAGE = 12;

export function BrowsePage({ mode }: BrowsePageProps) {
  const navigate = useNavigate();
  const { category: rawCategory } = useParams<{ category?: string }>();
  const [searchParams, setSearchParams] = useSearchParams();

  const activeCategory = mode === 'category' ? decodeCategoryParam(rawCategory) : 'All';
  const filters = useMemo(
    () => parseBrowseParams(searchParams.toString(), DEFAULT_SORT_BY_MODE[mode]),
    [searchParams, mode],
  );

  const currentPage = useMemo(() => {
    const rawPage = Number(searchParams.get('page') || '1');
    return Number.isInteger(rawPage) && rawPage >= 1 ? rawPage : 1;
  }, [searchParams]);

  const [serverCategories, setServerCategories] = useState<PublicCategoryItem[]>([]);
  const [videos, setVideos] = useState<PublicVideoItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [unlockedIds, setUnlockedIds] = useState<Set<string>>(() => readUnlockedIds());

  useEffect(() => {
    const syncUnlocked = () => setUnlockedIds(readUnlockedIds());
    window.addEventListener('storage', syncUnlocked);
    window.addEventListener('focus', syncUnlocked);
    return () => {
      window.removeEventListener('storage', syncUnlocked);
      window.removeEventListener('focus', syncUnlocked);
    };
  }, []);

  // Load real active public categories
  useEffect(() => {
    const controller = new AbortController();
    fetchPublicCategories(controller.signal)
      .then(setServerCategories)
      .catch(() => {});
    return () => controller.abort();
  }, [reloadNonce]);

  // Load real public catalog matching route + filters
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setErrorMsg(null);

    fetchPublicVideos(
      {
        q: filters.q || undefined,
        category: activeCategory !== 'All' ? activeCategory : undefined,
        quality: filters.quality,
        duration: filters.duration,
        sort: filters.sort,
        limit: FETCH_LIMIT,
      },
      controller.signal,
    )
      .then((res) => {
        setVideos(res.data);
        setUnlockedIds(readUnlockedIds());
        setLoading(false);
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        const msg = err instanceof Error ? err.message : 'Failed to load videos';
        setErrorMsg(msg);
        setVideos([]);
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

  const categoryTabs: CategoryTab[] = useMemo(() => {
    const tabs: CategoryTab[] = STREAM_DOCK_CATEGORIES.map((name) => ({
      slug: name,
      label: name,
    }));
    const existingLower = new Set(tabs.map((t) => t.slug.toLowerCase()));
    for (const c of serverCategories) {
      if (!existingLower.has(c.name.toLowerCase()) && !existingLower.has(c.slug.toLowerCase())) {
        tabs.push({ slug: c.name, label: c.name, count: c.count });
        existingLower.add(c.name.toLowerCase());
      }
    }
    if (
      activeCategory !== 'All' &&
      !tabs.some((tab) => tab.slug.toLowerCase() === activeCategory.toLowerCase())
    ) {
      tabs.push({ slug: activeCategory, label: activeCategory });
    }
    return tabs;
  }, [serverCategories, activeCategory]);

  const totalItems = videos.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / PER_PAGE));
  const safePage = Math.min(currentPage, totalPages);
  const startIndex = (safePage - 1) * PER_PAGE;
  const pageItems = videos.slice(startIndex, startIndex + PER_PAGE);

  const countText = loading
    ? 'Loading videos…'
    : totalItems > 0
      ? `${startIndex + 1}–${startIndex + pageItems.length} of ${totalItems} videos`
      : '0 videos';

  const sortLabelText =
    mode === 'trending' || filters.sort === 'popular' || activeCategory.toLowerCase() === 'popular'
      ? 'Sorted by trending'
      : mode === 'top-rated' || filters.sort === 'top'
        ? 'Sorted by top rated'
        : filters.quality === 'hd' || filters.quality === '4k'
          ? 'Filtered: HD & above'
          : 'Sorted by relevance';

  const handlePageSelect = (nextPage: number) => {
    if (nextPage < 1 || nextPage > totalPages || nextPage === safePage) return;
    const next = new URLSearchParams(searchParams);
    if (nextPage === 1) {
      next.delete('page');
    } else {
      next.set('page', String(nextPage));
    }
    setSearchParams(next);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleCategorySelect = (slug: string) => {
    const target = buildCategoryUrl(slug);
    const q = searchParams.get('q')?.trim();
    if (q) {
      navigate(`${target}?q=${encodeURIComponent(q)}`);
    } else {
      navigate(target);
    }
  };

  return (
    <div data-testid={`browse-page-${mode}`}>
      <CategoryStrip
        categories={categoryTabs}
        activeSlug={activeCategory}
        onSelect={handleCategorySelect}
        className="-mx-3 sm:-mx-4 -mt-3 sm:-mt-4 mb-3 sm:mb-4"
      />

      <div className="flex items-center justify-between mb-2.5">
        <p id="count" className="text-[11px] text-[var(--sd-text-subtle)]">
          {countText}
        </p>
        <p id="sortLabel" className="text-[11px] text-[var(--sd-text-subtle)] hidden sm:block">
          {sortLabelText}
        </p>
      </div>

      {errorMsg && (
        <div className="mb-3">
          <Alert variant="danger">
            <span className="flex items-center gap-2">
              <AlertIcon />
              <span>{errorMsg}</span>
            </span>
            <Button variant="secondary" size="sm" onClick={() => setReloadNonce((n) => n + 1)}>
              Retry
            </Button>
          </Alert>
        </div>
      )}

      {loading ? (
        <div
          id="grid"
          className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-x-3.5 gap-y-5"
        >
          {Array.from({ length: PER_PAGE }).map((_, i) => (
            <VideoCardSkeleton key={i} />
          ))}
        </div>
      ) : pageItems.length === 0 && !errorMsg ? (
        <div className="py-20 text-center">
          <p className="text-[var(--sd-text-muted)] text-sm font-semibold">No videos found</p>
          <p className="text-[var(--sd-text-subtle)] text-xs mt-1">
            Try a different search or category
          </p>
        </div>
      ) : (
        <>
          <div
            id="grid"
            className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-x-3.5 gap-y-5"
          >
            {pageItems.map((v) => (
              <VideoCard
                key={v.playbackId}
                item={{
                  playbackId: v.playbackId,
                  title: v.title,
                  thumbnailUrl: v.thumbnailUrl,
                  durationSec: v.durationSec,
                  durationLabel: v.durationLabel,
                  qualityLabel: v.maxQuality,
                  category: v.category,
                  viewsCount: v.views,
                  rating: v.rating,
                  timeAgo: v.timeAgoLabel || formatRelativeTime(v.createdAt),
                  channelName: v.channelName,
                  price: v.price,
                  paid: v.paid,
                  unlocked: unlockedIds.has(v.playbackId),
                }}
              />
            ))}
          </div>

          {totalPages > 1 && (
            <nav
              id="pagination"
              aria-label="Pagination"
              className="flex items-center justify-center gap-1.5 mt-6 mb-2"
            >
              <button
                type="button"
                disabled={safePage === 1}
                onClick={() => handlePageSelect(safePage - 1)}
                aria-label="Previous"
                className="min-w-[32px] h-8 px-2 rounded-[var(--sd-radius-lg)] text-xs font-semibold bg-[var(--sd-surface)] border border-[var(--sd-border)] text-[var(--sd-text-muted)] hover:bg-[var(--sd-surface-hover)] hover:text-[var(--sd-text)] disabled:opacity-30 disabled:cursor-not-allowed transition-colors cursor-pointer"
              >
                ‹
              </button>
              {Array.from({ length: totalPages }).map((_, idx) => {
                const pageNum = idx + 1;
                const isActive = pageNum === safePage;
                return (
                  <button
                    key={pageNum}
                    type="button"
                    data-page={pageNum}
                    onClick={() => handlePageSelect(pageNum)}
                    className={cn(
                      'min-w-[32px] h-8 px-2 rounded-[var(--sd-radius-lg)] text-xs font-semibold border transition-colors cursor-pointer',
                      isActive
                        ? 'bg-[var(--sd-accent)] text-[var(--sd-accent-text)] border-transparent'
                        : 'bg-[var(--sd-surface)] text-[var(--sd-text-muted)] border-[var(--sd-border)] hover:bg-[var(--sd-surface-hover)] hover:text-[var(--sd-text)]',
                    )}
                  >
                    {pageNum}
                  </button>
                );
              })}
              <button
                type="button"
                disabled={safePage === totalPages}
                onClick={() => handlePageSelect(safePage + 1)}
                aria-label="Next"
                className="min-w-[32px] h-8 px-2 rounded-[var(--sd-radius-lg)] text-xs font-semibold bg-[var(--sd-surface)] border border-[var(--sd-border)] text-[var(--sd-text-muted)] hover:bg-[var(--sd-surface-hover)] hover:text-[var(--sd-text)] disabled:opacity-30 disabled:cursor-not-allowed transition-colors cursor-pointer"
              >
                ›
              </button>
            </nav>
          )}
        </>
      )}
    </div>
  );
}

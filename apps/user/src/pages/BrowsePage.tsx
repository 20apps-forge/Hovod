import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { normalizeCategorySlug } from '@hovod/db/constants';
import {
  fetchPublicCategories,
  fetchPublicVideos,
  formatRelativeTime,
  type PublicCategoryItem,
  type PublicVideoItem,
} from '../lib/api.js';
import { usePortalAuth } from '../lib/auth.js';
import { cn } from '../lib/cn.js';
import {
  buildCategoryUrl,
  buildPageWindow,
  decodeCategoryParam,
  encodePageOffsetCursor,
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

  const { token } = usePortalAuth();
  const [serverCategories, setServerCategories] = useState<PublicCategoryItem[]>([]);
  const [videos, setVideos] = useState<PublicVideoItem[]>([]);
  const [totalItems, setTotalItems] = useState(0);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const cursorCacheRef = useRef<{ key: string; map: Map<number, string> }>({ key: '', map: new Map() });

  useEffect(() => {
    const handleFocusOrOnline = () => {
      if (errorMsg) {
        setReloadNonce((n) => n + 1);
      }
    };
    window.addEventListener('focus', handleFocusOrOnline);
    window.addEventListener('online', handleFocusOrOnline);
    return () => {
      window.removeEventListener('focus', handleFocusOrOnline);
      window.removeEventListener('online', handleFocusOrOnline);
    };
  }, [errorMsg]);

  // Load real active public categories
  useEffect(() => {
    const controller = new AbortController();
    fetchPublicCategories(controller.signal)
      .then(setServerCategories)
      .catch(() => {});
    return () => controller.abort();
  }, [reloadNonce]);

  // Load real public catalog page matching route + filters + page cursor
  useEffect(() => {
    const controller = new AbortController();
    const filterKey = JSON.stringify([
      mode,
      activeCategory,
      filters.q,
      filters.quality,
      filters.duration,
      filters.sort,
      token ?? '',
      reloadNonce,
    ]);
    if (cursorCacheRef.current.key !== filterKey) {
      cursorCacheRef.current = { key: filterKey, map: new Map() };
    }

    const requestCursor =
      currentPage <= 1
        ? undefined
        : cursorCacheRef.current.map.get(currentPage) ??
          encodePageOffsetCursor((currentPage - 1) * PER_PAGE);

    setLoading(true);
    setErrorMsg(null);

    fetchPublicVideos(
      {
        q: filters.q || undefined,
        category: activeCategory !== 'All' ? activeCategory : undefined,
        quality: filters.quality,
        duration: filters.duration,
        sort: filters.sort,
        limit: PER_PAGE,
        cursor: requestCursor,
      },
      controller.signal,
    )
      .then((res) => {
        if (res.pagination.nextCursor) {
          cursorCacheRef.current.map.set(currentPage + 1, res.pagination.nextCursor);
        }
        const computedTotal =
          typeof res.pagination.total === 'number'
            ? res.pagination.total
            : (currentPage - 1) * PER_PAGE + res.data.length + (res.pagination.hasMore ? 1 : 0);

        setVideos(res.data);
        setTotalItems(computedTotal);
        setLoading(false);

        const maxPage = Math.max(1, Math.ceil(computedTotal / PER_PAGE));
        if (currentPage > maxPage && res.data.length === 0) {
          const next = new URLSearchParams(searchParams);
          if (maxPage === 1) next.delete('page');
          else next.set('page', String(maxPage));
          setSearchParams(next, { replace: true });
        }
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        const msg = err instanceof Error ? err.message : 'Failed to load videos';
        setErrorMsg(msg);
        setVideos([]);
        setTotalItems(0);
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
    currentPage,
    token,
    reloadNonce,
    searchParams,
    setSearchParams,
  ]);

  const categoryTabs: CategoryTab[] = useMemo(() => {
    const tabs: CategoryTab[] = STREAM_DOCK_CATEGORIES.map((name) => ({
      slug: name,
      label: name,
    }));
    const existingNormalized = new Set(tabs.map((t) => normalizeCategorySlug(t.slug)));
    for (const c of serverCategories) {
      const normalized = normalizeCategorySlug(c.slug || c.name);
      if (!existingNormalized.has(normalized)) {
        tabs.push({ slug: c.name, label: c.name, count: c.count });
        existingNormalized.add(normalized);
      }
    }
    const normalizedActive = normalizeCategorySlug(activeCategory);
    if (activeCategory !== 'All' && !existingNormalized.has(normalizedActive)) {
      tabs.push({ slug: activeCategory, label: activeCategory });
    }
    return tabs;
  }, [serverCategories, activeCategory]);

  const totalPages = Math.max(1, Math.ceil(totalItems / PER_PAGE));
  const safePage = Math.min(currentPage, totalPages);
  const startIndex = (safePage - 1) * PER_PAGE;
  const pageItems = videos;
  const pageNumbers = useMemo(() => buildPageWindow(safePage, totalPages), [safePage, totalPages]);

  const countText = loading
    ? 'Loading videos…'
    : totalItems > 0 && pageItems.length > 0
      ? `${startIndex + 1}–${startIndex + pageItems.length} of ${totalItems} videos`
      : '0 videos';

  const lowerCategory = activeCategory.toLowerCase();

  const activeStripSlug = useMemo(() => {
    if (mode === 'category') return activeCategory;
    if (mode === 'trending' || (mode === 'all' && filters.sort === 'popular')) return 'Popular';
    if (mode === 'all' && filters.quality === '4k') return '4K';
    if (mode === 'all' && filters.duration === 'short') return 'Short';
    return 'All';
  }, [mode, activeCategory, filters.sort, filters.quality, filters.duration]);

  const sortLabelText = useMemo(() => {
    if (mode === 'trending' || filters.sort === 'popular' || lowerCategory === 'popular') {
      return 'Sorted by trending';
    }
    if (mode === 'top-rated' || filters.sort === 'top') {
      return 'Sorted by top rated';
    }
    if (filters.quality === '4k' || lowerCategory === '4k') {
      return 'Filtered: 4K Ultra HD';
    }
    if (filters.quality === 'hd') {
      return 'Filtered: HD & above';
    }
    if (filters.duration === 'short' || lowerCategory === 'short') {
      return 'Filtered: Short videos';
    }
    if (lowerCategory === 'free') {
      return 'Filtered: Free videos';
    }
    if (lowerCategory === 'paid') {
      return 'Filtered: Premium videos';
    }
    if (lowerCategory === 'featured') {
      return 'Filtered: Featured';
    }
    if (filters.q.trim()) {
      return 'Sorted by relevance';
    }
    return 'Sorted by newest';
  }, [mode, filters.sort, filters.quality, filters.duration, filters.q, lowerCategory]);

  const handlePageSelect = (nextPage: number) => {
    if (nextPage < 1 || nextPage > totalPages || nextPage === safePage) return;
    const next = new URLSearchParams(searchParams);
    if (nextPage === 1) {
      next.delete('page');
    } else {
      next.set('page', String(nextPage));
    }
    setSearchParams(next);
    document.getElementById('sd-main-scroll')?.scrollTo({ top: 0, behavior: 'smooth' });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleCategorySelect = (slug: string) => {
    if (slug.toLowerCase() === 'popular') {
      const q = searchParams.get('q')?.trim();
      navigate(q ? `/trending?q=${encodeURIComponent(q)}` : '/trending');
      return;
    }
    const target = buildCategoryUrl(slug);
    const q = searchParams.get('q')?.trim();
    if (q) {
      navigate(`${target}?q=${encodeURIComponent(q)}`);
    } else {
      navigate(target);
    }
  };

  const isTrendingActive =
    mode === 'trending' || filters.sort === 'popular' || lowerCategory === 'popular';
  const isTopActive = mode === 'top-rated' || filters.sort === 'top';
  const isHdActive =
    filters.quality === 'hd' || filters.quality === '4k' || lowerCategory === '4k';

  const handleMobileQuickToggle = (kind: 'trending' | 'top' | 'hd') => {
    const next = new URLSearchParams(searchParams);
    next.delete('page');
    if (kind === 'hd') {
      if (lowerCategory === '4k') {
        next.delete('quality');
        const qs = next.toString();
        navigate(qs ? `/?${qs}` : '/');
        return;
      }
      if (isHdActive) {
        next.delete('quality');
      } else {
        next.set('quality', 'hd');
      }
      setSearchParams(next);
      return;
    }

    const isTopLevelFeed =
      mode === 'all' ||
      mode === 'trending' ||
      mode === 'top-rated' ||
      lowerCategory === 'popular' ||
      lowerCategory === 'newest';

    const targetSort = kind === 'trending' ? 'popular' : 'top';
    const dedicatedRoute = kind === 'trending' ? '/trending' : '/top-rated';
    const currentlyActive = kind === 'trending' ? isTrendingActive : isTopActive;

    if (currentlyActive) {
      next.delete('sort');
      if (isTopLevelFeed) {
        const qs = next.toString();
        navigate(qs ? `/?${qs}` : '/');
        return;
      }
    } else if (isTopLevelFeed) {
      next.delete('sort');
      const qs = next.toString();
      navigate(qs ? `${dedicatedRoute}?${qs}` : dedicatedRoute);
      return;
    } else {
      next.set('sort', targetSort);
    }
    setSearchParams(next);
  };

  return (
    <div data-testid={`browse-page-${mode}`}>
      <CategoryStrip
        categories={categoryTabs}
        activeSlug={activeStripSlug}
        onSelect={handleCategorySelect}
        className="-mx-2.5 sm:-mx-3.5 lg:-mx-4 -mt-2.5 sm:-mt-3 lg:-mt-4 mb-2.5 sm:mb-3"
      />

      <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
        <p id="count" className="text-[11px] text-[var(--sd-text-subtle)] tabular-nums">
          {countText}
        </p>

        {/* Quick Filter Chips (< 768px) */}
        <div className="flex md:hidden items-center gap-1">
          <button
            type="button"
            onClick={() => handleMobileQuickToggle('trending')}
            className={cn(
              'h-6 px-2 rounded-[var(--sd-radius-sm)] border text-[10px] font-semibold tracking-wide whitespace-nowrap transition-colors cursor-pointer',
              isTrendingActive
                ? 'bg-[var(--sd-accent)] text-[var(--sd-accent-text)] border-transparent'
                : 'bg-[var(--sd-surface)] text-[var(--sd-text-muted)] border-[var(--sd-border)]',
            )}
          >
            Trending
          </button>
          <button
            type="button"
            onClick={() => handleMobileQuickToggle('top')}
            className={cn(
              'h-6 px-2 rounded-[var(--sd-radius-sm)] border text-[10px] font-semibold tracking-wide whitespace-nowrap transition-colors cursor-pointer',
              isTopActive
                ? 'bg-[var(--sd-accent)] text-[var(--sd-accent-text)] border-transparent'
                : 'bg-[var(--sd-surface)] text-[var(--sd-text-muted)] border-[var(--sd-border)]',
            )}
          >
            Top Rated
          </button>
          <button
            type="button"
            onClick={() => handleMobileQuickToggle('hd')}
            className={cn(
              'h-6 px-2 rounded-[var(--sd-radius-sm)] border text-[10px] font-semibold tracking-wide whitespace-nowrap transition-colors cursor-pointer',
              isHdActive
                ? 'bg-[var(--sd-accent)] text-[var(--sd-accent-text)] border-transparent'
                : 'bg-[var(--sd-surface)] text-[var(--sd-text-muted)] border-[var(--sd-border)]',
            )}
          >
            HD
          </button>
        </div>

        <p id="sortLabel" className="text-[11px] text-[var(--sd-text-subtle)] hidden md:block">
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
          className="grid grid-cols-2 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-6 gap-x-2.5 sm:gap-x-3 lg:gap-x-3.5 gap-y-3.5 sm:gap-y-4 lg:gap-y-5"
        >
          {Array.from({ length: PER_PAGE }).map((_, i) => (
            <VideoCardSkeleton key={i} />
          ))}
        </div>
      ) : pageItems.length === 0 && !errorMsg ? (
        <div className="py-16 sm:py-20 text-center">
          <p className="text-[var(--sd-text-muted)] text-sm font-semibold">No videos found</p>
          <p className="text-[var(--sd-text-subtle)] text-xs mt-1">
            Try a different search or category
          </p>
        </div>
      ) : (
        <>
          <div
            id="grid"
            className="grid grid-cols-2 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-6 gap-x-2.5 sm:gap-x-3 lg:gap-x-3.5 gap-y-3.5 sm:gap-y-4 lg:gap-y-5"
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
                  unlocked: Boolean(v.unlocked),
                }}
              />
            ))}
          </div>

          {totalPages > 1 && (
            <nav
              id="pagination"
              aria-label="Pagination"
              className="flex flex-wrap items-center justify-center gap-1.5 mt-5 sm:mt-6 mb-2 tabular-nums"
            >
              <button
                type="button"
                disabled={safePage === 1}
                onClick={() => handlePageSelect(safePage - 1)}
                aria-label="Previous"
                className="min-w-[34px] h-8 px-2 rounded-[var(--sd-radius-lg)] text-xs font-semibold bg-[var(--sd-surface)] border border-[var(--sd-border)] text-[var(--sd-text-muted)] hover:bg-[var(--sd-surface-hover)] hover:text-[var(--sd-text)] disabled:opacity-30 disabled:cursor-not-allowed transition-colors cursor-pointer"
              >
                ‹
              </button>
              {pageNumbers.map((pageNum) => {
                const isActive = pageNum === safePage;
                return (
                  <button
                    key={pageNum}
                    type="button"
                    data-page={pageNum}
                    onClick={() => handlePageSelect(pageNum)}
                    className={cn(
                      'min-w-[34px] h-8 px-2 rounded-[var(--sd-radius-lg)] text-xs font-semibold border transition-colors cursor-pointer',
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
                className="min-w-[34px] h-8 px-2 rounded-[var(--sd-radius-lg)] text-xs font-semibold bg-[var(--sd-surface)] border border-[var(--sd-border)] text-[var(--sd-text-muted)] hover:bg-[var(--sd-surface-hover)] hover:text-[var(--sd-text)] disabled:opacity-30 disabled:cursor-not-allowed transition-colors cursor-pointer"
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

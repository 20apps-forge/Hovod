export type SortMode = 'newest' | 'popular' | 'top';
export type QualityFilter = 'all' | '4k' | 'hd';
export type DurationFilter = 'all' | 'short' | 'medium' | 'long';

export interface BrowseFilterState {
  q: string;
  sort: SortMode;
  quality: QualityFilter;
  duration: DurationFilter;
}

export const USER_ROUTE_PATHS = {
  home: '/',
  trending: '/trending',
  topRated: '/top-rated',
  category: '/c/:category',
  search: '/search',
  watch: '/watch/:playbackId',
  library: '/library',
  history: '/history',
  watchLater: '/watch-later',
  liked: '/liked',
  settings: '/settings',
  about: '/about',
  press: '/press',
  terms: '/terms',
  privacy: '/privacy',
  contact: '/contact',
} as const;

export const BASE_CATEGORY_SLUGS = ['All', '4K', 'Short'] as const;

export function buildCategoryUrl(category: string): string {
  const trimmed = category.trim();
  if (!trimmed || trimmed.toLowerCase() === 'all') {
    return '/';
  }
  return `/c/${encodeURIComponent(trimmed)}`;
}

export function buildSearchUrl(filters: Partial<BrowseFilterState>): string {
  const params = new URLSearchParams();
  const q = filters.q?.trim();
  if (q) params.set('q', q);
  if (filters.sort && filters.sort !== 'newest') params.set('sort', filters.sort);
  if (filters.quality && filters.quality !== 'all') params.set('quality', filters.quality);
  if (filters.duration && filters.duration !== 'all') params.set('duration', filters.duration);
  const qs = params.toString();
  return qs ? `/search?${qs}` : '/search';
}

export function buildWatchUrl(playbackId: string): string {
  return `/watch/${encodeURIComponent(playbackId.trim())}`;
}

export function encodePageOffsetCursor(offset: number): string {
  const json = JSON.stringify({ o: Math.max(0, Math.floor(offset)) });
  return btoa(json).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function buildPageWindow(currentPage: number, totalPages: number, maxButtons = 7): number[] {
  if (totalPages <= maxButtons) {
    return Array.from({ length: totalPages }, (_, idx) => idx + 1);
  }
  const half = Math.floor(maxButtons / 2);
  let start = Math.max(1, currentPage - half);
  const end = Math.min(totalPages, start + maxButtons - 1);
  start = Math.max(1, end - maxButtons + 1);
  return Array.from({ length: end - start + 1 }, (_, idx) => start + idx);
}

export function parseBrowseParams(search: string, defaultSort: SortMode = 'newest'): BrowseFilterState {
  const params = new URLSearchParams(search);
  const rawSort = params.get('sort');
  const rawQuality = params.get('quality');
  const rawDuration = params.get('duration');

  const sort: SortMode =
    rawSort === 'popular' || rawSort === 'top' || rawSort === 'newest' ? rawSort : defaultSort;
  const quality: QualityFilter =
    rawQuality === '4k' || rawQuality === 'hd' ? rawQuality : 'all';
  const duration: DurationFilter =
    rawDuration === 'short' || rawDuration === 'medium' || rawDuration === 'long' ? rawDuration : 'all';

  return {
    q: params.get('q') ?? '',
    sort,
    quality,
    duration,
  };
}

export function decodeCategoryParam(rawCategory: string | undefined): string {
  if (!rawCategory) return 'All';
  try {
    return decodeURIComponent(rawCategory).trim() || 'All';
  } catch {
    return rawCategory.trim() || 'All';
  }
}

export function routeTitleForPath(pathname: string, search = ''): string {
  if (pathname === '/') return 'StreamDock';
  if (pathname === '/trending') return 'Trending — StreamDock';
  if (pathname === '/top-rated') return 'Top Rated — StreamDock';
  if (pathname === '/library') return 'Library — StreamDock';
  if (pathname === '/history') return 'History — StreamDock';
  if (pathname === '/watch-later') return 'Watch Later — StreamDock';
  if (pathname === '/liked') return 'Liked — StreamDock';
  if (pathname === '/settings') return 'Settings — StreamDock';
  if (pathname === '/about') return 'About — StreamDock';
  if (pathname === '/press') return 'Press — StreamDock';
  if (pathname === '/terms') return 'Terms of Service — StreamDock';
  if (pathname === '/privacy') return 'Privacy Policy — StreamDock';
  if (pathname === '/contact') return 'Contact — StreamDock';
  if (pathname === '/search') {
    const q = new URLSearchParams(search).get('q')?.trim();
    return q ? `${q} — Search — StreamDock` : 'Search — StreamDock';
  }
  if (pathname.startsWith('/c/')) {
    const cat = decodeCategoryParam(pathname.slice(3));
    return `${cat} — StreamDock`;
  }
  if (pathname.startsWith('/watch/')) {
    return 'Watch — StreamDock';
  }
  return 'Not Found — StreamDock';
}

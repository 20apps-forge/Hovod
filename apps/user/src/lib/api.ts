import type { DurationFilter, QualityFilter, SortMode } from './router.js';

export const REACTION_LIST = [
  { key: 'fire', symbol: '🔥', label: 'Fire' },
  { key: 'heart', symbol: '❤️', label: 'Love' },
  { key: 'laugh', symbol: '😂', label: 'Laugh' },
  { key: 'clap', symbol: '👏', label: 'Clap' },
  { key: 'mindblown', symbol: '🤯', label: 'Mindblown' },
  { key: 'sad', symbol: '😢', label: 'Sad' },
] as const;

export type ReactionKey = (typeof REACTION_LIST)[number]['key'];

export interface PublicVideoItem {
  playbackId: string;
  title: string;
  description: string | null;
  category: string | null;
  categorySlug: string | null;
  durationSec: number | null;
  durationLabel?: string | null;
  thumbnailUrl: string | null;
  createdAt: string;
  timeAgoLabel?: string | null;
  maxQuality: string | null;
  qualities: string[];
  views: number;
  rating?: number;
  price?: number;
  paid?: boolean;
  tags?: string[];
  reactionsCount: number;
  channelName: string | null;
}

export interface PublicCategoryItem {
  slug: string;
  name: string;
  count: number;
}

export interface PublicVideosResponse {
  data: PublicVideoItem[];
  pagination: {
    limit: number;
    total?: number;
    hasMore: boolean;
    nextCursor: string | null;
  };
}

export interface PlaybackDetail {
  assetId: string;
  playbackId: string;
  manifestUrl: string;
  thumbnailUrl: string | null;
  thumbnailVttUrl?: string;
  title: string;
  description: string | null;
  visibility?: string;
  category?: string | null;
  durationSec: number | null;
  durationLabel?: string | null;
  timeAgoLabel?: string | null;
  channelName?: string | null;
  qualityLabel?: string | null;
  views?: number;
  rating?: number;
  price?: number;
  paid?: boolean;
  tags?: string[];
  createdAt?: string;
  canEdit?: boolean;
  publicSettings?: {
    allowDownload: boolean;
    showTranscript: boolean;
    showChapters: boolean;
    showComments: boolean;
  };
  settings?: {
    primaryColor: string;
    theme: string;
    logoUrl: string | null;
  };
  ai?: {
    status: string;
    subtitlesUrl: string | null;
    chaptersUrl: string | null;
    transcriptUrl: string | null;
    language: string | null;
  } | null;
}

export interface ChapterItem {
  title: string;
  startTime: number;
  endTime: number;
}

export interface TranscriptSegment {
  id: number;
  start: number;
  end: number;
  text: string;
}

export interface TranscriptData {
  language: string;
  text: string;
  segments: TranscriptSegment[];
}

export interface CommentItem {
  id: string;
  authorName: string;
  emailHash: string;
  body: string;
  timestampSec: number | null;
  createdAt: string;
}

export interface CommentsListResponse {
  comments: CommentItem[];
  total: number;
}

export interface ReactionsResponse {
  counts: Record<string, number>;
  userReactions: string[];
}

export class ApiError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

const API_BASE = ((import.meta as { env?: { VITE_API_BASE_URL?: string } }).env?.VITE_API_BASE_URL || '')
  .trim()
  .replace(/\/+$/, '');

async function requestJson<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      credentials: 'include',
      ...options,
      headers,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
    throw new ApiError(
      offline
        ? 'You are offline. Reconnect and try again.'
        : 'Network request failed. Check your connection.',
      0,
      offline ? 'offline' : 'network_error',
    );
  }

  const body = (await res.json().catch(() => null)) as
    | { data?: T; error?: string; code?: string }
    | null;

  if (!res.ok) {
    throw new ApiError(body?.error || `Request failed (${res.status})`, res.status, body?.code);
  }

  if (body && 'data' in body && body.data !== undefined) {
    return body.data;
  }
  return body as T;
}

export async function fetchPublicCategories(signal?: AbortSignal): Promise<PublicCategoryItem[]> {
  return requestJson<PublicCategoryItem[]>('/v1/public/categories', { signal });
}

export async function fetchPublicVideos(
  params: {
    q?: string;
    category?: string;
    quality?: QualityFilter;
    duration?: DurationFilter;
    sort?: SortMode;
    limit?: number;
    cursor?: string | null;
  },
  signal?: AbortSignal,
): Promise<PublicVideosResponse> {
  const search = new URLSearchParams();
  if (params.q?.trim()) search.set('q', params.q.trim());
  if (params.category && params.category.toLowerCase() !== 'all') search.set('category', params.category);
  if (params.quality && params.quality !== 'all') search.set('quality', params.quality);
  if (params.duration && params.duration !== 'all') search.set('duration', params.duration);
  if (params.sort) search.set('sort', params.sort);
  if (params.limit) search.set('limit', String(params.limit));
  if (params.cursor) search.set('cursor', params.cursor);

  const qs = search.toString();
  const path = qs ? `/v1/public/videos?${qs}` : '/v1/public/videos';

  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, { credentials: 'include', signal });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
    throw new ApiError(
      offline
        ? 'You are offline. Reconnect and try again.'
        : 'Network request failed. Check your connection.',
      0,
      offline ? 'offline' : 'network_error',
    );
  }

  const body = (await res.json().catch(() => null)) as
    | (PublicVideosResponse & { error?: string; code?: string })
    | null;

  if (!res.ok) {
    throw new ApiError(body?.error || `Failed to load videos (${res.status})`, res.status, body?.code);
  }
  return {
    data: body?.data ?? [],
    pagination: body?.pagination ?? {
      limit: params.limit ?? 24,
      total: (body?.data ?? []).length,
      hasMore: false,
      nextCursor: null,
    },
  };
}

export async function fetchRelatedVideos(
  playbackId: string,
  limit = 8,
  signal?: AbortSignal,
): Promise<PublicVideoItem[]> {
  return requestJson<PublicVideoItem[]>(
    `/v1/public/videos/${encodeURIComponent(playbackId)}/related?limit=${limit}`,
    { signal },
  );
}

export async function fetchPlaybackDetail(
  playbackId: string,
  signal?: AbortSignal,
): Promise<PlaybackDetail> {
  return requestJson<PlaybackDetail>(`/v1/playback/${encodeURIComponent(playbackId)}`, { signal });
}

export async function fetchDownloadUrl(playbackId: string): Promise<string> {
  const data = await requestJson<{ downloadUrl: string }>(
    `/v1/playback/${encodeURIComponent(playbackId)}/download`,
  );
  return data.downloadUrl;
}

export async function fetchComments(
  playbackId: string,
  limit = 50,
  offset = 0,
  signal?: AbortSignal,
): Promise<CommentsListResponse> {
  return requestJson<CommentsListResponse>(
    `/v1/playback/${encodeURIComponent(playbackId)}/comments?limit=${limit}&offset=${offset}`,
    { signal },
  );
}

export async function postComment(
  playbackId: string,
  payload: { authorName: string; authorEmail: string; body: string; timestampSec?: number },
): Promise<CommentItem> {
  return requestJson<CommentItem>(`/v1/playback/${encodeURIComponent(playbackId)}/comments`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function fetchReactions(
  playbackId: string,
  sessionId?: string,
  signal?: AbortSignal,
): Promise<ReactionsResponse> {
  const qs = sessionId ? `?sessionId=${encodeURIComponent(sessionId)}` : '';
  return requestJson<ReactionsResponse>(
    `/v1/playback/${encodeURIComponent(playbackId)}/reactions${qs}`,
    { signal },
  );
}

export async function toggleReaction(
  playbackId: string,
  emoji: ReactionKey,
  sessionId: string,
): Promise<ReactionsResponse> {
  return requestJson<ReactionsResponse>(
    `/v1/playback/${encodeURIComponent(playbackId)}/reactions`,
    {
      method: 'POST',
      body: JSON.stringify({ emoji, sessionId }),
    },
  );
}

export async function fetchAuxiliaryJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, { signal });
  if (!res.ok) {
    throw new ApiError(`Failed to load resource (${res.status})`, res.status);
  }
  return (await res.json()) as T;
}

export function formatRelativeTime(isoString: string | null | undefined, nowMs = Date.now()): string {
  if (!isoString) return '';
  const ts = Date.parse(isoString);
  if (!Number.isFinite(ts)) return '';
  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return `${diffDay}d ago`;
  const diffMo = Math.floor(diffDay / 30);
  if (diffMo < 12) return `${diffMo}mo ago`;
  const diffYr = Math.floor(diffMo / 12);
  return `${diffYr}y ago`;
}

export function htmlToCleanText(input: string | null | undefined): string {
  if (!input) return '';
  return input
    .replace(/<\s*br\s*\/?>/gi, '\n')
    .replace(/<\/\s*(p|div|li|h[1-6])\s*>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

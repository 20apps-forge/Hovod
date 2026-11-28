import { z } from 'zod';
import {
  canonicalCategoryLabel,
  normalizeCategorySlug,
  slugifyCategoryName,
} from '@hovod/db';
import { decodeCursor, encodeCursor, type AssetCursor } from './asset.js';

export const PUBLIC_DEFAULT_LIMIT = 24;
export const PUBLIC_MAX_LIMIT = 60;
export const PUBLIC_RELATED_DEFAULT_LIMIT = 8;
export const PUBLIC_RELATED_MAX_LIMIT = 24;

export const PUBLIC_QUALITIES = ['all', '4k', 'hd', '1080p', '720p', '480p', '360p'] as const;
export type PublicQualityFilter = (typeof PUBLIC_QUALITIES)[number];

export const PUBLIC_DURATIONS = ['all', 'short', 'medium', 'long'] as const;
export type PublicDurationFilter = (typeof PUBLIC_DURATIONS)[number];

export const PUBLIC_SORTS = ['newest', 'popular', 'top'] as const;
export type PublicSort = (typeof PUBLIC_SORTS)[number];

const publicVideosQuerySchema = z.object({
  q: z.string().trim().max(255).optional(),
  category: z.string().trim().max(64).optional(),
  quality: z.enum(PUBLIC_QUALITIES).optional().default('all'),
  duration: z.enum(PUBLIC_DURATIONS).optional().default('all'),
  sort: z.enum(PUBLIC_SORTS).optional().default('newest'),
  limit: z.coerce.number().int().min(1).max(PUBLIC_MAX_LIMIT).optional().default(PUBLIC_DEFAULT_LIMIT),
  cursor: z.string().max(512).optional(),
});

const publicRelatedQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(PUBLIC_RELATED_MAX_LIMIT).optional().default(PUBLIC_RELATED_DEFAULT_LIMIT),
});

export type PublicVideosQuery = z.infer<typeof publicVideosQuerySchema>;

export function parsePublicVideosQuery(input: Record<string, unknown>): PublicVideosQuery {
  return publicVideosQuerySchema.parse(input);
}

export function parsePublicRelatedQuery(input: Record<string, unknown>): { limit: number } {
  return publicRelatedQuerySchema.parse(input);
}

export function qualityToMinHeight(quality: PublicQualityFilter): number | null {
  switch (quality) {
    case '4k': return 2160;
    case 'hd': return 720;
    case '1080p': return 1080;
    case '720p': return 720;
    case '480p': return 480;
    case '360p': return 360;
    default: return null;
  }
}

export function slugifyCategory(value: string): string {
  return slugifyCategoryName(value);
}

export { canonicalCategoryLabel, normalizeCategorySlug };

export function matchesDurationBucket(durationSec: number | null, filter: PublicDurationFilter): boolean {
  if (filter === 'all') return true;
  if (durationSec === null || !Number.isFinite(durationSec)) return false;
  if (filter === 'short') return durationSec <= 300;
  if (filter === 'medium') return durationSec > 300 && durationSec <= 1200;
  return durationSec > 1200;
}

export function formatMaxQualityLabel(maxHeight: number | null): string | null {
  if (!maxHeight || maxHeight <= 0) return null;
  if (maxHeight >= 2160) return '4K';
  if (maxHeight >= 1440) return '1440p';
  if (maxHeight >= 1080) return '1080p';
  if (maxHeight >= 720) return '720p';
  if (maxHeight >= 480) return '480p';
  return '360p';
}

export function encodeOffsetCursor(offset: number): string {
  return Buffer.from(JSON.stringify({ o: Math.max(0, Math.floor(offset)) }), 'utf8').toString('base64url');
}

export function decodeOffsetCursor(token: string): number | null {
  if (!token || token.length > 128) return null;
  try {
    const parsed = JSON.parse(Buffer.from(token, 'base64url').toString('utf8')) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const o = (parsed as { o?: unknown }).o;
    if (typeof o !== 'number' || !Number.isInteger(o) || o < 0) return null;
    return o;
  } catch {
    return null;
  }
}

export function parseKeysetCursor(token: string): AssetCursor | null {
  return decodeCursor(token);
}

export function makeKeysetCursor(createdAt: Date, id: string): string {
  return encodeCursor({ createdAt: createdAt.toISOString(), id });
}

export interface RelatedCandidate {
  id: string;
  title: string;
  category: string | null;
  views: number;
  createdAt: Date;
}

export function scoreRelatedCandidate(
  target: { title: string; category: string | null },
  candidate: RelatedCandidate,
): number {
  let score = 0;
  if (target.category && candidate.category) {
    if (normalizeCategorySlug(target.category) === normalizeCategorySlug(candidate.category)) {
      score += 100;
    }
  }
  const targetWords = new Set(
    target.title
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 3),
  );
  if (targetWords.size > 0) {
    const candidateWords = candidate.title
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 3);
    for (const word of candidateWords) {
      if (targetWords.has(word)) score += 10;
    }
  }
  return score;
}

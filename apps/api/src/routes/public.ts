import type { FastifyInstance } from 'fastify';
import { and, desc, eq, gt, gte, inArray, isNotNull, lt, lte, ne, or, sql } from 'drizzle-orm';
import { assets, organizations, playbackSessions, reactions, renditions, ASSET_STATUS, ASSET_VISIBILITY } from '@hovod/db';
import { db } from '../db.js';
import { AppError, NotFoundError } from '../middleware/error-handler.js';
import { getThumbnailUrl } from '../services/asset.js';
import {
  canonicalCategoryLabel,
  decodeOffsetCursor,
  encodeOffsetCursor,
  formatMaxQualityLabel,
  makeKeysetCursor,
  normalizeCategorySlug,
  parseKeysetCursor,
  parsePublicRelatedQuery,
  parsePublicVideosQuery,
  qualityToMinHeight,
  scoreRelatedCandidate,
} from '../services/public-catalog.js';
import { extractDemoCatalogMeta } from '../services/demo-catalog-seed.js';
import {
  loadManagedOrgIds,
  loadPurchasedAssetIds,
  loadVoteStatsMap,
  resolveAssetPricing,
  resolveAuthenticatedViewer,
  type AuthenticatedViewer,
} from '../services/monetization.js';

export interface PublicVideoItem {
  playbackId: string;
  title: string;
  description: string | null;
  category: string | null;
  categorySlug: string | null;
  durationSec: number | null;
  durationLabel: string | null;
  thumbnailUrl: string | null;
  createdAt: string;
  timeAgoLabel: string | null;
  maxQuality: string | null;
  qualities: string[];
  views: number;
  rating: number | null;
  likesCount: number;
  dislikesCount: number;
  totalVotes: number;
  priceCents: number;
  price: number;
  currency: string;
  paid: boolean;
  unlocked: boolean;
  tags: string[];
  reactionsCount: number;
  channelName: string | null;
}

export const PUBLIC_ASSET_COLUMNS = {
  id: assets.id,
  orgId: assets.orgId,
  status: assets.status,
  visibility: assets.visibility,
  category: assets.category,
  priceCents: assets.priceCents,
  currency: assets.currency,
  tags: assets.tags,
  title: assets.title,
  description: assets.description,
  playbackId: assets.playbackId,
  customThumbnailKey: assets.customThumbnailKey,
  durationSec: assets.durationSec,
  metadata: assets.metadata,
  createdAt: assets.createdAt,
};

export type PublicAssetRow = {
  id: string;
  orgId: string;
  status: string;
  visibility: string;
  category: string | null;
  priceCents?: number | null;
  currency?: string | null;
  tags?: unknown;
  title: string;
  description: string | null;
  playbackId: string;
  customThumbnailKey: string | null;
  durationSec: number | null;
  metadata?: unknown;
  createdAt: Date;
};

const HYDRATION_CHUNK_SIZE = 250;

function chunkArray<T>(items: T[], size: number): T[][] {
  if (items.length <= size) return items.length > 0 ? [items] : [];
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

export async function hydratePublicVideos(
  rows: PublicAssetRow[],
  viewer?: AuthenticatedViewer | null,
): Promise<PublicVideoItem[]> {
  if (rows.length === 0) return [];
  const allAssetIds = rows.map((r) => r.id);
  const assetChunks = chunkArray(allAssetIds, HYDRATION_CHUNK_SIZE);
  const orgChunks = chunkArray([...new Set(rows.map((r) => r.orgId))], HYDRATION_CHUNK_SIZE);

  const renditionsByAsset = new Map<string, Array<{ quality: string; height: number }>>();
  const viewsByAsset = new Map<string, number>();
  const reactionsByAsset = new Map<string, number>();
  const orgNameById = new Map<string, string>();

  const [voteStatsByAsset, purchasedAssetIds, managedOrgIds] = await Promise.all([
    loadVoteStatsMap(allAssetIds),
    loadPurchasedAssetIds(viewer?.userId, allAssetIds),
    loadManagedOrgIds(viewer ?? null, [...new Set(rows.map((r) => r.orgId))]),
    ...assetChunks.map(async (chunkIds) => {
      const [renditionRows, viewRows, reactionRows] = await Promise.all([
        db
          .select({
            assetId: renditions.assetId,
            quality: renditions.quality,
            height: renditions.height,
          })
          .from(renditions)
          .where(inArray(renditions.assetId, chunkIds)),
        db
          .select({
            assetId: playbackSessions.assetId,
            count: sql<number>`COUNT(*)`,
          })
          .from(playbackSessions)
          .where(
            and(
              inArray(playbackSessions.assetId, chunkIds),
              or(gte(playbackSessions.watchedSec, 1), gte(playbackSessions.maxPositionSec, 1))!,
            ),
          )
          .groupBy(playbackSessions.assetId),
        db
          .select({
            assetId: reactions.assetId,
            count: sql<number>`COUNT(*)`,
          })
          .from(reactions)
          .where(inArray(reactions.assetId, chunkIds))
          .groupBy(reactions.assetId),
      ]);

      for (const r of renditionRows) {
        const list = renditionsByAsset.get(r.assetId) ?? [];
        list.push({ quality: r.quality, height: r.height });
        renditionsByAsset.set(r.assetId, list);
      }
      for (const v of viewRows) {
        viewsByAsset.set(v.assetId, Number(v.count ?? 0));
      }
      for (const r of reactionRows) {
        reactionsByAsset.set(r.assetId, Number(r.count ?? 0));
      }
    }),
    ...orgChunks.map(async (chunkOrgIds) => {
      const orgRows = await db
        .select({ id: organizations.id, name: organizations.name })
        .from(organizations)
        .where(inArray(organizations.id, chunkOrgIds));
      for (const o of orgRows) {
        orgNameById.set(o.id, o.name);
      }
    }),
  ]);

  return rows.map((row) => {
    const meta = extractDemoCatalogMeta(row.metadata);
    const assetRends = (renditionsByAsset.get(row.id) ?? []).sort((a, b) => b.height - a.height);
    const maxHeight = assetRends[0]?.height ?? null;
    const categoryName = row.category?.trim() || null;
    const maxQuality = meta.qualityLabel || formatMaxQualityLabel(maxHeight);
    const baseViews = typeof meta.views === 'number' ? meta.views : 0;
    const liveViews = viewsByAsset.get(row.id) ?? 0;
    const pricing = resolveAssetPricing(row, meta);
    const voteStats = voteStatsByAsset.get(row.id);
    const unlocked = !pricing.paid || Boolean(viewer && (managedOrgIds.has(row.orgId) || purchasedAssetIds.has(row.id)));

    return {
      playbackId: row.playbackId,
      title: row.title,
      description: row.description ?? null,
      category: categoryName,
      categorySlug: categoryName ? normalizeCategorySlug(categoryName) : null,
      durationSec: row.durationSec,
      durationLabel: meta.durationLabel ?? null,
      thumbnailUrl:
        meta.externalThumbnailUrl ||
        getThumbnailUrl(row.id, row.status, row.customThumbnailKey),
      createdAt: row.createdAt.toISOString(),
      timeAgoLabel: meta.timeAgoLabel ?? null,
      maxQuality: maxQuality ?? 'HD',
      qualities: assetRends.map((r) => r.quality),
      views: baseViews + liveViews,
      rating: voteStats?.rating ?? null,
      likesCount: voteStats?.likesCount ?? 0,
      dislikesCount: voteStats?.dislikesCount ?? 0,
      totalVotes: voteStats?.totalVotes ?? 0,
      priceCents: pricing.priceCents,
      price: pricing.price,
      currency: pricing.currency,
      paid: pricing.paid,
      unlocked,
      tags: pricing.tags,
      reactionsCount: reactionsByAsset.get(row.id) ?? 0,
      channelName: meta.channelName || orgNameById.get(row.orgId) || 'StreamDock',
    };
  });
}

export async function publicRoutes(app: FastifyInstance) {
  /* GET /v1/public/categories — Active public categories & video counts */
  app.get('/v1/public/categories', async () => {
    const rows = await db
      .select({ category: assets.category, tags: assets.tags, metadata: assets.metadata })
      .from(assets)
      .where(
        and(
          eq(assets.status, ASSET_STATUS.READY),
          eq(assets.visibility, ASSET_VISIBILITY.PUBLIC),
        ),
      );

    const bySlug = new Map<string, { slug: string; name: string; count: number }>();
    const addCategory = (rawName: string | null | undefined) => {
      const name = rawName?.trim();
      if (!name) return;
      const slug = normalizeCategorySlug(name);
      if (!slug) return;
      const displayName = canonicalCategoryLabel(name);
      const existing = bySlug.get(slug);
      if (existing) {
        existing.count += 1;
      } else {
        bySlug.set(slug, { slug, name: displayName, count: 1 });
      }
    };

    for (const row of rows) {
      const meta = extractDemoCatalogMeta(row.metadata);
      const seen = new Set<string>();
      const sources: string[] = [];
      if (Array.isArray(row.tags) && row.tags.length > 0) {
        for (const tag of row.tags) {
          if (typeof tag === 'string') sources.push(tag);
        }
      } else if (Array.isArray(meta.tags) && meta.tags.length > 0) {
        sources.push(...meta.tags);
      }
      if (row.category) {
        sources.push(row.category);
      }
      for (const candidate of sources) {
        const slug = normalizeCategorySlug(candidate);
        if (slug && !seen.has(slug)) {
          seen.add(slug);
          addCategory(candidate);
        }
      }
    }

    const categories = Array.from(bySlug.values()).sort(
      (a, b) => b.count - a.count || a.name.localeCompare(b.name),
    );
    return { data: categories };
  });

  /* GET /v1/public/videos — Paginated public catalog with search & filters */
  app.get<{ Querystring: Record<string, unknown> }>('/v1/public/videos', async (request) => {
    const query = parsePublicVideosQuery(request.query);
    const viewer = await resolveAuthenticatedViewer(request);
    const conditions = [
      eq(assets.status, ASSET_STATUS.READY),
      eq(assets.visibility, ASSET_VISIBILITY.PUBLIC),
    ];

    if (query.duration === 'short') {
      conditions.push(isNotNull(assets.durationSec));
      conditions.push(lte(assets.durationSec, 300));
    } else if (query.duration === 'medium') {
      conditions.push(isNotNull(assets.durationSec));
      conditions.push(gt(assets.durationSec, 300));
      conditions.push(lte(assets.durationSec, 1200));
    } else if (query.duration === 'long') {
      conditions.push(isNotNull(assets.durationSec));
      conditions.push(gt(assets.durationSec, 1200));
    }

    const minHeight = qualityToMinHeight(query.quality);
    if (minHeight !== null) {
      const matchingRends = await db
        .select({ assetId: renditions.assetId })
        .from(renditions)
        .where(gte(renditions.height, minHeight));
      const allowedAssetIds = [...new Set(matchingRends.map((r) => r.assetId))];
      if (allowedAssetIds.length === 0) {
        return {
          data: [],
          pagination: { limit: query.limit, total: 0, hasMore: false, nextCursor: null },
        };
      }
      conditions.push(inArray(assets.id, allowedAssetIds));
    }

    const rawCategory = query.category?.trim() ?? '';
    const categorySlug = rawCategory && rawCategory.toLowerCase() !== 'all'
      ? normalizeCategorySlug(rawCategory)
      : '';
    const qNeedle = query.q?.trim().toLowerCase() ?? '';

    // Fast SQL keyset path (including page 1) when sorting newest without search or category filters
    if (query.sort === 'newest' && !categorySlug && !qNeedle) {
      const [countRow] = await db
        .select({ count: sql<number>`COUNT(*)` })
        .from(assets)
        .where(and(...conditions));
      const total = Number(countRow?.count ?? 0);

      if (!query.cursor) {
        const rows = await db
          .select(PUBLIC_ASSET_COLUMNS)
          .from(assets)
          .where(and(...conditions))
          .orderBy(desc(assets.createdAt), desc(assets.id))
          .limit(query.limit + 1);

        const hasMore = rows.length > query.limit;
        const page = hasMore ? rows.slice(0, query.limit) : rows;
        const last = page[page.length - 1];
        const hydrated = await hydratePublicVideos(page, viewer);

        return {
          data: hydrated,
          pagination: {
            limit: query.limit,
            total,
            hasMore,
            nextCursor: hasMore && last ? makeKeysetCursor(last.createdAt, last.id) : null,
          },
        };
      }

      const keysetCursor = parseKeysetCursor(query.cursor);
      if (keysetCursor) {
        const cursorDate = new Date(keysetCursor.createdAt);
        const pageConditions = [
          ...conditions,
          or(
            lt(assets.createdAt, cursorDate),
            and(eq(assets.createdAt, cursorDate), lt(assets.id, keysetCursor.id)),
          )!,
        ];
        const rows = await db
          .select(PUBLIC_ASSET_COLUMNS)
          .from(assets)
          .where(and(...pageConditions))
          .orderBy(desc(assets.createdAt), desc(assets.id))
          .limit(query.limit + 1);

        const hasMore = rows.length > query.limit;
        const page = hasMore ? rows.slice(0, query.limit) : rows;
        const last = page[page.length - 1];
        const hydrated = await hydratePublicVideos(page, viewer);

        return {
          data: hydrated,
          pagination: {
            limit: query.limit,
            total,
            hasMore,
            nextCursor: hasMore && last ? makeKeysetCursor(last.createdAt, last.id) : null,
          },
        };
      }

      const offsetCursor = decodeOffsetCursor(query.cursor);
      if (offsetCursor !== null) {
        const rows = await db
          .select(PUBLIC_ASSET_COLUMNS)
          .from(assets)
          .where(and(...conditions))
          .orderBy(desc(assets.createdAt), desc(assets.id))
          .limit(query.limit)
          .offset(offsetCursor);

        const hasMore = total > offsetCursor + rows.length;
        const last = rows[rows.length - 1];
        const hydrated = await hydratePublicVideos(rows, viewer);

        return {
          data: hydrated,
          pagination: {
            limit: query.limit,
            total,
            hasMore,
            nextCursor: hasMore && last ? makeKeysetCursor(last.createdAt, last.id) : null,
          },
        };
      }

      throw new AppError(400, 'Invalid cursor');
    }

    // Offset / full catalog filtering path (unbounded SQL selection so catalogs >500 videos remain searchable and paginated cleanly)
    let offset = 0;
    if (query.cursor) {
      const decoded = decodeOffsetCursor(query.cursor);
      if (decoded === null) throw new AppError(400, 'Invalid cursor');
      offset = decoded;
    }

    const candidateRows = await db
      .select(PUBLIC_ASSET_COLUMNS)
      .from(assets)
      .where(and(...conditions))
      .orderBy(desc(assets.createdAt), desc(assets.id));

    let hydrated = await hydratePublicVideos(candidateRows, viewer);

    if (qNeedle) {
      hydrated = hydrated.filter((v) => {
        const inTitle = v.title.toLowerCase().includes(qNeedle);
        const inDesc = (v.description ?? '').toLowerCase().includes(qNeedle);
        const inChannel = (v.channelName ?? '').toLowerCase().includes(qNeedle);
        const inCat = (v.category ?? '').toLowerCase().includes(qNeedle);
        const inTags = v.tags.some((t) => t.toLowerCase().includes(qNeedle));
        return inTitle || inDesc || inChannel || inCat || inTags;
      });
    }

    let effectiveSort = query.sort;
    if (categorySlug) {
      if (categorySlug === 'newest') {
        effectiveSort = 'newest';
      } else if (categorySlug === 'popular') {
        effectiveSort = 'popular';
      } else if (categorySlug === '4k') {
        hydrated = hydrated.filter((v) => v.maxQuality === '4K');
      } else if (categorySlug === 'short') {
        hydrated = hydrated.filter((v) => typeof v.durationSec === 'number' && v.durationSec <= 300);
      } else if (categorySlug === 'free') {
        hydrated = hydrated.filter((v) => !v.paid);
      } else if (categorySlug === 'paid') {
        hydrated = hydrated.filter((v) => v.paid);
      } else if (categorySlug === 'featured') {
        const taggedFeatured = hydrated.filter(
          (v) =>
            v.categorySlug === 'featured' ||
            v.tags.some((t) => normalizeCategorySlug(t) === 'featured'),
        );
        if (taggedFeatured.length > 0) {
          hydrated = taggedFeatured;
        } else {
          effectiveSort = 'top';
        }
      } else {
        hydrated = hydrated.filter(
          (v) =>
            v.categorySlug === categorySlug ||
            v.tags.some((t) => normalizeCategorySlug(t) === categorySlug),
        );
      }
    }

    if (effectiveSort === 'popular') {
      hydrated.sort(
        (a, b) =>
          b.views - a.views ||
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
      );
    } else if (effectiveSort === 'top') {
      hydrated.sort((a, b) => {
        const ratingA = a.rating ?? -1;
        const ratingB = b.rating ?? -1;
        return (
          ratingB - ratingA ||
          b.likesCount - a.likesCount ||
          b.reactionsCount * 5 + b.views - (a.reactionsCount * 5 + a.views) ||
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
        );
      });
    }

    const total = hydrated.length;
    const slice = hydrated.slice(offset, offset + query.limit);
    const hasMore = total > offset + query.limit;

    return {
      data: slice,
      pagination: {
        limit: query.limit,
        total,
        hasMore,
        nextCursor: hasMore ? encodeOffsetCursor(offset + query.limit) : null,
      },
    };
  });

  /* GET /v1/public/videos/:playbackId/related — Up to 24 related public videos */
  app.get<{ Params: { playbackId: string }; Querystring: Record<string, unknown> }>(
    '/v1/public/videos/:playbackId/related',
    async (request) => {
      const { playbackId } = request.params;
      const { limit } = parsePublicRelatedQuery(request.query);

      const [target] = await db
        .select({
          id: assets.id,
          title: assets.title,
          category: assets.category,
          visibility: assets.visibility,
        })
        .from(assets)
        .where(
          and(
            eq(assets.playbackId, playbackId),
            eq(assets.status, ASSET_STATUS.READY),
          ),
        )
        .limit(1);

      if (!target || target.visibility === ASSET_VISIBILITY.PRIVATE) {
        throw new NotFoundError('Playback not found');
      }

      const candidates = await db
        .select(PUBLIC_ASSET_COLUMNS)
        .from(assets)
        .where(
          and(
            eq(assets.status, ASSET_STATUS.READY),
            eq(assets.visibility, ASSET_VISIBILITY.PUBLIC),
            ne(assets.id, target.id),
          ),
        )
        .orderBy(desc(assets.createdAt), desc(assets.id))
        .limit(60);

      const viewer = await resolveAuthenticatedViewer(request);
      const hydrated = await hydratePublicVideos(candidates, viewer);
      const viewsByPlayback = new Map(hydrated.map((v) => [v.playbackId, v.views]));

      const ranked = [...candidates]
        .sort((a, b) => {
          const scoreA = scoreRelatedCandidate(target, {
            id: a.id,
            title: a.title,
            category: a.category,
            views: viewsByPlayback.get(a.playbackId) ?? 0,
            createdAt: a.createdAt,
          });
          const scoreB = scoreRelatedCandidate(target, {
            id: b.id,
            title: b.title,
            category: b.category,
            views: viewsByPlayback.get(b.playbackId) ?? 0,
            createdAt: b.createdAt,
          });
          if (scoreA !== scoreB) return scoreB - scoreA;
          const viewsDiff = (viewsByPlayback.get(b.playbackId) ?? 0) - (viewsByPlayback.get(a.playbackId) ?? 0);
          if (viewsDiff !== 0) return viewsDiff;
          return b.createdAt.getTime() - a.createdAt.getTime();
        })
        .slice(0, limit);

      const hydratedByPlayback = new Map(hydrated.map((v) => [v.playbackId, v]));
      return {
        data: ranked.map((r) => hydratedByPlayback.get(r.playbackId)!),
      };
    },
  );
}

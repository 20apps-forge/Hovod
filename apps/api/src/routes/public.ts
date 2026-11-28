import type { FastifyInstance } from 'fastify';
import { and, desc, eq, gt, gte, inArray, isNotNull, lt, lte, ne, or, sql } from 'drizzle-orm';
import { assets, organizations, playbackSessions, reactions, renditions, ASSET_STATUS, ASSET_VISIBILITY } from '@hovod/db';
import { db } from '../db.js';
import { AppError, NotFoundError } from '../middleware/error-handler.js';
import { getThumbnailUrl } from '../services/asset.js';
import {
  decodeOffsetCursor,
  encodeOffsetCursor,
  formatMaxQualityLabel,
  makeKeysetCursor,
  parseKeysetCursor,
  parsePublicRelatedQuery,
  parsePublicVideosQuery,
  qualityToMinHeight,
  scoreRelatedCandidate,
  slugifyCategory,
} from '../services/public-catalog.js';

import { extractDemoCatalogMeta } from '../services/demo-catalog-seed.js';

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
  rating: number;
  price: number;
  paid: boolean;
  tags: string[];
  reactionsCount: number;
  channelName: string | null;
}

const PUBLIC_ASSET_COLUMNS = {
  id: assets.id,
  orgId: assets.orgId,
  status: assets.status,
  visibility: assets.visibility,
  category: assets.category,
  title: assets.title,
  description: assets.description,
  playbackId: assets.playbackId,
  customThumbnailKey: assets.customThumbnailKey,
  durationSec: assets.durationSec,
  metadata: assets.metadata,
  createdAt: assets.createdAt,
};

type PublicAssetRow = {
  id: string;
  orgId: string;
  status: string;
  visibility: string;
  category: string | null;
  title: string;
  description: string | null;
  playbackId: string;
  customThumbnailKey: string | null;
  durationSec: number | null;
  metadata?: unknown;
  createdAt: Date;
};

async function hydratePublicVideos(rows: PublicAssetRow[]): Promise<PublicVideoItem[]> {
  if (rows.length === 0) return [];
  const assetIds = rows.map((r) => r.id);
  const orgIds = [...new Set(rows.map((r) => r.orgId))];

  const [renditionRows, viewRows, reactionRows, orgRows] = await Promise.all([
    db
      .select({
        assetId: renditions.assetId,
        quality: renditions.quality,
        height: renditions.height,
      })
      .from(renditions)
      .where(inArray(renditions.assetId, assetIds)),
    db
      .select({
        assetId: playbackSessions.assetId,
        count: sql<number>`COUNT(*)`,
      })
      .from(playbackSessions)
      .where(
        and(
          inArray(playbackSessions.assetId, assetIds),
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
      .where(inArray(reactions.assetId, assetIds))
      .groupBy(reactions.assetId),
    orgIds.length > 0
      ? db
          .select({ id: organizations.id, name: organizations.name })
          .from(organizations)
          .where(inArray(organizations.id, orgIds))
      : Promise.resolve([]),
  ]);

  const renditionsByAsset = new Map<string, Array<{ quality: string; height: number }>>();
  for (const r of renditionRows) {
    const list = renditionsByAsset.get(r.assetId) ?? [];
    list.push({ quality: r.quality, height: r.height });
    renditionsByAsset.set(r.assetId, list);
  }

  const viewsByAsset = new Map<string, number>();
  for (const v of viewRows) viewsByAsset.set(v.assetId, Number(v.count ?? 0));

  const reactionsByAsset = new Map<string, number>();
  for (const r of reactionRows) reactionsByAsset.set(r.assetId, Number(r.count ?? 0));

  const orgNameById = new Map<string, string>();
  for (const o of orgRows) orgNameById.set(o.id, o.name);

  return rows.map((row) => {
    const meta = extractDemoCatalogMeta(row.metadata);
    const assetRends = (renditionsByAsset.get(row.id) ?? []).sort((a, b) => b.height - a.height);
    const maxHeight = assetRends[0]?.height ?? null;
    const categoryName = row.category?.trim() || null;
    const computedQuality = formatMaxQualityLabel(maxHeight);
    const maxQuality =
      meta.qualityLabel ||
      (computedQuality === '1080p' || computedQuality === '1440p' || computedQuality === '720p'
        ? 'HD'
        : computedQuality);
    const baseViews = typeof meta.views === 'number' ? meta.views : 0;
    const liveViews = viewsByAsset.get(row.id) ?? 0;
    const price = typeof meta.price === 'number' && meta.price > 0 ? meta.price : 0;
    const rating = typeof meta.rating === 'number' ? meta.rating : 95;
    const tags = Array.isArray(meta.tags) && meta.tags.length > 0
      ? meta.tags
      : categoryName
        ? [categoryName]
        : [];

    return {
      playbackId: row.playbackId,
      title: row.title,
      description: row.description ?? null,
      category: categoryName,
      categorySlug: categoryName ? slugifyCategory(categoryName) : null,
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
      rating,
      price,
      paid: price > 0,
      tags,
      reactionsCount: reactionsByAsset.get(row.id) ?? 0,
      channelName: meta.channelName || orgNameById.get(row.orgId) || 'StreamDock',
    };
  });
}

export async function publicRoutes(app: FastifyInstance) {
  /* GET /v1/public/categories — Active public categories & video counts */
  app.get('/v1/public/categories', async () => {
    const rows = await db
      .select({ category: assets.category, metadata: assets.metadata })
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
      const slug = slugifyCategory(name);
      if (!slug) return;
      const existing = bySlug.get(slug);
      if (existing) {
        existing.count += 1;
      } else {
        bySlug.set(slug, { slug, name, count: 1 });
      }
    };

    for (const row of rows) {
      const meta = extractDemoCatalogMeta(row.metadata);
      if (Array.isArray(meta.tags) && meta.tags.length > 0) {
        const seen = new Set<string>();
        for (const tag of meta.tags) {
          const slug = slugifyCategory(tag);
          if (slug && !seen.has(slug)) {
            seen.add(slug);
            addCategory(tag);
          }
        }
      } else {
        addCategory(row.category);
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
      ? slugifyCategory(rawCategory)
      : '';
    const qNeedle = query.q?.trim().toLowerCase() ?? '';

    // Fast SQL keyset path when sorting newest without search or category filters
    if (query.sort === 'newest' && !categorySlug && !qNeedle) {
      if (query.cursor) {
        const cursor = parseKeysetCursor(query.cursor);
        if (cursor) {
          const cursorDate = new Date(cursor.createdAt);
          conditions.push(
            or(
              lt(assets.createdAt, cursorDate),
              and(eq(assets.createdAt, cursorDate), lt(assets.id, cursor.id)),
            )!,
          );
          const rows = await db
            .select(PUBLIC_ASSET_COLUMNS)
            .from(assets)
            .where(and(...conditions))
            .orderBy(desc(assets.createdAt), desc(assets.id))
            .limit(query.limit + 1);

          const hasMore = rows.length > query.limit;
          const page = hasMore ? rows.slice(0, query.limit) : rows;
          const last = page[page.length - 1];
          const hydrated = await hydratePublicVideos(page);

          return {
            data: hydrated,
            pagination: {
              limit: query.limit,
              total: hydrated.length,
              hasMore,
              nextCursor: hasMore && last ? makeKeysetCursor(last.createdAt, last.id) : null,
            },
          };
        }
      }
    }

    // Offset / full catalog filtering path (supports search across title/channel/tags, special categories Free/Paid/Popular/Newest/4K/Short, and numbered pagination)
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
      .orderBy(desc(assets.createdAt), desc(assets.id))
      .limit(500);

    let hydrated = await hydratePublicVideos(candidateRows);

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
      } else {
        hydrated = hydrated.filter(
          (v) =>
            v.categorySlug === categorySlug ||
            v.tags.some((t) => slugifyCategory(t) === categorySlug),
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
      hydrated.sort(
        (a, b) =>
          b.rating - a.rating ||
          b.reactionsCount * 5 + b.views - (a.reactionsCount * 5 + a.views) ||
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
      );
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

      const hydrated = await hydratePublicVideos(candidates);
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

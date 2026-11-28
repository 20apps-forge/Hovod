import type { FastifyInstance } from 'fastify';
import { and, desc, eq, gt, gte, inArray, isNotNull, like, lt, lte, ne, or, sql } from 'drizzle-orm';
import { assets, organizations, playbackSessions, reactions, renditions, ASSET_STATUS, ASSET_VISIBILITY } from '@hovod/db';
import { db } from '../db.js';
import { AppError, NotFoundError } from '../middleware/error-handler.js';
import { escapeLikePattern, getThumbnailUrl } from '../services/asset.js';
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

export interface PublicVideoItem {
  playbackId: string;
  title: string;
  description: string | null;
  category: string | null;
  categorySlug: string | null;
  durationSec: number | null;
  thumbnailUrl: string | null;
  createdAt: string;
  maxQuality: string | null;
  qualities: string[];
  views: number;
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
    const assetRends = (renditionsByAsset.get(row.id) ?? []).sort((a, b) => b.height - a.height);
    const maxHeight = assetRends[0]?.height ?? null;
    const categoryName = row.category?.trim() || null;
    return {
      playbackId: row.playbackId,
      title: row.title,
      description: row.description ?? null,
      category: categoryName,
      categorySlug: categoryName ? slugifyCategory(categoryName) : null,
      durationSec: row.durationSec,
      thumbnailUrl: getThumbnailUrl(row.id, row.status, row.customThumbnailKey),
      createdAt: row.createdAt.toISOString(),
      maxQuality: formatMaxQualityLabel(maxHeight),
      qualities: assetRends.map((r) => r.quality),
      views: viewsByAsset.get(row.id) ?? 0,
      reactionsCount: reactionsByAsset.get(row.id) ?? 0,
      channelName: orgNameById.get(row.orgId) ?? null,
    };
  });
}

export async function publicRoutes(app: FastifyInstance) {
  /* GET /v1/public/categories — Active public categories & video counts */
  app.get('/v1/public/categories', async () => {
    const rows = await db
      .select({ category: assets.category })
      .from(assets)
      .where(
        and(
          eq(assets.status, ASSET_STATUS.READY),
          eq(assets.visibility, ASSET_VISIBILITY.PUBLIC),
          isNotNull(assets.category),
        ),
      );

    const bySlug = new Map<string, { slug: string; name: string; count: number }>();
    for (const row of rows) {
      const name = row.category?.trim();
      if (!name) continue;
      const slug = slugifyCategory(name);
      if (!slug) continue;
      const existing = bySlug.get(slug);
      if (existing) {
        existing.count += 1;
      } else {
        bySlug.set(slug, { slug, name, count: 1 });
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

    if (query.q) {
      const pattern = `%${escapeLikePattern(query.q)}%`;
      conditions.push(
        or(
          like(assets.title, pattern),
          like(assets.description, pattern),
          like(assets.category, pattern),
        )!,
      );
    }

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
          pagination: { limit: query.limit, hasMore: false, nextCursor: null },
        };
      }
      conditions.push(inArray(assets.id, allowedAssetIds));
    }

    const categoryFilter = query.category && query.category.toLowerCase() !== 'all'
      ? slugifyCategory(query.category)
      : '';
    if (categoryFilter) {
      conditions.push(isNotNull(assets.category));
    }

    // Fast SQL keyset path when sorting newest without in-memory slug matching or popularity ranking
    if (query.sort === 'newest' && !categoryFilter) {
      if (query.cursor) {
        const cursor = parseKeysetCursor(query.cursor);
        if (!cursor) throw new AppError(400, 'Invalid cursor');
        const cursorDate = new Date(cursor.createdAt);
        conditions.push(
          or(
            lt(assets.createdAt, cursorDate),
            and(eq(assets.createdAt, cursorDate), lt(assets.id, cursor.id)),
          )!,
        );
      }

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
          hasMore,
          nextCursor: hasMore && last ? makeKeysetCursor(last.createdAt, last.id) : null,
        },
      };
    }

    // Filtered category slug or popularity/top ranking path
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

    const filteredRows = categoryFilter
      ? candidateRows.filter((r) => r.category && slugifyCategory(r.category) === categoryFilter)
      : candidateRows;

    const hydrated = await hydratePublicVideos(filteredRows);

    if (query.sort === 'popular') {
      hydrated.sort(
        (a, b) =>
          b.views - a.views ||
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
      );
    } else if (query.sort === 'top') {
      hydrated.sort(
        (a, b) =>
          b.reactionsCount * 5 + b.views - (a.reactionsCount * 5 + a.views) ||
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
      );
    }

    const slice = hydrated.slice(offset, offset + query.limit);
    const hasMore = hydrated.length > offset + query.limit;

    return {
      data: slice,
      pagination: {
        limit: query.limit,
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

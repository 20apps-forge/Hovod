import type { FastifyInstance } from 'fastify';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import {
  assets,
  videoPurchases,
  viewerLibraryItems,
  ASSET_STATUS,
  ASSET_VISIBILITY,
  VIEWER_LIBRARY_LISTS,
} from '@hovod/db';
import { db } from '../db.js';
import { AppError, NotFoundError } from '../middleware/error-handler.js';
import { upsertViewerLibraryEntry } from '../services/monetization.js';
import { hydratePublicVideos, PUBLIC_ASSET_COLUMNS } from './public.js';

const libraryQuerySchema = z.object({
  list: z.enum(VIEWER_LIBRARY_LISTS).optional().default('history'),
  limit: z.coerce.number().int().min(1).max(100).optional().default(50),
});

const putLibraryBodySchema = z.object({
  playbackId: z.string().trim().min(1).max(64),
  listType: z.enum(VIEWER_LIBRARY_LISTS),
  positionSec: z.number().finite().min(0).max(86_400).optional(),
});

const deleteLibraryQuerySchema = z.object({
  list: z.enum(VIEWER_LIBRARY_LISTS),
  playbackId: z.string().trim().min(1).max(64).optional(),
});

export async function viewerRoutes(app: FastifyInstance) {
  /* GET /v1/me/library — Account-synced History, Watch Later & Liked Videos */
  app.get<{ Querystring: Record<string, unknown> }>('/v1/me/library', async (request) => {
    if (!request.userId) {
      throw new AppError(401, 'Sign in required to access your library', 'auth_required');
    }
    const { list, limit } = libraryQuerySchema.parse(request.query);

    const rows = await db
      .select({
        assetId: viewerLibraryItems.assetId,
        playbackId: viewerLibraryItems.playbackId,
        positionSec: viewerLibraryItems.positionSec,
        updatedAt: viewerLibraryItems.updatedAt,
      })
      .from(viewerLibraryItems)
      .where(
        and(
          eq(viewerLibraryItems.userId, request.userId),
          eq(viewerLibraryItems.listType, list),
        ),
      )
      .orderBy(desc(viewerLibraryItems.updatedAt), desc(viewerLibraryItems.id))
      .limit(limit);

    if (rows.length === 0) {
      return { data: [] };
    }

    const assetIds = [...new Set(rows.map((r) => r.assetId))];
    const assetRows = await db
      .select(PUBLIC_ASSET_COLUMNS)
      .from(assets)
      .where(and(inArray(assets.id, assetIds), eq(assets.status, ASSET_STATUS.READY)));

    const visibleRows = assetRows.filter(
      (a) => a.visibility !== ASSET_VISIBILITY.PRIVATE || a.orgId === request.orgId,
    );

    const hydrated = await hydratePublicVideos(visibleRows, {
      userId: request.userId,
      orgId: request.orgId ?? '',
    });
    const byPlayback = new Map(hydrated.map((v) => [v.playbackId, v]));

    const ordered = rows
      .map((entry) => {
        const video = byPlayback.get(entry.playbackId);
        if (!video) return null;
        return {
          ...video,
          savedAt: entry.updatedAt.toISOString(),
          positionSec: entry.positionSec,
        };
      })
      .filter((v): v is NonNullable<typeof v> => v !== null);

    return { data: ordered };
  });

  /* PUT /v1/me/library — Add or touch an entry in History, Watch Later, or Liked Videos */
  app.put<{ Body: unknown }>('/v1/me/library', async (request) => {
    if (!request.userId) {
      throw new AppError(401, 'Sign in required to save to your library', 'auth_required');
    }
    const body = putLibraryBodySchema.parse(request.body);

    const [asset] = await db
      .select({
        id: assets.id,
        orgId: assets.orgId,
        playbackId: assets.playbackId,
        visibility: assets.visibility,
      })
      .from(assets)
      .where(and(eq(assets.playbackId, body.playbackId), eq(assets.status, ASSET_STATUS.READY)))
      .limit(1);

    if (!asset || (asset.visibility === ASSET_VISIBILITY.PRIVATE && asset.orgId !== request.orgId)) {
      throw new NotFoundError('Playback not found');
    }

    await upsertViewerLibraryEntry({
      userId: request.userId,
      assetId: asset.id,
      playbackId: asset.playbackId,
      listType: body.listType,
      positionSec: body.positionSec,
    });

    return {
      data: {
        saved: true,
        listType: body.listType,
        playbackId: asset.playbackId,
      },
    };
  });

  /* DELETE /v1/me/library — Remove one item or clear an entire library list */
  app.delete<{ Querystring: Record<string, unknown> }>('/v1/me/library', async (request) => {
    if (!request.userId) {
      throw new AppError(401, 'Sign in required to modify your library', 'auth_required');
    }
    const { list, playbackId } = deleteLibraryQuerySchema.parse(request.query);

    if (playbackId) {
      await db
        .delete(viewerLibraryItems)
        .where(
          and(
            eq(viewerLibraryItems.userId, request.userId),
            eq(viewerLibraryItems.listType, list),
            eq(viewerLibraryItems.playbackId, playbackId),
          ),
        );
    } else {
      await db
        .delete(viewerLibraryItems)
        .where(
          and(
            eq(viewerLibraryItems.userId, request.userId),
            eq(viewerLibraryItems.listType, list),
          ),
        );
    }

    return {
      data: {
        cleared: true,
        listType: list,
        playbackId: playbackId ?? null,
      },
    };
  });

  /* GET /v1/me/purchases — List paid video purchases owned by signed-in user */
  app.get('/v1/me/purchases', async (request) => {
    if (!request.userId) {
      throw new AppError(401, 'Sign in required to list purchases', 'auth_required');
    }

    const rows = await db
      .select({
        id: videoPurchases.id,
        assetId: videoPurchases.assetId,
        playbackId: videoPurchases.playbackId,
        amountCents: videoPurchases.amountCents,
        currency: videoPurchases.currency,
        status: videoPurchases.status,
        createdAt: videoPurchases.createdAt,
      })
      .from(videoPurchases)
      .where(and(eq(videoPurchases.userId, request.userId), eq(videoPurchases.status, 'paid')))
      .orderBy(desc(videoPurchases.updatedAt), desc(videoPurchases.id));

    return {
      data: rows.map((r) => ({
        ...r,
        createdAt: r.createdAt.toISOString(),
      })),
    };
  });
}

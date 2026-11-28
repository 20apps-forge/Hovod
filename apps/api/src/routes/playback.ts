import type { FastifyInstance, FastifyRequest } from 'fastify';
import { and, desc, eq, gte, isNull, or, sql } from 'drizzle-orm';
import { GetObjectCommand } from '@aws-sdk/client-s3';
import { assets, aiJobs, organizations, playbackSessions, renditions, settings, ASSET_STATUS, ASSET_VISIBILITY, S3_PATHS, DEFAULT_SETTINGS } from '@hovod/db';
import { db } from '../db.js';
import { env } from '../env.js';
import { s3PublicClient, getPresignedUrl } from '../s3.js';
import { AppError, NotFoundError } from '../middleware/error-handler.js';
import { findAssetOrFail, getPlaybackUrls, getThumbnailUrl } from '../services/asset.js';
import { verifyJwt } from '../services/cloud.js';
import { readSessionCookie } from '../services/auth-session.js';
import { extractDemoCatalogMeta } from '../services/demo-catalog-seed.js';
import { formatMaxQualityLabel } from '../services/public-catalog.js';

export function resolveViewerCanEditAsset(request: FastifyRequest, assetOrgId: string): boolean {
  const bearer = request.headers.authorization?.startsWith('Bearer ')
    ? request.headers.authorization.slice(7)
    : undefined;
  const token = bearer || readSessionCookie(request.headers.cookie);
  if (!token) return false;
  try {
    const payload = verifyJwt(token, env.JWT_SECRET);
    return assetOrgId === payload.org;
  } catch {
    return false;
  }
}

export async function playbackRoutes(app: FastifyInstance) {
  /* Get playback info for an asset */
  app.get<{ Params: { id: string } }>('/v1/assets/:id/playback', async (request) => {
    // Org-scoped: without it any authenticated tenant could resolve another
    // tenant's playback id from a guessed asset id.
    const asset = await findAssetOrFail(request.params.id, request.orgId);
    return { data: getPlaybackUrls(asset.id, asset.playbackId) };
  });

  /* Public playback endpoint */
  app.get<{ Params: { playbackId: string } }>('/v1/playback/:playbackId', async (request) => {
    const { playbackId } = request.params;
    const [asset] = await db
      .select()
      .from(assets)
      .where(and(eq(assets.playbackId, playbackId), eq(assets.status, ASSET_STATUS.READY)))
      .limit(1);

    if (!asset) throw new NotFoundError('Playback not found');

    const canEdit = resolveViewerCanEditAsset(request, asset.orgId);
    if (asset.visibility === ASSET_VISIBILITY.PRIVATE && !canEdit) {
      throw new NotFoundError('Playback not found');
    }

    // Views are counted exclusively from the player's own `view_start` event
    // (a metadata fetch is not a view — counting it here doubled every number).

    const playbackUrls = getPlaybackUrls(asset.id, asset.playbackId);
    const demoMeta = extractDemoCatalogMeta(asset.metadata);

    const [aiJob, renditionRows, viewRows, orgRows] = await Promise.all([
      db
        .select()
        .from(aiJobs)
        .where(eq(aiJobs.assetId, asset.id))
        .orderBy(desc(aiJobs.createdAt))
        .limit(1),
      db
        .select({ height: renditions.height, quality: renditions.quality })
        .from(renditions)
        .where(eq(renditions.assetId, asset.id)),
      db
        .select({ count: sql<number>`COUNT(*)` })
        .from(playbackSessions)
        .where(
          and(
            eq(playbackSessions.assetId, asset.id),
            or(gte(playbackSessions.watchedSec, 1), gte(playbackSessions.maxPositionSec, 1))!,
          ),
        ),
      asset.orgId
        ? db
            .select({ name: organizations.name })
            .from(organizations)
            .where(eq(organizations.id, asset.orgId))
            .limit(1)
        : Promise.resolve([]),
    ]);

    const latestAiJob = aiJob[0];
    const maxHeight = renditionRows.sort((a, b) => b.height - a.height)[0]?.height ?? null;
    const computedQuality = formatMaxQualityLabel(maxHeight);
    const qualityLabel =
      demoMeta.qualityLabel ||
      (computedQuality === '1080p' || computedQuality === '1440p' || computedQuality === '720p'
        ? 'HD'
        : computedQuality) ||
      'HD';
    const liveViews = Number(viewRows[0]?.count ?? 0);
    const views = (typeof demoMeta.views === 'number' ? demoMeta.views : 0) + liveViews;
    const rating = typeof demoMeta.rating === 'number' ? demoMeta.rating : 95;
    const price = typeof demoMeta.price === 'number' && demoMeta.price > 0 ? demoMeta.price : 0;
    const tags = Array.isArray(demoMeta.tags) && demoMeta.tags.length > 0
      ? demoMeta.tags
      : asset.category
        ? [asset.category]
        : [];
    const channelName = demoMeta.channelName || orgRows[0]?.name || 'StreamDock';

    const baseUrl = `${env.S3_PUBLIC_BASE_URL}/${S3_PATHS.PLAYBACK_PREFIX}/${asset.id}`;

    // Resolve org settings (or fall back to global/null-org settings)
    const settingsCondition = asset.orgId ? eq(settings.orgId, asset.orgId) : isNull(settings.orgId);
    const [settingsRow] = await db.select().from(settings).where(settingsCondition).limit(1);

    const defaultPublicSettings = { allowDownload: false, showTranscript: true, showChapters: true, showComments: true };
    const publicSettings = (asset.publicSettings as Record<string, unknown> | null)
      ? { ...defaultPublicSettings, ...(asset.publicSettings as Record<string, boolean>) }
      : defaultPublicSettings;

    return {
      data: {
        ...playbackUrls,
        manifestUrl: demoMeta.externalStreamUrl || playbackUrls.manifestUrl,
        thumbnailUrl:
          demoMeta.externalThumbnailUrl ||
          getThumbnailUrl(asset.id, asset.status, asset.customThumbnailKey),
        title: asset.title,
        description: asset.description ?? null,
        visibility: asset.visibility,
        category: asset.category ?? null,
        durationSec: asset.durationSec,
        durationLabel: demoMeta.durationLabel ?? null,
        timeAgoLabel: demoMeta.timeAgoLabel ?? null,
        channelName,
        qualityLabel,
        views,
        rating,
        price,
        paid: price > 0,
        tags,
        createdAt: asset.createdAt.toISOString(),
        canEdit,
        publicSettings,
        settings: {
          primaryColor: settingsRow?.primaryColor ?? DEFAULT_SETTINGS.PRIMARY_COLOR,
          theme: settingsRow?.theme ?? DEFAULT_SETTINGS.THEME,
          logoUrl: settingsRow?.logoKey ? `${env.S3_PUBLIC_BASE_URL}/${settingsRow.logoKey}` : null,
        },
        ai: latestAiJob && latestAiJob.status !== 'skipped' ? {
          status: latestAiJob.status,
          subtitlesUrl: latestAiJob.subtitlesPath ? `${baseUrl}/${S3_PATHS.AI_SUBTITLES}` : null,
          chaptersUrl: latestAiJob.chaptersPath ? `${baseUrl}/${S3_PATHS.AI_CHAPTERS}` : null,
          transcriptUrl: latestAiJob.transcriptPath ? `${baseUrl}/${S3_PATHS.AI_TRANSCRIPT}` : null,
          language: latestAiJob.language,
        } : null,
      },
    };
  });

  /* Public download endpoint */
  app.get<{ Params: { playbackId: string } }>('/v1/playback/:playbackId/download', async (request) => {
    const { playbackId } = request.params;
    const [asset] = await db
      .select()
      .from(assets)
      .where(and(eq(assets.playbackId, playbackId), eq(assets.status, ASSET_STATUS.READY)))
      .limit(1);

    if (!asset) throw new NotFoundError('Playback not found');

    const canEdit = resolveViewerCanEditAsset(request, asset.orgId);
    if (asset.visibility === ASSET_VISIBILITY.PRIVATE && !canEdit) {
      throw new NotFoundError('Playback not found');
    }

    const ps = asset.publicSettings as Record<string, boolean> | null;
    if (!ps?.allowDownload) throw new AppError(403, 'Download is not enabled for this video');

    const demoMeta = extractDemoCatalogMeta(asset.metadata);
    if (demoMeta.externalStreamUrl) {
      return { data: { downloadUrl: demoMeta.externalStreamUrl } };
    }

    if (!asset.sourceKey) throw new NotFoundError('No source file available');

    const command = new GetObjectCommand({
      Bucket: env.S3_BUCKET,
      Key: asset.sourceKey,
      ResponseContentDisposition: `attachment; filename="${encodeURIComponent(asset.title)}.mp4"`,
    });

    const downloadUrl = await getPresignedUrl(s3PublicClient, command, { expiresIn: 3600 });
    return { data: { downloadUrl } };
  });
}

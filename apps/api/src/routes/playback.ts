import type { FastifyInstance, FastifyRequest } from 'fastify';
import { and, desc, eq, gte, isNull, or, sql } from 'drizzle-orm';
import { GetObjectCommand, HeadObjectCommand } from '@aws-sdk/client-s3';
import { nanoid } from 'nanoid';
import { z } from 'zod';
import {
  assets,
  aiJobs,
  organizations,
  playbackSessions,
  renditions,
  settings,
  videoVotes,
  viewerLibraryItems,
  ASSET_STATUS,
  ASSET_VISIBILITY,
  S3_PATHS,
  DEFAULT_SETTINGS,
  ID_LENGTH,
  VIDEO_VOTES,
} from '@hovod/db';
import { db } from '../db.js';
import { env } from '../env.js';
import { s3Client, s3PublicClient, getPresignedUrl } from '../s3.js';
import { AppError, NotFoundError } from '../middleware/error-handler.js';
import { findAssetOrFail, getPlaybackUrls, getThumbnailUrl } from '../services/asset.js';
import { extractDemoCatalogMeta } from '../services/demo-catalog-seed.js';
import { formatMaxQualityLabel } from '../services/public-catalog.js';
import { getStripe } from '../services/billing.js';
import {
  createVideoCheckoutSession,
  fulfillVideoPurchaseFromStripeSession,
  hasPaidVideoEntitlement,
  isAssetStudioManager,
  loadSingleAssetVoteStats,
  resolveAssetPricing,
  resolveAuthenticatedViewer,
  upsertViewerLibraryEntry,
  voterKeyFor,
} from '../services/monetization.js';

export function buildPublicDownloadCandidateKeys(assetId: string, sourceKey: string | null | undefined): string[] {
  const keys = [`${S3_PATHS.PLAYBACK_PREFIX}/${assetId}/download.mp4`];
  if (sourceKey && sourceKey !== keys[0]) {
    keys.push(sourceKey);
  }
  return keys;
}

export async function resolveViewerCanEditAsset(
  request: FastifyRequest,
  assetOrgId: string,
): Promise<boolean> {
  const viewer = await resolveAuthenticatedViewer(request);
  return isAssetStudioManager(viewer, assetOrgId);
}

const voteBodySchema = z.object({
  vote: z.enum(VIDEO_VOTES).nullable(),
  sessionId: z.string().trim().min(1).max(64).optional(),
});

const checkoutSyncBodySchema = z.object({
  sessionId: z.string().trim().min(1).max(255),
});

export async function playbackRoutes(app: FastifyInstance) {
  /* Get playback info for an asset */
  app.get<{ Params: { id: string } }>('/v1/assets/:id/playback', async (request) => {
    const asset = await findAssetOrFail(request.params.id, request.orgId);
    return { data: getPlaybackUrls(asset.id, asset.playbackId) };
  });

  /* Public playback endpoint (server-gated paywall + real DB ratings) */
  app.get<{ Params: { playbackId: string }; Querystring: { sessionId?: string } }>(
    '/v1/playback/:playbackId',
    async (request) => {
      const { playbackId } = request.params;
      const sessionId = typeof request.query?.sessionId === 'string' ? request.query.sessionId : undefined;

      const [asset] = await db
        .select()
        .from(assets)
        .where(and(eq(assets.playbackId, playbackId), eq(assets.status, ASSET_STATUS.READY)))
        .limit(1);

      if (!asset) throw new NotFoundError('Playback not found');

      const viewer = await resolveAuthenticatedViewer(request);
      const canEdit = await isAssetStudioManager(viewer, asset.orgId);
      if (asset.visibility === ASSET_VISIBILITY.PRIVATE && (!viewer || viewer.orgId !== asset.orgId)) {
        throw new NotFoundError('Playback not found');
      }

      const playbackUrls = getPlaybackUrls(asset.id, asset.playbackId);
      const demoMeta = extractDemoCatalogMeta(asset.metadata);
      const pricing = resolveAssetPricing(asset, demoMeta);
      const unlocked = await hasPaidVideoEntitlement({
        assetId: asset.id,
        assetOrgId: asset.orgId,
        priceCents: pricing.priceCents,
        viewer,
      });
      const paymentRequired = pricing.paid && !unlocked;
      const voterKey = voterKeyFor(viewer?.userId, sessionId);

      const [aiJob, renditionRows, viewRows, orgRows, voteStats, viewerVoteRows] = await Promise.all([
        paymentRequired
          ? Promise.resolve([])
          : db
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
        loadSingleAssetVoteStats(asset.id),
        voterKey
          ? db
              .select({ vote: videoVotes.vote })
              .from(videoVotes)
              .where(and(eq(videoVotes.assetId, asset.id), eq(videoVotes.voterKey, voterKey)))
              .limit(1)
          : Promise.resolve([]),
      ]);

      const latestAiJob = aiJob[0];
      const maxHeight = renditionRows.sort((a, b) => b.height - a.height)[0]?.height ?? null;
      const qualityLabel = demoMeta.qualityLabel || formatMaxQualityLabel(maxHeight) || 'HD';
      const liveViews = Number(viewRows[0]?.count ?? 0);
      const views = (typeof demoMeta.views === 'number' ? demoMeta.views : 0) + liveViews;
      const channelName = demoMeta.channelName || orgRows[0]?.name || 'StreamDock';
      const baseUrl = `${env.S3_PUBLIC_BASE_URL}/${S3_PATHS.PLAYBACK_PREFIX}/${asset.id}`;

      const settingsCondition = asset.orgId ? eq(settings.orgId, asset.orgId) : isNull(settings.orgId);
      const [settingsRow] = await db.select().from(settings).where(settingsCondition).limit(1);

      const defaultPublicSettings = { allowDownload: false, showTranscript: true, showChapters: true, showComments: true };
      const publicSettings = (asset.publicSettings as Record<string, unknown> | null)
        ? { ...defaultPublicSettings, ...(asset.publicSettings as Record<string, boolean>) }
        : defaultPublicSettings;

      return {
        data: {
          ...playbackUrls,
          manifestUrl: paymentRequired ? null : (demoMeta.externalStreamUrl || playbackUrls.manifestUrl),
          thumbnailVttUrl: paymentRequired ? null : playbackUrls.thumbnailVttUrl,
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
          rating: voteStats.rating,
          likesCount: voteStats.likesCount,
          dislikesCount: voteStats.dislikesCount,
          totalVotes: voteStats.totalVotes,
          viewerVote: (viewerVoteRows[0]?.vote as 'like' | 'dislike' | undefined) ?? null,
          price: pricing.price,
          priceCents: pricing.priceCents,
          currency: pricing.currency,
          paid: pricing.paid,
          unlocked,
          paymentRequired,
          tags: pricing.tags,
          createdAt: asset.createdAt.toISOString(),
          canEdit,
          publicSettings,
          settings: {
            primaryColor: settingsRow?.primaryColor ?? DEFAULT_SETTINGS.PRIMARY_COLOR,
            theme: settingsRow?.theme ?? DEFAULT_SETTINGS.THEME,
            logoUrl: settingsRow?.logoKey ? `${env.S3_PUBLIC_BASE_URL}/${settingsRow.logoKey}` : null,
          },
          ai: !paymentRequired && latestAiJob && latestAiJob.status !== 'skipped'
            ? {
                status: latestAiJob.status,
                subtitlesUrl: latestAiJob.subtitlesPath ? `${baseUrl}/${S3_PATHS.AI_SUBTITLES}` : null,
                chaptersUrl: latestAiJob.chaptersPath ? `${baseUrl}/${S3_PATHS.AI_CHAPTERS}` : null,
                transcriptUrl: latestAiJob.transcriptPath ? `${baseUrl}/${S3_PATHS.AI_TRANSCRIPT}` : null,
                language: latestAiJob.language,
              }
            : null,
        },
      };
    },
  );

  /* POST /v1/playback/:playbackId/vote — Toggle like/dislike in DB (+ sync liked library when signed in) */
  app.post<{ Params: { playbackId: string }; Body: unknown }>(
    '/v1/playback/:playbackId/vote',
    async (request) => {
      const { playbackId } = request.params;
      const body = voteBodySchema.parse(request.body);
      const viewer = await resolveAuthenticatedViewer(request);
      const voterKey = voterKeyFor(viewer?.userId, body.sessionId);
      if (!voterKey) {
        throw new AppError(400, 'Sign in or provide a session identifier to vote');
      }

      const [asset] = await db
        .select({
          id: assets.id,
          orgId: assets.orgId,
          playbackId: assets.playbackId,
          visibility: assets.visibility,
        })
        .from(assets)
        .where(and(eq(assets.playbackId, playbackId), eq(assets.status, ASSET_STATUS.READY)))
        .limit(1);

      if (!asset) throw new NotFoundError('Playback not found');
      if (asset.visibility === ASSET_VISIBILITY.PRIVATE && (!viewer || viewer.orgId !== asset.orgId)) {
        throw new NotFoundError('Playback not found');
      }

      const [existing] = await db
        .select({ id: videoVotes.id, vote: videoVotes.vote })
        .from(videoVotes)
        .where(and(eq(videoVotes.assetId, asset.id), eq(videoVotes.voterKey, voterKey)))
        .limit(1);

      const now = new Date();
      if (body.vote === null) {
        if (existing) {
          await db.delete(videoVotes).where(eq(videoVotes.id, existing.id));
        }
      } else if (existing) {
        if (existing.vote !== body.vote) {
          await db
            .update(videoVotes)
            .set({ vote: body.vote, updatedAt: now })
            .where(eq(videoVotes.id, existing.id));
        }
      } else {
        await db.insert(videoVotes).values({
          id: nanoid(ID_LENGTH.VOTE),
          assetId: asset.id,
          playbackId: asset.playbackId,
          voterKey,
          vote: body.vote,
          createdAt: now,
          updatedAt: now,
        });
      }

      // Keep authenticated viewer's Liked Videos library list in sync atomically
      if (viewer) {
        if (body.vote === 'like') {
          await upsertViewerLibraryEntry({
            userId: viewer.userId,
            assetId: asset.id,
            playbackId: asset.playbackId,
            listType: 'liked',
          });
        } else {
          await db
            .delete(viewerLibraryItems)
            .where(
              and(
                eq(viewerLibraryItems.userId, viewer.userId),
                eq(viewerLibraryItems.assetId, asset.id),
                eq(viewerLibraryItems.listType, 'liked'),
              ),
            );
        }
      }

      const stats = await loadSingleAssetVoteStats(asset.id);
      return {
        data: {
          ...stats,
          viewerVote: body.vote,
        },
      };
    },
  );

  /* POST /v1/playback/:playbackId/checkout — Start real Stripe purchase (or server-side demo grant in dev demo mode) */
  app.post<{ Params: { playbackId: string } }>(
    '/v1/playback/:playbackId/checkout',
    async (request) => {
      const viewer = await resolveAuthenticatedViewer(request);
      if (!viewer) {
        throw new AppError(401, 'Sign in to purchase or unlock paid videos', 'auth_required');
      }

      const { playbackId } = request.params;
      const [asset] = await db
        .select()
        .from(assets)
        .where(and(eq(assets.playbackId, playbackId), eq(assets.status, ASSET_STATUS.READY)))
        .limit(1);

      if (!asset) throw new NotFoundError('Playback not found');
      if (asset.visibility === ASSET_VISIBILITY.PRIVATE && viewer.orgId !== asset.orgId) {
        throw new NotFoundError('Playback not found');
      }

      const demoMeta = extractDemoCatalogMeta(asset.metadata);
      const pricing = resolveAssetPricing(asset, demoMeta);

      const result = await createVideoCheckoutSession({
        asset: {
          id: asset.id,
          orgId: asset.orgId,
          playbackId: asset.playbackId,
          title: asset.title,
          priceCents: pricing.priceCents,
          currency: pricing.currency,
        },
        viewer,
      });

      return { data: result };
    },
  );

  /* POST /v1/playback/:playbackId/checkout/sync — Confirm Stripe Checkout session on redirect return */
  app.post<{ Params: { playbackId: string }; Body: unknown }>(
    '/v1/playback/:playbackId/checkout/sync',
    async (request) => {
      const viewer = await resolveAuthenticatedViewer(request);
      if (!viewer) {
        throw new AppError(401, 'Sign in to verify purchase status', 'auth_required');
      }

      const { playbackId } = request.params;
      const body = checkoutSyncBodySchema.parse(request.body);

      const [asset] = await db
        .select()
        .from(assets)
        .where(and(eq(assets.playbackId, playbackId), eq(assets.status, ASSET_STATUS.READY)))
        .limit(1);

      if (!asset) throw new NotFoundError('Playback not found');

      const already = await hasPaidVideoEntitlement({
        assetId: asset.id,
        assetOrgId: asset.orgId,
        priceCents: resolveAssetPricing(asset, extractDemoCatalogMeta(asset.metadata)).priceCents,
        viewer,
      });
      if (already) {
        return { data: { unlocked: true, status: 'paid' } };
      }

      const session = await getStripe().checkout.sessions.retrieve(body.sessionId);
      const meta = session.metadata ?? {};
      if (
        meta.purchaseType !== 'video_purchase' ||
        meta.userId !== viewer.userId ||
        meta.assetId !== asset.id
      ) {
        throw new AppError(403, 'This checkout session does not match your account or video');
      }

      if (session.payment_status !== 'paid') {
        return { data: { unlocked: false, status: session.payment_status ?? 'unpaid' } };
      }

      await fulfillVideoPurchaseFromStripeSession(session);
      return { data: { unlocked: true, status: 'paid' } };
    },
  );

  /* Public download endpoint (blocked with 402 payment_required when paid & locked) */
  app.get<{ Params: { playbackId: string } }>('/v1/playback/:playbackId/download', async (request) => {
    const { playbackId } = request.params;
    const [asset] = await db
      .select()
      .from(assets)
      .where(and(eq(assets.playbackId, playbackId), eq(assets.status, ASSET_STATUS.READY)))
      .limit(1);

    if (!asset) throw new NotFoundError('Playback not found');

    const viewer = await resolveAuthenticatedViewer(request);
    const canEdit = Boolean(viewer && viewer.orgId === asset.orgId);
    if (asset.visibility === ASSET_VISIBILITY.PRIVATE && !canEdit) {
      throw new NotFoundError('Playback not found');
    }

    const demoMeta = extractDemoCatalogMeta(asset.metadata);
    const pricing = resolveAssetPricing(asset, demoMeta);
    const unlocked = await hasPaidVideoEntitlement({
      assetId: asset.id,
      assetOrgId: asset.orgId,
      priceCents: pricing.priceCents,
      viewer,
    });
    if (pricing.paid && !unlocked) {
      throw new AppError(402, 'Purchase required to download this video', 'payment_required');
    }

    const ps = asset.publicSettings as Record<string, boolean> | null;
    if (!ps?.allowDownload) throw new AppError(403, 'Download is not enabled for this video');

    if (demoMeta.externalStreamUrl) {
      return { data: { downloadUrl: demoMeta.externalStreamUrl } };
    }

    const candidateKeys = buildPublicDownloadCandidateKeys(asset.id, asset.sourceKey);
    for (const key of candidateKeys) {
      const head = await s3Client
        .send(new HeadObjectCommand({ Bucket: env.S3_BUCKET, Key: key }))
        .catch(() => null);
      if (!head) continue;

      const command = new GetObjectCommand({
        Bucket: env.S3_BUCKET,
        Key: key,
        ResponseContentDisposition: `attachment; filename="${encodeURIComponent(asset.title)}.mp4"`,
      });
      const downloadUrl = await getPresignedUrl(s3PublicClient, command, { expiresIn: 3600 });
      return { data: { downloadUrl } };
    }

    throw new NotFoundError('No source file available');
  });
}

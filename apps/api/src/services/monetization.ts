import type { FastifyRequest } from 'fastify';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { nanoid } from 'nanoid';
import type Stripe from 'stripe';
import {
  assets,
  orgMembers,
  organizations,
  users,
  videoPurchases,
  videoVotes,
  viewerLibraryItems,
  ID_LENGTH,
  ORG_ROLE,
  VIDEO_PURCHASE_STATUS,
  type ViewerLibraryList,
} from '@hovod/db';
import { db } from '../db.js';
import { appUrl, env, isDemoAuth, isProduction } from '../env.js';
import { AppError } from '../middleware/error-handler.js';
import { readSessionCookie } from './auth-session.js';
import { verifyJwt } from './cloud.js';
import { getStripe, stripeError } from './billing.js';

export const MAX_VIDEO_PRICE_CENTS = 999_999;
export const MAX_VIDEO_TAGS = 12;
export const MAX_VIDEO_TAG_LENGTH = 40;
const CHUNK_SIZE = 250;

export interface AuthenticatedViewer {
  userId: string;
  orgId: string;
}

export interface VideoRatingStats {
  likesCount: number;
  dislikesCount: number;
  totalVotes: number;
  rating: number | null;
}

export function normalizePriceCents(value: number | null | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return 0;
  return Math.min(MAX_VIDEO_PRICE_CENTS, Math.round(value));
}

export function normalizeCurrency(value: string | null | undefined): string {
  const clean = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return /^[a-z]{3}$/.test(clean) ? clean : 'usd';
}

export function normalizeVideoTags(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of input) {
    if (typeof raw !== 'string') continue;
    const clean = raw.trim().replace(/^#+/, '').slice(0, MAX_VIDEO_TAG_LENGTH).trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= MAX_VIDEO_TAGS) break;
  }
  return out;
}

export function resolveAssetPricing(
  row: {
    priceCents?: number | null;
    currency?: string | null;
    tags?: unknown;
    category?: string | null;
  },
  demoMeta?: { price?: number; tags?: string[] },
): {
  priceCents: number;
  price: number;
  currency: string;
  paid: boolean;
  tags: string[];
} {
  const priceCents =
    typeof row.priceCents === 'number' && Number.isFinite(row.priceCents)
      ? normalizePriceCents(row.priceCents)
      : typeof demoMeta?.price === 'number' && demoMeta.price > 0
        ? normalizePriceCents(demoMeta.price * 100)
        : 0;
  const price = Number((priceCents / 100).toFixed(2));
  const currency = normalizeCurrency(row.currency);

  let tags: string[];
  if (Array.isArray(row.tags)) {
    tags = normalizeVideoTags(row.tags);
  } else if (Array.isArray(demoMeta?.tags) && demoMeta.tags.length > 0) {
    tags = normalizeVideoTags(demoMeta.tags);
  } else if (row.category?.trim()) {
    tags = [row.category.trim()];
  } else {
    tags = [];
  }

  return {
    priceCents,
    price,
    currency,
    paid: priceCents > 0,
    tags,
  };
}

export function computeRatingStats(likesCount: number, dislikesCount: number): VideoRatingStats {
  const likes = Math.max(0, Math.floor(likesCount));
  const dislikes = Math.max(0, Math.floor(dislikesCount));
  const totalVotes = likes + dislikes;
  return {
    likesCount: likes,
    dislikesCount: dislikes,
    totalVotes,
    rating: totalVotes > 0 ? Math.round((likes / totalVotes) * 100) : null,
  };
}

export function voterKeyFor(
  userId: string | null | undefined,
  sessionId: string | null | undefined,
): string | null {
  if (userId && userId.trim()) {
    return `u:${userId.trim()}`;
  }
  const cleanSession = typeof sessionId === 'string' ? sessionId.trim() : '';
  if (cleanSession) {
    return `s:${cleanSession.slice(0, 64)}`;
  }
  return null;
}

export async function resolveAuthenticatedViewer(
  request: FastifyRequest,
): Promise<AuthenticatedViewer | null> {
  if (request.userId && request.orgId) {
    return { userId: request.userId, orgId: request.orgId };
  }
  const bearer = request.headers.authorization?.startsWith('Bearer ')
    ? request.headers.authorization.slice(7)
    : undefined;
  const token = bearer || readSessionCookie(request.headers.cookie);
  if (!token) return null;

  try {
    const payload = verifyJwt(token, env.JWT_SECRET);
    const [user] = await db
      .select({ tokenVersion: users.tokenVersion })
      .from(users)
      .where(eq(users.id, payload.sub))
      .limit(1);
    if (!user || user.tokenVersion !== payload.tv) return null;
    return { userId: payload.sub, orgId: payload.org };
  } catch {
    return null;
  }
}

export async function isAssetStudioManager(
  viewer: AuthenticatedViewer | null,
  assetOrgId: string,
): Promise<boolean> {
  if (!viewer || !assetOrgId || viewer.orgId !== assetOrgId) return false;
  const [membership] = await db
    .select({ role: orgMembers.role })
    .from(orgMembers)
    .where(and(eq(orgMembers.orgId, assetOrgId), eq(orgMembers.userId, viewer.userId)))
    .limit(1);

  if (membership) {
    return membership.role === ORG_ROLE.OWNER || membership.role === ORG_ROLE.ADMIN;
  }

  const [org] = await db
    .select({ ownerId: organizations.ownerId })
    .from(organizations)
    .where(eq(organizations.id, assetOrgId))
    .limit(1);
  return org?.ownerId === viewer.userId;
}

export async function loadManagedOrgIds(
  viewer: AuthenticatedViewer | null,
  orgIds: string[],
): Promise<Set<string>> {
  const out = new Set<string>();
  if (!viewer || orgIds.length === 0) return out;
  if (!orgIds.includes(viewer.orgId)) return out;
  if (await isAssetStudioManager(viewer, viewer.orgId)) {
    out.add(viewer.orgId);
  }
  return out;
}

export async function hasPaidVideoEntitlement(input: {
  assetId: string;
  assetOrgId: string;
  priceCents: number;
  viewer: AuthenticatedViewer | null;
}): Promise<boolean> {
  if (input.priceCents <= 0) return true;
  if (!input.viewer) return false;
  if (await isAssetStudioManager(input.viewer, input.assetOrgId)) return true;

  const [purchase] = await db
    .select({ id: videoPurchases.id })
    .from(videoPurchases)
    .where(
      and(
        eq(videoPurchases.userId, input.viewer.userId),
        eq(videoPurchases.assetId, input.assetId),
        eq(videoPurchases.status, VIDEO_PURCHASE_STATUS.PAID),
      ),
    )
    .limit(1);

  return Boolean(purchase);
}

function chunkList<T>(items: T[], size: number): T[][] {
  if (items.length <= size) return items.length > 0 ? [items] : [];
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

export async function loadPurchasedAssetIds(
  userId: string | null | undefined,
  assetIds: string[],
): Promise<Set<string>> {
  const out = new Set<string>();
  if (!userId || assetIds.length === 0) return out;
  for (const chunk of chunkList(assetIds, CHUNK_SIZE)) {
    const rows = await db
      .select({ assetId: videoPurchases.assetId })
      .from(videoPurchases)
      .where(
        and(
          eq(videoPurchases.userId, userId),
          eq(videoPurchases.status, VIDEO_PURCHASE_STATUS.PAID),
          inArray(videoPurchases.assetId, chunk),
        ),
      );
    for (const r of rows) out.add(r.assetId);
  }
  return out;
}

export async function loadVoteStatsMap(assetIds: string[]): Promise<Map<string, VideoRatingStats>> {
  const counts = new Map<string, { likes: number; dislikes: number }>();
  for (const chunk of chunkList(assetIds, CHUNK_SIZE)) {
    const rows = await db
      .select({
        assetId: videoVotes.assetId,
        vote: videoVotes.vote,
        count: sql<number>`COUNT(*)`,
      })
      .from(videoVotes)
      .where(inArray(videoVotes.assetId, chunk))
      .groupBy(videoVotes.assetId, videoVotes.vote);

    for (const row of rows) {
      const entry = counts.get(row.assetId) ?? { likes: 0, dislikes: 0 };
      if (row.vote === 'like') entry.likes += Number(row.count ?? 0);
      else if (row.vote === 'dislike') entry.dislikes += Number(row.count ?? 0);
      counts.set(row.assetId, entry);
    }
  }

  const out = new Map<string, VideoRatingStats>();
  for (const [assetId, c] of counts.entries()) {
    out.set(assetId, computeRatingStats(c.likes, c.dislikes));
  }
  return out;
}

export async function loadSingleAssetVoteStats(assetId: string): Promise<VideoRatingStats> {
  const map = await loadVoteStatsMap([assetId]);
  return map.get(assetId) ?? computeRatingStats(0, 0);
}

export async function upsertViewerLibraryEntry(input: {
  userId: string;
  assetId: string;
  playbackId: string;
  listType: ViewerLibraryList;
  positionSec?: number;
}): Promise<void> {
  const now = new Date();
  const [existing] = await db
    .select({ id: viewerLibraryItems.id, positionSec: viewerLibraryItems.positionSec })
    .from(viewerLibraryItems)
    .where(
      and(
        eq(viewerLibraryItems.userId, input.userId),
        eq(viewerLibraryItems.assetId, input.assetId),
        eq(viewerLibraryItems.listType, input.listType),
      ),
    )
    .limit(1);

  const nextPos =
    typeof input.positionSec === 'number' && Number.isFinite(input.positionSec)
      ? Math.max(0, Math.floor(input.positionSec))
      : existing?.positionSec ?? 0;

  if (existing) {
    await db
      .update(viewerLibraryItems)
      .set({ positionSec: nextPos, updatedAt: now })
      .where(eq(viewerLibraryItems.id, existing.id));
  } else {
    await db.insert(viewerLibraryItems).values({
      id: nanoid(ID_LENGTH.LIBRARY_ITEM),
      userId: input.userId,
      assetId: input.assetId,
      playbackId: input.playbackId,
      listType: input.listType,
      positionSec: nextPos,
      createdAt: now,
      updatedAt: now,
    });
  }
}

export async function upsertPaidPurchaseRecord(input: {
  userId: string;
  assetId: string;
  playbackId: string;
  amountCents: number;
  currency: string;
  stripeCheckoutSessionId: string | null;
}): Promise<string> {
  const now = new Date();
  const [existing] = await db
    .select({ id: videoPurchases.id })
    .from(videoPurchases)
    .where(
      and(
        eq(videoPurchases.userId, input.userId),
        eq(videoPurchases.assetId, input.assetId),
      ),
    )
    .limit(1);

  if (existing) {
    await db
      .update(videoPurchases)
      .set({
        status: VIDEO_PURCHASE_STATUS.PAID,
        amountCents: input.amountCents,
        currency: normalizeCurrency(input.currency),
        ...(input.stripeCheckoutSessionId
          ? { stripeCheckoutSessionId: input.stripeCheckoutSessionId }
          : {}),
        updatedAt: now,
      })
      .where(eq(videoPurchases.id, existing.id));
    return existing.id;
  }

  const id = nanoid(ID_LENGTH.PURCHASE);
  await db.insert(videoPurchases).values({
    id,
    userId: input.userId,
    assetId: input.assetId,
    playbackId: input.playbackId,
    stripeCheckoutSessionId: input.stripeCheckoutSessionId,
    amountCents: input.amountCents,
    currency: normalizeCurrency(input.currency),
    status: VIDEO_PURCHASE_STATUS.PAID,
    createdAt: now,
    updatedAt: now,
  });
  return id;
}

export async function createVideoCheckoutSession(input: {
  asset: {
    id: string;
    orgId: string;
    playbackId: string;
    title: string;
    priceCents: number;
    currency: string;
  };
  viewer: AuthenticatedViewer;
  stripeClient?: Stripe;
}): Promise<{ checkoutUrl: string | null; unlocked: boolean; purchaseId?: string }> {
  const alreadyUnlocked = await hasPaidVideoEntitlement({
    assetId: input.asset.id,
    assetOrgId: input.asset.orgId,
    priceCents: input.asset.priceCents,
    viewer: input.viewer,
  });

  if (alreadyUnlocked) {
    return { checkoutUrl: null, unlocked: true };
  }

  // Strictly scoped demo fallback: ONLY in local non-production demo mode when Stripe is unconfigured.
  const canUseDemoGrant = isDemoAuth && !isProduction && !env.STRIPE_SECRET_KEY && !input.stripeClient;
  if (canUseDemoGrant) {
    const purchaseId = await upsertPaidPurchaseRecord({
      userId: input.viewer.userId,
      assetId: input.asset.id,
      playbackId: input.asset.playbackId,
      amountCents: input.asset.priceCents,
      currency: input.asset.currency,
      stripeCheckoutSessionId: `demo_${nanoid(12)}`,
    });
    return { checkoutUrl: null, unlocked: true, purchaseId };
  }

  const stripe = input.stripeClient ?? getStripe();
  const [buyer] = await db
    .select({ email: users.email })
    .from(users)
    .where(eq(users.id, input.viewer.userId))
    .limit(1);

  const returnBase = `${appUrl}/watch/${encodeURIComponent(input.asset.playbackId)}`;
  let session: Stripe.Checkout.Session;
  try {
    session = await stripe.checkout.sessions.create({
      mode: 'payment',
      ...(buyer?.email ? { customer_email: buyer.email } : {}),
      line_items: [
        {
          price_data: {
            currency: normalizeCurrency(input.asset.currency),
            unit_amount: input.asset.priceCents,
            product_data: {
              name: input.asset.title,
            },
          },
          quantity: 1,
        },
      ],
      client_reference_id: input.viewer.userId,
      metadata: {
        purchaseType: 'video_purchase',
        userId: input.viewer.userId,
        assetId: input.asset.id,
        playbackId: input.asset.playbackId,
      },
      success_url: `${returnBase}?checkout_session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${returnBase}?checkout=canceled`,
    });
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw stripeError(err, 'creating video purchase checkout');
  }

  if (!session.url) {
    throw new AppError(502, 'Billing provider did not return a checkout URL', 'stripe_unavailable');
  }
  return { checkoutUrl: session.url, unlocked: false };
}

export async function fulfillVideoPurchaseFromStripeSession(
  session: {
    id: string;
    payment_status?: string | null;
    amount_total?: number | null;
    currency?: string | null;
    metadata?: Record<string, string> | null;
  },
): Promise<boolean> {
  const meta = session.metadata ?? {};
  if (meta.purchaseType !== 'video_purchase') return false;
  const userId = meta.userId;
  const assetId = meta.assetId;
  if (!userId || !assetId) return false;
  if (session.payment_status !== 'paid') return false;

  const [asset] = await db
    .select({
      id: assets.id,
      playbackId: assets.playbackId,
      priceCents: assets.priceCents,
      currency: assets.currency,
    })
    .from(assets)
    .where(eq(assets.id, assetId))
    .limit(1);

  if (!asset) return false;

  await upsertPaidPurchaseRecord({
    userId,
    assetId: asset.id,
    playbackId: asset.playbackId,
    amountCents:
      typeof session.amount_total === 'number' && session.amount_total > 0
        ? session.amount_total
        : asset.priceCents,
    currency: session.currency || asset.currency || 'usd',
    stripeCheckoutSessionId: session.id,
  });
  return true;
}

export async function resolvePublicAssetOrgName(orgId: string): Promise<string> {
  if (!orgId) return 'StreamDock';
  const [org] = await db
    .select({ name: organizations.name })
    .from(organizations)
    .where(eq(organizations.id, orgId))
    .limit(1);
  return org?.name || 'StreamDock';
}

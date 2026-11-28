import test from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import {
  assets,
  organizations,
  users,
  ASSET_STATUS,
  ASSET_VISIBILITY,
} from '@hovod/db';
import { db, initDb } from '../src/db.js';
import { env } from '../src/env.js';
import { initS3 } from '../src/s3.js';
import { signJwt } from '../src/services/cloud.js';
import { registerErrorHandler } from '../src/middleware/error-handler.js';
import { registerAuth } from '../src/middleware/auth.js';
import { assetRoutes } from '../src/routes/assets.js';
import { playbackRoutes } from '../src/routes/playback.js';
import { publicRoutes } from '../src/routes/public.js';
import { viewerRoutes } from '../src/routes/viewer.js';
import { handleStripeEvent } from '../src/services/billing.js';
import {
  computeRatingStats,
  createVideoCheckoutSession,
  normalizeCurrency,
  normalizePriceCents,
  normalizeVideoTags,
  resolveAssetPricing,
  voterKeyFor,
} from '../src/services/monetization.js';

test('Phase 05 pure monetization & rating helpers', () => {
  assert.equal(normalizePriceCents(undefined), 0);
  assert.equal(normalizePriceCents(-50), 0);
  assert.equal(normalizePriceCents(499.4), 499);
  assert.equal(normalizePriceCents(5_000_000), 999_999);

  assert.equal(normalizeCurrency('USD'), 'usd');
  assert.equal(normalizeCurrency('invalid'), 'usd');
  assert.equal(normalizeCurrency('eur'), 'eur');

  assert.deepEqual(
    normalizeVideoTags(['#4K', '  Tutorial ', 'tutorial', '', 'Cinema']),
    ['4K', 'Tutorial', 'Cinema'],
  );

  // Authoritative priceCents=0 overrides legacy demoMeta.price > 0 when an owner makes a video free
  const freeOverride = resolveAssetPricing(
    { priceCents: 0, currency: 'usd', tags: ['Documentary'], category: 'Tech' },
    { price: 4.99, tags: ['OldTag'] },
  );
  assert.equal(freeOverride.paid, false);
  assert.equal(freeOverride.price, 0);
  assert.deepEqual(freeOverride.tags, ['Documentary']);

  const paidMetaFallback = resolveAssetPricing(
    { priceCents: undefined, currency: null, tags: null, category: 'Sports' },
    { price: 4.99 },
  );
  assert.equal(paidMetaFallback.paid, true);
  assert.equal(paidMetaFallback.priceCents, 499);
  assert.deepEqual(paidMetaFallback.tags, ['Sports']);

  assert.deepEqual(computeRatingStats(0, 0), {
    likesCount: 0,
    dislikesCount: 0,
    totalVotes: 0,
    rating: null,
  });
  assert.deepEqual(computeRatingStats(3, 1), {
    likesCount: 3,
    dislikesCount: 1,
    totalVotes: 4,
    rating: 75,
  });

  assert.equal(voterKeyFor('usr-1', 'sess-1'), 'u:usr-1');
  assert.equal(voterKeyFor(null, 'sess-1'), 's:sess-1');
  assert.equal(voterKeyFor(null, ''), null);
});

test('Phase 05 API: server paywall gating, Stripe payment fulfillment, real DB votes, and account library sync', async () => {
  await initDb({ info() {}, warn() {}, error() {} } as never);
  await initS3({ info() {}, warn() {}, error() {} } as never);

  const ownerOrg = 'org-p5-owner';
  const buyerOrg = 'org-p5-buyer';
  const ownerId = 'usr-p5-owner';
  const buyerId = 'usr-p5-buyer';
  const otherId = 'usr-p5-other';

  await db.insert(users).values([
    { id: ownerId, email: 'owner-p5@streamdock.local', passwordHash: 'h', tokenVersion: 0, name: 'Studio Owner' },
    { id: buyerId, email: 'buyer-p5@streamdock.local', passwordHash: 'h', tokenVersion: 0, name: 'Buyer One' },
    { id: otherId, email: 'other-p5@streamdock.local', passwordHash: 'h', tokenVersion: 0, name: 'Viewer Two' },
  ]);
  await db.insert(organizations).values([
    { id: ownerOrg, name: 'Creator Studio', slug: 'p5-owner', ownerId },
    { id: buyerOrg, name: 'Buyer Personal', slug: 'p5-buyer', ownerId: buyerId },
    { id: 'org-p5-other', name: 'Viewer Two Org', slug: 'p5-other', ownerId: otherId },
  ]);

  const ownerToken = signJwt({ sub: ownerId, org: ownerOrg, tv: 0 }, env.JWT_SECRET);
  const buyerToken = signJwt({ sub: buyerId, org: buyerOrg, tv: 0 }, env.JWT_SECRET);
  const otherToken = signJwt({ sub: otherId, org: 'org-p5-other', tv: 0 }, env.JWT_SECRET);

  const now = new Date();
  await db.insert(assets).values([
    {
      id: 'asset-p5-paid',
      orgId: ownerOrg,
      playbackId: 'pb-p5-paid',
      title: 'Masterclass Paywall Film',
      status: ASSET_STATUS.READY,
      visibility: ASSET_VISIBILITY.PUBLIC,
      category: 'Tutorials',
      priceCents: 0,
      currency: 'usd',
      tags: null,
      publicSettings: { allowDownload: true, showTranscript: true, showChapters: true, showComments: true },
      durationSec: 420,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'asset-p5-free',
      orgId: ownerOrg,
      playbackId: 'pb-p5-free',
      title: 'Free Open Documentary',
      status: ASSET_STATUS.READY,
      visibility: ASSET_VISIBILITY.PUBLIC,
      category: 'Documentary',
      priceCents: 0,
      currency: 'usd',
      tags: ['Documentary'],
      durationSec: 180,
      createdAt: new Date(now.getTime() - 1000),
      updatedAt: new Date(now.getTime() - 1000),
    },
  ]);

  const app = Fastify();
  registerErrorHandler(app);
  registerAuth(app);
  await app.register(assetRoutes);
  await app.register(playbackRoutes);
  await app.register(publicRoutes);
  await app.register(viewerRoutes);

  try {
    // 1. Authoring: owner sets priceCents=799 ($7.99) & tags on paid video via PATCH /v1/assets/:id
    const patchRes = await app.inject({
      method: 'PATCH',
      url: '/v1/assets/asset-p5-paid',
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: {
        priceCents: 799,
        currency: 'usd',
        tags: ['Masterclass', 'Cinema'],
      },
    });
    assert.equal(patchRes.statusCode, 200);

    // 2. Unvoted video returns honest null rating (never fabricated 95%/96%)
    const anonPlayRes = await app.inject({
      method: 'GET',
      url: '/v1/playback/pb-p5-paid',
    });
    assert.equal(anonPlayRes.statusCode, 200);
    const anonPlay = anonPlayRes.json().data;
    assert.equal(anonPlay.paid, true);
    assert.equal(anonPlay.priceCents, 799);
    assert.equal(anonPlay.unlocked, false);
    assert.equal(anonPlay.paymentRequired, true);
    assert.equal(anonPlay.manifestUrl, null);
    assert.equal(anonPlay.ai, null);
    assert.equal(anonPlay.thumbnailVttUrl, null);
    assert.equal(anonPlay.rating, null);
    assert.equal(anonPlay.likesCount, 0);
    assert.deepEqual(anonPlay.tags, ['Masterclass', 'Cinema']);

    // 3. Unpaid download is rejected with 402 payment_required
    const anonDlRes = await app.inject({
      method: 'GET',
      url: '/v1/playback/pb-p5-paid/download',
    });
    assert.equal(anonDlRes.statusCode, 402);
    assert.equal(anonDlRes.json().code, 'payment_required');

    // 4. Org owner bypasses paywall cleanly
    const ownerPlayRes = await app.inject({
      method: 'GET',
      url: '/v1/playback/pb-p5-paid',
      headers: { authorization: `Bearer ${ownerToken}` },
    });
    assert.equal(ownerPlayRes.statusCode, 200);
    assert.equal(ownerPlayRes.json().data.unlocked, true);
    assert.ok(ownerPlayRes.json().data.manifestUrl);

    // 5. Unauthenticated checkout is rejected cleanly with 401
    const anonCheckoutRes = await app.inject({
      method: 'POST',
      url: '/v1/playback/pb-p5-paid/checkout',
    });
    assert.equal(anonCheckoutRes.statusCode, 401);

    // 6. Real Stripe Checkout session creation + webhook fulfillment unlocks buyer cleanly
    let capturedStripeInput: Record<string, unknown> | null = null;
    const fakeStripe = {
      checkout: {
        sessions: {
          create: async (args: Record<string, unknown>) => {
            capturedStripeInput = args;
            return {
              id: 'cs_test_p5_123',
              url: 'https://checkout.stripe.com/pay/cs_test_p5_123',
            };
          },
        },
      },
    };
    const checkoutResult = await createVideoCheckoutSession({
      asset: {
        id: 'asset-p5-paid',
        orgId: ownerOrg,
        playbackId: 'pb-p5-paid',
        title: 'Masterclass Paywall Film',
        priceCents: 799,
        currency: 'usd',
      },
      viewer: { userId: buyerId, orgId: buyerOrg },
      stripeClient: fakeStripe as never,
    });
    assert.equal(checkoutResult.unlocked, false);
    assert.equal(checkoutResult.checkoutUrl, 'https://checkout.stripe.com/pay/cs_test_p5_123');
    assert.equal((capturedStripeInput?.mode as string), 'payment');

    await handleStripeEvent({
      id: 'evt_p5_paid_1',
      type: 'checkout.session.completed',
      data: {
        object: {
          id: 'cs_test_p5_123',
          mode: 'payment',
          payment_status: 'paid',
          amount_total: 799,
          currency: 'usd',
          metadata: {
            purchaseType: 'video_purchase',
            userId: buyerId,
            assetId: 'asset-p5-paid',
            playbackId: 'pb-p5-paid',
          },
        },
      },
    } as never);

    // Buyer now sees unlocked=true & manifestUrl; other viewer still sees locked!
    const buyerPlayRes = await app.inject({
      method: 'GET',
      url: '/v1/playback/pb-p5-paid',
      headers: { authorization: `Bearer ${buyerToken}` },
    });
    assert.equal(buyerPlayRes.statusCode, 200);
    assert.equal(buyerPlayRes.json().data.unlocked, true);
    assert.equal(buyerPlayRes.json().data.paymentRequired, false);
    assert.ok(buyerPlayRes.json().data.manifestUrl);

    const otherPlayRes = await app.inject({
      method: 'GET',
      url: '/v1/playback/pb-p5-paid',
      headers: { authorization: `Bearer ${otherToken}` },
    });
    assert.equal(otherPlayRes.statusCode, 200);
    assert.equal(otherPlayRes.json().data.unlocked, false);
    assert.equal(otherPlayRes.json().data.manifestUrl, null);

    // /v1/me/purchases lists buyer's receipt
    const purchasesRes = await app.inject({
      method: 'GET',
      url: '/v1/me/purchases',
      headers: { authorization: `Bearer ${buyerToken}` },
    });
    assert.equal(purchasesRes.statusCode, 200);
    assert.equal(purchasesRes.json().data.length, 1);
    assert.equal(purchasesRes.json().data[0].playbackId, 'pb-p5-paid');

    // 7. DB Voting: buyer likes paid video -> rating=100%, auto-added to buyer's Liked Videos; other dislikes -> rating=50%
    const vote1 = await app.inject({
      method: 'POST',
      url: '/v1/playback/pb-p5-paid/vote',
      headers: { authorization: `Bearer ${buyerToken}` },
      payload: { vote: 'like' },
    });
    assert.equal(vote1.statusCode, 200);
    assert.equal(vote1.json().data.rating, 100);
    assert.equal(vote1.json().data.likesCount, 1);

    const vote2 = await app.inject({
      method: 'POST',
      url: '/v1/playback/pb-p5-paid/vote',
      headers: { authorization: `Bearer ${otherToken}` },
      payload: { vote: 'dislike' },
    });
    assert.equal(vote2.statusCode, 200);
    assert.equal(vote2.json().data.rating, 50);
    assert.equal(vote2.json().data.dislikesCount, 1);

    // Top Rated sorting puts voted video above unrated video & reflects per-viewer unlocked flag
    const topRes = await app.inject({
      method: 'GET',
      url: '/v1/public/videos?sort=top',
      headers: { authorization: `Bearer ${buyerToken}` },
    });
    assert.equal(topRes.statusCode, 200);
    const topItems = topRes.json().data;
    assert.equal(topItems[0].playbackId, 'pb-p5-paid');
    assert.equal(topItems[0].rating, 50);
    assert.equal(topItems[0].unlocked, true);
    assert.equal(topItems[1].playbackId, 'pb-p5-free');
    assert.equal(topItems[1].rating, null);

    // 8. Account-synced Library (/v1/me/library): History, Watch Later & Liked Videos
    const unauthLib = await app.inject({
      method: 'GET',
      url: '/v1/me/library?list=history',
    });
    assert.equal(unauthLib.statusCode, 401);

    // Buyer has pb-p5-paid in liked from step 7
    const likedList = await app.inject({
      method: 'GET',
      url: '/v1/me/library?list=liked',
      headers: { authorization: `Bearer ${buyerToken}` },
    });
    assert.equal(likedList.statusCode, 200);
    assert.deepEqual(
      likedList.json().data.map((i: { playbackId: string }) => i.playbackId),
      ['pb-p5-paid'],
    );

    // Save Watch Later & History for buyer; verify isolated from other user
    await app.inject({
      method: 'PUT',
      url: '/v1/me/library',
      headers: { authorization: `Bearer ${buyerToken}` },
      payload: { playbackId: 'pb-p5-free', listType: 'watch-later' },
    });
    const buyerLater = await app.inject({
      method: 'GET',
      url: '/v1/me/library?list=watch-later',
      headers: { authorization: `Bearer ${buyerToken}` },
    });
    assert.equal(buyerLater.json().data.length, 1);
    assert.equal(buyerLater.json().data[0].playbackId, 'pb-p5-free');

    const otherLater = await app.inject({
      method: 'GET',
      url: '/v1/me/library?list=watch-later',
      headers: { authorization: `Bearer ${otherToken}` },
    });
    assert.equal(otherLater.json().data.length, 0);

    await app.inject({
      method: 'DELETE',
      url: '/v1/me/library?list=watch-later',
      headers: { authorization: `Bearer ${buyerToken}` },
    });
    const clearedLater = await app.inject({
      method: 'GET',
      url: '/v1/me/library?list=watch-later',
      headers: { authorization: `Bearer ${buyerToken}` },
    });
    assert.equal(clearedLater.json().data.length, 0);
  } finally {
    await app.close();
  }
});

# StreamDock — Deep Production Readiness Forensic Audit Report

> **Audit Scope**: Full-stack source-code verification across `@hovod/db`, `@hovod/api`, `@hovod/worker`, `@hovod/dashboard`, `@hovod/user`, and Docker / s6 deployment configuration.  
> **Verification Standard**: 100% direct source-code inspection and live CLI checks (`npm run check:env-docs`, `npm run check:endpoints`, `npm run typecheck`, `npm run lint` — all passed with exit code `0`). Zero assumptions, zero pre-existing documentation reuse.  
> **Total Bugs Found**: **19** (`BUG-01` through `BUG-19` — `2 Critical`, `6 High`, `8 Medium`, `3 Low`).

---

## Executive Summary

StreamDock already has a strong core production architecture in several subsystems: real FFmpeg HLS transcoding, SSRF-protected remote URL importing, Whisper + LLM AI pipeline, session-upserted playback analytics, SQL-backed comments & emoji reactions (`/v1/playback/:playbackId/reactions`), Stripe billing/webhooks for cloud organizations, and `NODE_ENV=production` fail-fast validation that disables `mock-db`, local S3 emulation, and demo login.

However, **the application is NOT production-ready as a whole**. Across the **Public User Portal (`apps/user`)**, **Admin Dashboard (`apps/dashboard`)**, **API (`apps/api`)**, **Worker (`apps/worker`)**, and **Dev/Deployment setup**, **19 concrete production defects** break end-to-end reliability, expose fake/demo-only client behaviors, cause data mismatches across portals, and prevent proper S3/R2 storage, private video playback, branding, and full catalog pagination in production.

### Baseline Automated Checks (Run Against Current Source)
| Check | Command | Outcome | Verified Scope |
|---|---|---|---|
| Env Documentation Sync | `npm run check:env-docs` | Pass (`0`) | API & worker env schema sync |
| Endpoint Documentation Sync | `npm run check:endpoints` | Pass (`0`) | 60 Fastify routes across `apps/api/src/routes/` |
| Workspace Typecheck | `npm run typecheck` | Pass (`0`) | `@hovod/db`, `@hovod/api`, `@hovod/dashboard`, `@hovod/user`, `@hovod/worker` |
| Frontend ESLint | `npm run lint` | Pass (`0`) | `@hovod/dashboard` and `@hovod/user` |

---

## Verified Production-Ready Engines (Working End-to-End)

To distinguish true production engines from demo-only or broken UI features, the following subsystems were verified as genuinely backed by real database, queue, storage, and security code:

1. **Authentication, Password Hashing & Production Environment Lock**:
   - Real `scrypt` password hashing, HMAC-signed JWTs, `tokenVersion` revocation, HttpOnly cookie sessions, and CSRF verification (`originMatchesHost || X-Requested-With`).
   - `NODE_ENV=production` refuses boot without `DATABASE_URL`, `REDIS_URL`, `S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, and `JWT_SECRET` (`>= 32` chars), and strictly disables `mock-db` (`apps/api/src/env.ts:107-121`), demo catalog seeding (`apps/api/src/services/demo-catalog-seed.ts:104-105`), and `/local-storage*` routes (`apps/api/src/index.ts:201`).
2. **FFmpeg HLS Transcoding & Worker Queue Engine**:
   - Real BullMQ job processing, FFprobe stream inspection, adaptive ladder transcoding, sprite thumbnail generation, HLS master/variant playlist uploads, stalled-job reconciliation, and storage byte accounting (`apps/worker/src/index.ts`).
3. **SSRF-Protected Remote URL Ingestion**:
   - Validates public HTTP/HTTPS targets before enqueuing (`apps/api/src/routes/assets.ts:395-400`) using `assertPublicHttpUrl` and public DNS resolution checks.
4. **AI Transcription & Chaptering Worker**:
   - Chunked Whisper transcription, VTT subtitle generation, and LLM chapter extraction (`apps/worker/src/ai/process.ts`, `apps/worker/src/ai/provider-factory.ts`) — subject to specific config/cleanup defects documented in `BUG-11` and `BUG-13`.
5. **Comments, Emoji Reactions & Analytics Telemetry**:
   - Video playback comments (`GET/POST /v1/playback/:playbackId/comments`) and emoji reactions (`GET/POST /v1/playback/:playbackId/reactions`) persist to MariaDB/MySQL, and player heartbeat analytics upsert `playback_sessions` (`apps/api/src/routes/analytics.ts`). *(See `BUG-09` for the Admin WatchPage reaction mismatch).*
6. **Multi-Org RBAC, Invitations, API Keys & Cloud Billing**:
   - Organization workspaces, role-based access control, email invitations, hashed API keys, and Stripe checkout/portal/webhook integration in `HOVOD_CLOUD=true` mode.
7. **PWA Build & Service Worker Shell**:
   - `vite-plugin-pwa` builds Workbox precaching + `offline.html` fallback for `@hovod/user` (`apps/user/vite.config.ts`). *(See `BUG-19` for dev caching and static demo media bloat).*

---

## Category A — Demo-Only Features & Fake / Local-Only UI Features

### `BUG-01` [Critical] Fake Client-Side Paywall, Unprotected Stream URLs & Missing Paid-Video Authoring

**Problem**:
1. The "Premium / Paid" paywall in `apps/user` is 100% fake client-side UI. Clicking **Unlock Now** only runs a `650ms` `window.setTimeout` and writes `playbackId` into `localStorage` (`streamdock_unlocked`) without any payment gateway, checkout session, invoice, or backend verification.
2. `GET /v1/playback/:playbackId` unconditionally returns `manifestUrl`, `thumbnailUrl`, and `ai` URLs even when `paid: true` / `price > 0`, allowing any user to bypass the paywall immediately via the network tab or API request.
3. In real production (`!isDemoAuth || isProduction`), `extractDemoCatalogMeta()` returns `{}` for every asset, and `createAssetBody` / `updateAssetBody` in `apps/api/src/routes/assets.ts` do not accept `price`, `paid`, `tags`, or `channelName`. Therefore, admins cannot price/monetize videos in production at all, leaving the **Paid** filter and **Premium** sidebar destination (`/c/Paid`) permanently empty.

**Evidence**:
- `apps/user/src/pages/WatchPage.tsx:246-261`
```ts
  const handleUnlock = () => {
    if (!detail || unlocked || unlocking) return;
    setUnlocking(true);
    window.setTimeout(() => {
      unlockVideoId(detail.playbackId);
      setUnlocked(true);
      setUnlockedIds(readUnlockedIds());
      setUnlocking(false);
      const shortTitle =
        detail.title.length > 28 ? `${detail.title.slice(0, 28)}…` : detail.title;
      showToast(`"${shortTitle}" unlocked!`, 'success');
      window.setTimeout(() => {
        videoRef.current?.play().catch(() => {});
      }, 60);
    }, 650);
  };
```
- `apps/user/src/lib/preferences.ts:75-88`
```ts
export function unlockVideoId(
  playbackId: string,
  storage?: Pick<Storage, 'getItem' | 'setItem'>,
): boolean {
  try {
    const target = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
    if (!target) return false;
    const set = readUnlockedIds(target);
    set.add(playbackId);
    target.setItem(UNLOCKED_STORAGE_KEY, JSON.stringify([...set]));
    return true;
  } catch {
    return false;
  }
}
```
- `apps/api/src/routes/playback.ts:120-143`
```ts
    return {
      data: {
        ...playbackUrls,
        manifestUrl: demoMeta.externalStreamUrl || playbackUrls.manifestUrl,
        ...
        price,
        paid: price > 0,
```
- `apps/api/src/services/demo-catalog-seed.ts:93-97`
```ts
export function extractDemoCatalogMeta(raw: unknown): Partial<DemoCatalogMeta> {
  if (!isDemoAuth || isProduction) return {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  return raw as Partial<DemoCatalogMeta>;
}
```
- `apps/api/src/routes/assets.ts:536-543`
```ts
  const updateAssetBody = z.object({
    title: z.string().min(1).max(255).optional(),
    description: z.string().max(10000).optional(),
    visibility: z.enum([ASSET_VISIBILITY.PUBLIC, ASSET_VISIBILITY.UNLISTED, ASSET_VISIBILITY.PRIVATE]).optional(),
    category: z.string().trim().max(64).nullable().optional(),
    publicSettings: publicSettingsSchema.optional(),
    metadata: customMetadataSchema.optional(),
  });
```

---

### `BUG-02` [High] Fabricated Video Ratings (`95%`/`96%`) & Browser-Local Like Counter

**Problem**:
1. The backend hardcodes a fake `95` rating on every non-demo video in both the public catalog (`public.ts:147`) and playback detail (`playback.ts:100`) instead of computing real user likes/dislikes from the database.
2. In `apps/user/src/pages/WatchPage.tsx`, the rating progress bar (`96% / 4%`) and `likeCountLabel` (`Math.round(viewsVal * (ratingVal / 100))`) are synthesized on the client, and clicking `#likeBtn` only writes to `localStorage` (`LIKED_STORAGE_KEY`) without persisting a like to the API or updating real video ratings/Top-Rated sorting.

**Evidence**:
- `apps/api/src/routes/public.ts:146-147`
```ts
    const price = typeof meta.price === 'number' && meta.price > 0 ? meta.price : 0;
    const rating = typeof meta.rating === 'number' ? meta.rating : 95;
```
- `apps/api/src/routes/playback.ts:100`
```ts
    const rating = typeof demoMeta.rating === 'number' ? demoMeta.rating : 95;
```
- `apps/user/src/pages/WatchPage.tsx:224-233, 600-614`
```ts
  const handleToggleLike = () => {
    if (!detail) return;
    const result = toggleSavedEntry(LIKED_STORAGE_KEY, buildEntryPayload(detail));
    if (!result.persisted) {
      showToast('Failed to update liked videos', 'error');
      return;
    }
    setLiked(result.saved);
    showToast(result.saved ? 'Added to Liked Videos' : 'Removed from Liked Videos', 'success');
  };
```
```tsx
          {/* Rating Progress Bar */}
          <div className="flex items-center gap-2.5 tabular-nums" data-testid="rating-bar">
            <span id="mLike" className="text-[11px] font-semibold text-[var(--sd-text)] w-9 text-right">
              {ratingVal}%
            </span>
            <div className="flex-1 h-1.5 rounded-[var(--sd-radius-sm)] bg-[var(--sd-surface-hover)] overflow-hidden">
              <div
                id="mBar"
                className="h-full bg-[var(--sd-accent)] transition-all duration-500"
                style={{ width: `${ratingVal}%` }}
              />
            </div>
            <span id="mDislike" className="text-[11px] text-[var(--sd-text-subtle)] w-9">
              {dislikeVal}%
            </span>
          </div>
```

---

### `BUG-03` [Medium] 100% Browser-Local Library (History, Watch Later, Liked, Unlocked Not Synced to Accounts)

**Problem**:
**History** (`/history`), **Watch Later** (`/watch-later`), **Liked Videos** (`/liked`), and **Unlocked** videos exist solely in browser `localStorage` (`streamdock_history`, `streamdock_watch_later`, `streamdock_liked`, `streamdock_unlocked`). No database tables in `packages/db/src/schema.ts` or `/v1/me/*` user endpoints exist to sync library items across devices or user accounts when signed in.

**Evidence**:
- `apps/user/src/lib/preferences.ts:3-8`
```ts
export const THEME_STORAGE_KEY = 'streamdock_user_theme';
export const HISTORY_STORAGE_KEY = 'streamdock_history';
export const WATCH_LATER_STORAGE_KEY = 'streamdock_watch_later';
export const LIKED_STORAGE_KEY = 'streamdock_liked';
export const UNLOCKED_STORAGE_KEY = 'streamdock_unlocked';
export const VIEWER_IDENTITY_STORAGE_KEY = 'streamdock_viewer_identity';
```
- `apps/user/src/pages/LibraryPage.tsx:50-66`
```ts
  const [entries, setEntries] = useState<LibraryEntry[]>(() => readLibraryEntries(meta.key));
  const [unlockedIds, setUnlockedIds] = useState<Set<string>>(() => readUnlockedIds());

  useEffect(() => {
    setEntries(readLibraryEntries(meta.key));
    setUnlockedIds(readUnlockedIds());
  }, [meta.key]);

  const handleClear = () => {
    const ok = clearLibraryEntries(meta.key);
    ...
```

---

### `BUG-04` [Medium] Category & Navigation Taxonomy Mismatch Between User Portal and Admin Dashboard

**Problem**:
The User Portal hardcodes static category tabs (`STREAM_DOCK_CATEGORIES` containing `'Tech'`, `'Featured'`, `'Paid'`) and sidebar links (`Subscriptions -> /c/Featured`, `Premium -> /c/Paid`, and `Library -> /history` with `active: false`). Meanwhile, the Admin Dashboard (`VideoSettingsModal.tsx`) uses a different list (`SUGGESTED_CATEGORIES` with `'Technology'`, `'Tutorials'`, `'Design'`, `'Entertainment'`, `'Documentary'`). Because `public.ts:351-355` compares exact slugs via `slugifyCategory()`, a real production video tagged `'Technology'` by an admin does not appear under `'Tech'`, and `Featured` / `Paid` return 0 results in fresh production.

**Evidence**:
- `apps/user/src/components/ui/CategoryStrip.tsx:3-20`
```ts
export const STREAM_DOCK_CATEGORIES = [
  'All',
  'Newest',
  'Popular',
  '4K',
  'Short',
  'Free',
  'Paid',
  'Featured',
  'Music',
  'Gaming',
  'Tech',
  'Sports',
  'Travel',
  'Food',
  'Science',
  'Education',
] as const;
```
- `apps/dashboard/src/components/VideoSettingsModal.tsx:15-24`
```ts
const SUGGESTED_CATEGORIES = [
  'Technology',
  'Tutorials',
  'Education',
  'Design',
  'Gaming',
  'Music',
  'Entertainment',
  'Documentary',
];
```
- `apps/user/src/App.tsx:145-170`
```ts
      {
        id: 'subscriptions',
        label: 'Subscriptions',
        href: '/c/Featured',
        active: location.pathname === '/c/Featured',
        icon: <StarIcon />,
      },
      {
        id: 'premium',
        label: 'Premium',
        href: '/c/Paid',
        active: location.pathname === '/c/Paid',
        accent: 'amber',
        sectionBreakBefore: true,
        ...
      },
      {
        id: 'library',
        label: 'Library',
        href: '/history',
        active: false,
        icon: <BookmarkIcon />,
      },
```

---

### `BUG-05` [Low] Dummy Footer Links & Dead Template Section Components

**Problem**:
1. The footer links `About`, `Terms`, `Privacy`, and `Contact` in `apps/user/src/App.tsx` are placeholder redirects pointing to `/settings`, while `Press` points to `/c/Featured` instead of real informational/legal routes.
2. Unused landing-page scaffold files (`Hero.tsx`, `Features.tsx`, `Pricing.tsx`) remain in `apps/user/src/components/sections/` outside active routing.

**Evidence**:
- `apps/user/src/App.tsx:204-214`
```ts
  const footerLinks: FooterLink[] = useMemo(
    () => [
      { label: 'About', href: '/settings' },
      { label: 'Premium', href: '/c/Paid' },
      { label: 'Press', href: '/c/Featured' },
      { label: 'Terms', href: '/settings' },
      { label: 'Privacy', href: '/settings' },
      { label: 'Contact', href: '/settings' },
    ],
    [],
  );
```
- `apps/user/src/components/sections/` directory contents: `Hero.tsx`, `Features.tsx`, `Pricing.tsx` (unreferenced by `App.tsx`).

---

### `BUG-06` [High] Hardcoded `/admin/*` Portal Links Break Dedicated `ADMIN_URL` Mode & Expose Studio Links to Members

**Problem**:
`apps/user` hardcodes relative links `/admin/`, `/admin/videos/new`, and `/admin/login` in `App.tsx` and `AuthModal.tsx`, and shows **Open Admin Studio** / **Upload Video** regardless of `role` (e.g., even for `'member'`). When deployed with a separate `ADMIN_URL` subdomain, `portal-routing.ts:131-133, 204-211` strictly returns `404 Not found` for `/admin*` on the public domain, and `/v1/config` (`health.ts:36-57`) never exposes `adminUrl` or `isDedicatedAdminDomain` to `apps/user`.

**Evidence**:
- `apps/user/src/App.tsx:251-258`
```ts
  const handleUploadClick = () => {
    if (user) {
      window.location.assign('/admin/videos/new');
      return;
    }
    showToast('Sign in to upload or manage videos', 'info');
    openAuthModal();
  };
```
- `apps/user/src/components/AuthModal.tsx:156-171, 349-357`
```tsx
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <a
              href="/admin/"
              data-testid="open-admin-panel-link"
              ...
            >
              Open Admin Studio
            </a>
            <a
              href="/admin/videos/new"
              data-testid="open-admin-upload-link"
              ...
            >
              Upload Video
            </a>
          </div>
```
```tsx
        <div className="pt-2 border-t border-[var(--sd-border)] flex items-center justify-between text-[11px] text-[var(--sd-text-muted)]">
          <span>Admin Dashboard</span>
          <a
            href="/admin/login"
            className="text-[var(--sd-accent)] hover:underline font-medium"
          >
            Open /admin/login →
          </a>
        </div>
```
- `apps/api/src/services/portal-routing.ts:204-211`
```ts
  if (opts.isDedicatedAdminDomain) {
    app.addHook('onRequest', async (request, reply) => {
      const pathname = request.url.split('?')[0] ?? '/';
      if (isAdminSubpath(pathname) && !matchesHostUrl(extractRequestHost(request.headers), opts.adminUrl)) {
        return reply.code(404).send({ error: 'Not found' });
      }
    });
  }
```

---

## Category B — Auth, Playback Access & Cross-Portal Functional Mismatches

### `BUG-07` [Critical] Signed-In Users Cannot Play Private Videos or Receive `canEdit` in `apps/user`

**Problem**:
In `apps/user`, signed-in organization owners/members are treated as anonymous guests on playback, comments, and analytics endpoints:
1. The session cookie (`hovod_session`) is scoped strictly to `Path=/v1/auth` (`auth-session.ts:110`), so browsers **never** send it to `/v1/playback/*`.
2. Meanwhile, `apps/user/src/lib/api.ts:175-187` (`requestJson`) sends `{ credentials: 'include' }` **without** attaching `Authorization: Bearer ${getPortalMemoryToken()}` (`apps/user/src/lib/auth.tsx:75-77`).
3. Consequently, `resolveViewerCanEditAsset()` (`playback.ts:15-27`) always returns `false` on `apps/user`: signed-in owners receive `404 Playback not found` on their own `PRIVATE` videos, `detail.canEdit` is always `false`, and owner playback pollutes real analytics (`WatchPage.tsx:484` receives `owner={false}`).

**Evidence**:
- `apps/api/src/services/auth-session.ts:105-114`
```ts
export function buildSessionCookie(
  token: string,
  opts: { secure: boolean; maxAgeSec?: number },
): string {
  const maxAge = opts.maxAgeSec ?? 24 * 60 * 60;
  const base = `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/v1/auth; Max-Age=${maxAge}; HttpOnly`;
  return opts.secure
    ? `${base}; Secure; SameSite=None; Partitioned`
    : `${base}; SameSite=Lax`;
}
```
- `apps/user/src/lib/api.ts:175-187`
```ts
async function requestJson<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  let res: Response;
  try {
    res = await fetchWithRetry(`${API_BASE}${path}`, {
      credentials: 'include',
      ...options,
      headers,
    });
```
- `apps/api/src/routes/playback.ts:15-27, 49-52`
```ts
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
```
```ts
    const canEdit = resolveViewerCanEditAsset(request, asset.orgId);
    if (asset.visibility === ASSET_VISIBILITY.PRIVATE && !canEdit) {
      throw new NotFoundError('Playback not found');
    }
```

---

### `BUG-08` [Low] Comment Author Form Stays Stale After Signing In via `AuthModal`

**Problem**:
`WatchPage.tsx:107-109` calls `useMemo(() => readViewerIdentity(), [])` with an empty dependency array to seed `authorName` and `authorEmail`. When a visitor signs in through `AuthModal` while viewing a video, `auth.tsx:139-141` updates `localStorage` (`writeViewerIdentity`), but the open `WatchPage` comment form does not synchronize and keeps stale empty/previous values until page reload or route change.

**Evidence**:
- `apps/user/src/pages/WatchPage.tsx:107-109`
```ts
  // Comment form state
  const savedId = useMemo(() => readViewerIdentity(), []);
  const [authorName, setAuthorName] = useState(savedId?.name ?? '');
  const [authorEmail, setAuthorEmail] = useState(savedId?.email ?? '');
```
- `apps/user/src/lib/auth.tsx:139-141`
```ts
      if (nextUser) {
        writeViewerIdentity({ name: nextUser.name, email: nextUser.email });
      }
```

---

### `BUG-09` [Medium] Emoji Reaction Split-Brain Between Admin/Embed `WatchPage` and User Portal `WatchPage`

**Problem**:
`apps/dashboard/src/components/WatchPage.tsx` + `ReactionBar.tsx` implement emoji reactions by posting Unicode emoji characters (`🔥`, `❤️`, etc.) as **comments** to `POST /v1/playback/:playbackId/comments`, completely ignoring the real `POST /v1/playback/:playbackId/reactions` endpoint used by `apps/user/src/pages/WatchPage.tsx`. As a result, reactions between the Admin/Embed player and the Public User Portal do not match, and Admin reactions clutter the real comments feed.

**Evidence**:
- `apps/dashboard/src/components/WatchPage.tsx:131-145`
```ts
  // Handle emoji reaction — post as a comment
  const handleReact = useCallback((emoji: string) => {
    requireIdentity(async (id) => {
      try {
        const timestampSec = videoRef.current ? Math.floor(videoRef.current.currentTime) : undefined;
        const newComment = await api<Comment>(`/v1/playback/${playbackId}/comments`, {
          method: 'POST',
          body: JSON.stringify({
            authorName: id.name,
            authorEmail: id.email,
            body: emoji,
            timestampSec,
          }),
        });
```
- `apps/dashboard/src/components/ReactionBar.tsx:9-25`
```ts
const EMOJIS = [
  { key: 'fire', char: '\u{1F525}' },
  { key: 'heart', char: '\u{2764}\u{FE0F}' },
  ...
];
...
    onReact(emoji.char);
```
- `apps/user/src/pages/WatchPage.tsx:292-298`
```ts
  const handleReaction = async (emoji: ReactionKey) => {
    if (!detail || reactingKey) return;
    setReactingKey(emoji);
    try {
      const res = await toggleReaction(detail.playbackId, emoji, sessionId);
      setReactionCounts(res.counts);
      setUserReactions(res.userReactions);
```

---

## Category C — Backend API, Storage, Worker, AI, DB & Deployment Bugs

### `BUG-10` [High] `GET /v1/settings/public` Always Returns Default Theme/Colors/Null Logo After Org Bootstrap

**Problem**:
Authenticated `GET/PATCH /v1/settings` and `PUT /v1/settings/logo` scope settings rows to `request.orgId`, and `db.ts:194` migrates all `org_id IS NULL` rows to the default organization (`UPDATE settings SET org_id = ? WHERE org_id IS NULL`). Yet `GET /v1/settings/public` (`settings.ts:59-68`) still queries `WHERE org_id IS NULL`. After org bootstrap in production, `/v1/settings/public` returns `undefined` and falls back to `DEFAULT_SETTINGS`, ignoring admin branding, theme, primary color, and uploaded logo.

**Evidence**:
- `apps/api/src/routes/settings.ts:59-68`
```ts
  /* ── Public endpoint (no auth) for embed/watch pages ────── */
  app.get('/v1/settings/public', async () => {
    const [row] = await db.select().from(settings).where(isNull(settings.orgId)).limit(1);
    return {
      data: {
        primaryColor: row?.primaryColor ?? DEFAULT_SETTINGS.PRIMARY_COLOR,
        theme: row?.theme ?? DEFAULT_SETTINGS.THEME,
        logoUrl: row?.logoKey ? `${env.S3_PUBLIC_BASE_URL}/${row.logoKey}` : null,
      },
    };
  });
```
- `apps/api/src/db.ts:192-194`
```ts
  // Assign orphaned assets and settings to the default org
  await currentPool.query('UPDATE assets SET org_id = ? WHERE org_id IS NULL', [defaultOrgId]);
  await currentPool.query('UPDATE settings SET org_id = ? WHERE org_id IS NULL', [defaultOrgId]);
```

---

### `BUG-11` [High] Hardcoded `ACL: 'public-read'` in API Upload Routes Breaks R2 / ACL-Disabled Buckets (+ Uncaught Logo Delete & Stale AI DB)

**Problem**:
1. While `@hovod/worker` respects `S3_PUBLIC_ACL=false` for Cloudflare R2 and ACL-less S3 buckets (`apps/worker/src/s3.ts:56, 109`), `apps/api` omits `S3_PUBLIC_ACL` from `env.ts` and hardcodes `ACL: 'public-read'` in **4 S3 upload endpoints**: custom thumbnail upload (`assets.ts:600`), transcript JSON (`assets.ts:701`), subtitles VTT (`assets.ts:711`), chapters JSON (`assets.ts:738`), and org logo upload (`settings.ts:128`). On buckets with Object Ownership = BucketOwnerEnforced or R2, every one of these requests throws `AccessControlListNotSupported` (`500`).
2. `DELETE /v1/settings/logo` (`settings.ts:148-151`) awaits `DeleteObjectCommand` without `.catch()` (unlike `assets.ts:620`), so deleting a logo fails if the S3 object was already removed.
3. Manual `PATCH /v1/assets/:id/transcript` and `PATCH /v1/assets/:id/chapters` upload to S3 without ensuring an `ai_jobs` row records `subtitlesPath`/`chaptersPath`, so `GET /v1/playback/:playbackId` (`playback.ts:149-155`) hides manually uploaded transcripts/chapters when `latestAiJob` is absent or skipped.

**Evidence**:
- `apps/api/src/routes/assets.ts:595-601, 696-712, 733-739`
```ts
      await s3Client.send(new PutObjectCommand({
        Bucket: env.S3_BUCKET,
        Key: thumbnailKey,
        Body: buffer,
        ContentType: contentType,
        ACL: 'public-read',
      }));
```
```ts
    await s3Client.send(new PutObjectCommand({
      Bucket: env.S3_BUCKET,
      Key: `${prefix}/${S3_PATHS.AI_TRANSCRIPT}`,
      Body: JSON.stringify(transcript, null, 2),
      ContentType: 'application/json',
      ACL: 'public-read',
    }));
```
- `apps/api/src/routes/settings.ts:123-129, 148-153`
```ts
      await s3Client.send(new PutObjectCommand({
        Bucket: env.S3_BUCKET,
        Key: logoKey,
        Body: buffer,
        ContentType: contentType,
        ACL: 'public-read',
      }));
```
```ts
    await s3Client.send(new DeleteObjectCommand({
      Bucket: env.S3_BUCKET,
      Key: row.logoKey,
    }));

    await db.update(settings).set({ logoKey: null }).where(eq(settings.id, row.id));
```
- `apps/worker/src/s3.ts:56` (proper guard present only in worker):
```ts
export const publicAcl: 'public-read' | undefined = env.S3_PUBLIC_ACL ? 'public-read' : undefined;
```

---

### `BUG-12` [High] `S3_PUBLIC_BASE_URL` Defaults to `'/local-storage'` Without Production Validation

**Problem**:
`S3_PUBLIC_BASE_URL` defaults to `'/local-storage'` in `apps/api/src/env.ts:40` and is **not** included in `PRODUCTION_REQUIRED` (`env.ts:20-27`). In `NODE_ENV=production`, `apps/api/src/index.ts:201` disables `/local-storage/*` routes (`if (!isProduction)`). Outside Docker's `hovod-stage2-hook` (which manually checks `S3_PUBLIC_BASE_URL` at line 46), native `NODE_ENV=production` deployments missing `S3_PUBLIC_BASE_URL` boot successfully and silently emit broken `/local-storage/...` playback manifests, thumbnails, and logos.

**Evidence**:
- `apps/api/src/env.ts:20-27, 40`
```ts
const PRODUCTION_REQUIRED = [
  'DATABASE_URL',
  'REDIS_URL',
  'S3_ENDPOINT',
  'S3_BUCKET',
  'S3_ACCESS_KEY_ID',
  'S3_SECRET_ACCESS_KEY',
] as const;
...
  S3_PUBLIC_BASE_URL: z.string().default('/local-storage'),
```
- `apps/api/src/index.ts:201`
```ts
if (!isProduction) {
  app.register(async function localStorageRoutes(scope) {
```
- `docker/rootfs/etc/s6-overlay/scripts/hovod-stage2-hook:46`
```bash
[ "$ROLE" != "worker" ] && require S3_PUBLIC_BASE_URL
```

---

### `BUG-13` [Medium] `AI_ENABLED` Env Default Mismatch, Inaccurate `/v1/config` Reporting & Stale Subtitle Cleanup

**Problem**:
1. `AI_ENABLED` defaults to `'false'` in `apps/api/src/env.ts:98`, while defaulting to `'true'` in `apps/worker/src/env.ts:36`.
2. `apps/api/src/routes/health.ts:39` reports `chaptersAvailable: !!env.LLM_PROVIDER && !!env.LLM_API_KEY` without checking `env.AI_ENABLED` or `env.LLM_MODEL` (`LLM_MODEL` isn't even declared in `apps/api/src/env.ts`), whereas the worker (`provider-factory.ts:14-16`) strictly requires `LLM_MODEL` too. Thus the UI advertises chapter generation even when `LLM_MODEL` is missing and the worker will skip it.
3. Re-processing an existing asset with `subtitles: false` (`apps/worker/src/ai/process.ts:103-105`, `apps/worker/src/index.ts:536-540`) skips writing a new `subtitles.vtt` but never deletes a stale `playback/{id}/ai/subtitles.vtt` from S3.

**Evidence**:
- `apps/api/src/env.ts:98-102`
```ts
  AI_ENABLED: z.string().default('false').transform((v) => v === 'true'),
  WHISPER_API_URL: z.string().optional(),
  WHISPER_API_KEY: z.string().optional(),
  LLM_PROVIDER: z.string().optional(),
  LLM_API_KEY: z.string().optional(),
```
- `apps/worker/src/env.ts:32-36`
```ts
  LLM_PROVIDER: z.enum(['openai', 'anthropic', 'groq', 'custom']).optional(),
  LLM_API_KEY: z.string().optional(),
  LLM_MODEL: z.string().optional(),
  LLM_API_URL: z.string().url().optional(),
  AI_ENABLED: z.string().default('true').transform((v) => v === 'true'),
```
- `apps/api/src/routes/health.ts:38-39`
```ts
      aiAvailable: env.AI_ENABLED && !!env.WHISPER_API_URL && !!env.WHISPER_API_KEY,
      chaptersAvailable: !!env.LLM_PROVIDER && !!env.LLM_API_KEY,
```
- `apps/worker/src/ai/provider-factory.ts:14-16`
```ts
export function isChapteringConfigured(): boolean {
  return !!env.LLM_PROVIDER && !!env.LLM_API_KEY && !!env.LLM_MODEL;
}
```

---

### `BUG-14` [High] Public Video Download 404s on All URL-Imported Videos & Serves Raw Uploads Instead of `download.mp4`

**Problem**:
URL-imported videos leave `asset.sourceKey` as `null` (`assets.ts:404`). Meanwhile, the worker remuxes a faststart MP4 at `playback/{id}/download.mp4` for **all** ready videos (`worker/src/index.ts:670-672`), and admin `/v1/assets/:id/download` checks `playback/{id}/download.mp4` (`assets.ts:642`). However, the public download route `GET /v1/playback/:playbackId/download` (`playback.ts:184-189`) ignores `playback/{id}/download.mp4` and exclusively checks `asset.sourceKey`. This causes **100% of URL-imported public videos to fail download with `404 No source file available`** even when `allowDownload: true` is enabled.

**Evidence**:
- `apps/api/src/routes/assets.ts:402-405`
```ts
    await db
      .update(assets)
      .set({ sourceType: SOURCE_TYPE.URL, sourceUrl: body.sourceUrl, status: ASSET_STATUS.UPLOADED, errorMessage: null })
      .where(and(eq(assets.id, asset.id), eq(assets.orgId, request.orgId!)));
```
- `apps/api/src/routes/playback.ts:179-193`
```ts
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
```
- `apps/worker/src/index.ts:669-672`
```ts
    /* One downloadable MP4 from the highest rung (fast remux, no re-encoding) */
    const highest = ladder[ladder.length - 1];
    try {
      await createDownloadableMp4(outputDir, highest, probe.duration);
```

---

### `BUG-15` [Medium] Broken Public Catalog Pagination (Cursor Mode Switch, `500` Candidate Cap & `60`-Item Frontend Limit)

**Problem**:
1. In `GET /v1/public/videos` (`public.ts:272-306`), the SQL keyset pagination branch is only entered `if (query.cursor)` parses as a keyset cursor. Because page 1 has **no** cursor, every page-1 request falls through to the offset branch (`L309-386`) and emits `encodeOffsetCursor` — meaning the keyset cursor branch is unreachable dead code.
2. The fallback path (`public.ts:321`) caps SQL candidates at `.limit(500)` ordered by `createdAt DESC` *before* search, category, `popular`, or `top` filtering/sorting in JavaScript. Videos older than the newest 500 become invisible in search/categories/popular lists.
3. On the frontend, `apps/user/src/pages/BrowsePage.tsx:43, 109, 158-162` fetches once with `limit: 60` (`FETCH_LIMIT = 60`) and ignores `res.pagination.hasMore` / `res.pagination.nextCursor`, making videos beyond item 60 unreachable.

**Evidence**:
- `apps/api/src/routes/public.ts:272-275, 316-322`
```ts
    // Fast SQL keyset path when sorting newest without search or category filters
    if (query.sort === 'newest' && !categorySlug && !qNeedle) {
      if (query.cursor) {
        const cursor = parseKeysetCursor(query.cursor);
        if (cursor) {
          ...
```
```ts
    const candidateRows = await db
      .select(PUBLIC_ASSET_COLUMNS)
      .from(assets)
      .where(and(...conditions))
      .orderBy(desc(assets.createdAt), desc(assets.id))
      .limit(500);
```
- `apps/user/src/pages/BrowsePage.tsx:43, 102-115, 158-162`
```ts
const FETCH_LIMIT = 60;
const PER_PAGE = 12;
...
    fetchPublicVideos(
      {
        ...
        limit: FETCH_LIMIT,
      },
      controller.signal,
    )
      .then((res) => {
        setVideos(res.data);
```
```ts
  const totalItems = videos.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / PER_PAGE));
```

---

### `BUG-16` [Low] Quality Labels Collapsed (`720p`/`1080p`/`1440p` Overwritten to `'HD'`) & Worker 32-Bit Clamping

**Problem**:
1. Although `formatMaxQualityLabel()` distinguishes resolutions (`720p`, `1080p`, `1440p`, `4K`), both `public.ts:141-143` and `playback.ts:94-96` collapse `720p`, `1080p`, and `1440p` into generic `'HD'`, erasing exact resolution badges in production.
2. `apps/worker/src/index.ts:663` clamps `renditions.fileSizeBytes` to `MAX_INT32` (`2_147_483_647`) even though `packages/db/src/schema.ts:38` uses `bigint('file_size_bytes', { mode: 'number' })`, misreporting rendition sizes above ~2 GB.

**Evidence**:
- `apps/api/src/routes/public.ts:138-143`
```ts
    const computedQuality = formatMaxQualityLabel(maxHeight);
    const maxQuality =
      meta.qualityLabel ||
      (computedQuality === '1080p' || computedQuality === '1440p' || computedQuality === '720p'
        ? 'HD'
        : computedQuality);
```
- `apps/api/src/routes/playback.ts:91-97`
```ts
    const computedQuality = formatMaxQualityLabel(maxHeight);
    const qualityLabel =
      demoMeta.qualityLabel ||
      (computedQuality === '1080p' || computedQuality === '1440p' || computedQuality === '720p'
        ? 'HD'
        : computedQuality) ||
      'HD';
```
- `apps/worker/src/index.ts:663` & `packages/db/src/schema.ts:38`
```ts
// apps/worker/src/index.ts:663
        fileSizeBytes: Math.min(output.segmentBytes, MAX_INT32),
// packages/db/src/schema.ts:38
  fileSizeBytes: bigint('file_size_bytes', { mode: 'number' }),
```

---

### `BUG-17` [Medium] Direct Upload `UPLOAD_DIR` Default Mismatch & Multi-Host Failure in Worker

**Problem**:
`apps/api//src/env.ts:51` defaults `UPLOAD_DIR` to `'/tmp/hovod/uploads'`, whereas `apps/worker/src/env.ts:15` defaults `UPLOAD_DIR` to `'/data/uploads'`. In addition, `PUT /v1/assets/:id/upload` (`assets.ts:352-380`) writes the uploaded file only to local `UPLOAD_DIR` and sets `sourceKey`, relying on the worker to upload `sourcePath` to S3 **after** transcoding (`worker/src/index.ts:562-574`). When `UPLOAD_DIR` defaults differ or API and Worker scale on separate containers/nodes without shared NFS, worker `resolveSource` fails with `ENOENT` locally and `NoSuchKey` on S3.

**Evidence**:
- `apps/api/src/env.ts:51` vs `apps/worker/src/env.ts:15`
```ts
// apps/api/src/env.ts:51
  UPLOAD_DIR: z.string().default('/tmp/hovod/uploads'),
// apps/worker/src/env.ts:15
  UPLOAD_DIR: z.string().default('/data/uploads'),
```
- `apps/api/src/routes/assets.ts:352-376`
```ts
      const uploadDir = path.join(env.UPLOAD_DIR, asset.id);
      await mkdir(uploadDir, { recursive: true });
      const filePath = path.join(uploadDir, 'input.mp4');
      ...
      const sourceKey = getSourceKey(asset.id);
      const updateResult = await db.update(assets)
        .set({ sourceKey, status: ASSET_STATUS.UPLOADED })
```
- `apps/worker/src/index.ts:561-570`
```ts
  /* Upload original source to S3 for download feature */
  if (asset.sourceKey && cleanupSourceDir) {
    try {
      console.log('[worker] Uploading source to S3 for archival...');
      await s3.send(new PutObjectCommand({
        Bucket: env.S3_BUCKET,
        Key: asset.sourceKey,
        Body: createReadStream(sourcePath),
        ContentType: 'video/mp4',
      }));
```

---

### `BUG-18` [Medium] Mock-DB `groupBy` Drops `orderBy`/`limit`/`offset` & Raw `pool.query` Silently Returns Empty

**Problem**:
In dev/demo mode (`mock-db.ts`), when a Drizzle query includes `groupBy`, `mock-db.ts:541-557` executes `return results;` immediately—completely skipping `orderBy`, `offset`, and `limit` (`L566-593`). Additionally, `mockPool.query` (`L787-1033`) only matches a fixed set of hardcoded SQL patterns and silently returns `[[], []]` for any unmatched query, masking SQL/query bugs during dev testing.

**Evidence**:
- `apps/api/src/mock-db.ts:541-557`
```ts
      if (groupCols.length > 0) {
        const groups = new Map<string, RowContext[]>();
        for (const ctx of contexts) {
          const key = JSON.stringify(groupCols.map((c) => resolveIdent(ctx, getTableName(c.table), c.name)));
          let arr = groups.get(key);
          if (!arr) {
            arr = [];
            groups.set(key, arr);
          }
          arr.push(ctx);
        }
        const results: Row[] = [];
        for (const grp of groups.values()) {
          results.push(projectRow(projection, grp[0], mainMeta, grp));
        }
        return results;
      }
```

---

### `BUG-19` [High] Vite Dev Server Port Collisions, Missing Proxy Routes, Dev PWA Cache & Prod Demo Stream Bloat

**Problem**:
1. `apps/dashboard/vite.config.ts:32-35` runs on `port: 3000` (colliding directly with `@hovod/api`'s default `PORT=3000`) and defines **zero** `server.proxy` rules.
2. `apps/user/vite.config.ts:94-101` runs on `port: 3002` (colliding with `docker-compose.yml:88` `API_PORT:-3002`), proxies only `/v1` and `/local-storage` (omitting `/local-storage-upload`, `/admin`, `/_admin`, `/embed`, `/_embed`), and enables `VitePWA` `devOptions: { enabled: true }` (`L87-90`) which registers an aggressive service worker during local Vite dev. When the API isn't running on `:3000`, `apps/user` shows `Network request failed. Check your connection.` (also visible in standalone UI preview checks when only Vite runs).
3. `apps/user/public/demo-stream.webm` is placed in `apps/user/public/`, so Vite copies it directly into `apps/user/dist/` and `Dockerfile:125` bundles demo video assets into every production Docker image.

**Evidence**:
- `apps/dashboard/vite.config.ts:32-35`
```ts
  server: {
    host: '0.0.0.0',
    port: 3000,
  },
```
- `apps/user/vite.config.ts:87-101`
```ts
      devOptions: {
        enabled: true,
        type: 'module',
      },
    }),
  ],
  envDir: '../../',
  server: {
    host: '0.0.0.0',
    port: 3002,
    proxy: {
      '/v1': 'http://localhost:3000',
      '/local-storage': 'http://localhost:3000',
    },
  },
```
- `apps/user/public/` contents: includes `demo-stream.webm` copied alongside `Dockerfile:125` (`COPY --from=build /app/apps/user/dist apps/user/dist`).

---

## Master Bug Index (All 19 Verified Defects)

| ID | Severity | Area | Primary Source Reference | Production Impact |
|---|---|---|---|---|
| `BUG-01` | Critical | Paywall / Monetization | `apps/user/src/pages/WatchPage.tsx:246`, `playback.ts:120`, `assets.ts:536` | Fake `localStorage` paywall; raw stream URLs exposed; admins cannot price videos in prod |
| `BUG-02` | High | Ratings & Likes | `public.ts:147`, `playback.ts:100`, `WatchPage.tsx:224,600` | Hardcoded `95%`/`96%` ratings; fake like counts; likes not persisted server-side |
| `BUG-03` | Medium | Account Library | `apps/user/src/lib/preferences.ts:4-7`, `LibraryPage.tsx:50` | History, Watch Later, Liked, Unlocked are browser-local only (no DB sync) |
| `BUG-04` | Medium | Categories & Sidebar | `CategoryStrip.tsx:3`, `VideoSettingsModal.tsx:15`, `App.tsx:145` | `Tech` vs `Technology` mismatch; `Featured`/`Paid` empty in fresh production |
| `BUG-05` | Low | Footer & Dead Code | `apps/user/src/App.tsx:204-214`, `apps/user/src/components/sections/` | `About/Terms/Privacy/Contact` link to `/settings`; unused section files remain |
| `BUG-06` | High | Multi-Domain Admin Links | `App.tsx:253`, `AuthModal.tsx:158,352`, `portal-routing.ts:204` | `/admin/*` links return `404` under `ADMIN_URL`; shown to `'member'` users |
| `BUG-07` | Critical | Auth & Private Playback | `auth-session.ts:110`, `apps/user/src/lib/api.ts:175`, `playback.ts:15` | Cookie scoped to `/v1/auth` + missing Bearer header breaks private playback & `canEdit` |
| `BUG-08` | Low | Comment Form Sync | `apps/user/src/pages/WatchPage.tsx:107`, `auth.tsx:140` | Comment author name/email stays stale after signing in via `AuthModal` |
| `BUG-09` | Medium | Emoji Reactions | `apps/dashboard/src/components/WatchPage.tsx:132`, `ReactionBar.tsx:9` | Admin/Embed WatchPage posts reactions as comments instead of `/reactions` |
| `BUG-10` | High | Public Org Branding | `apps/api/src/routes/settings.ts:59-68`, `db.ts:194` | `/v1/settings/public` queries `org_id IS NULL` and ignores saved org theme/color/logo |
| `BUG-11` | High | S3/R2 ACLs & AI Routes | `assets.ts:600,701,711,738`, `settings.ts:128,148` | Hardcoded `ACL: 'public-read'` breaks R2/ACL-less buckets; logo delete lacks error fallback |
| `BUG-12` | High | Production Env Guard | `apps/api/src/env.ts:20-27,40`, `index.ts:201` | `S3_PUBLIC_BASE_URL` defaults to `/local-storage` (404 in prod) without validation |
| `BUG-13` | Medium | AI Env & Cleanup | `api/env.ts:98`, `health.ts:39`, `ai/process.ts:103` | `AI_ENABLED` default mismatch; `LLM_MODEL` unchecked in `/v1/config`; stale VTT left in S3 |
| `BUG-14` | High | Public Video Download | `apps/api/src/routes/playback.ts:184`, `assets.ts:404` | URL-imported videos have `sourceKey: null`, causing public download to 404 instead of `download.mp4` |
| `BUG-15` | Medium | Public Catalog Pagination | `public.ts:272-321`, `BrowsePage.tsx:43,109,158` | Dead keyset cursor branch; `500`-row cap before filtering; frontend stops at 60 videos |
| `BUG-16` | Low | Quality Labels & Sizes | `public.ts:141`, `playback.ts:94`, `worker/index.ts:663` | `720p`/`1080p`/`1440p` collapsed to `'HD'`; `fileSizeBytes` clamped to 32-bit int |
| `BUG-17` | Medium | Upload Storage Sync | `api/env.ts:51`, `worker/env.ts:15`, `assets.ts:352` | Mismatched `UPLOAD_DIR` defaults & local-only upload staging breaks split API/Worker |
| `BUG-18` | Medium | Mock-DB Parity | `apps/api/src/mock-db.ts:541-557,787` | `groupBy` skips `orderBy`/`limit`/`offset`; unmatched raw SQL silently returns empty |
| `BUG-19` | High | Vite Dev & Prod Image | `dashboard/vite.config.ts:34`, `user/vite.config.ts:87,96`, `Dockerfile:125` | Port collisions (`3000`/`3002`), missing proxies, dev SW caching, `demo-stream.webm` in prod |

---

## Phase Assignment & Exact Scope-Lock Summary

Every bug in this report (`BUG-01`..`BUG-19`) is matched against `notes/000-baseline-freeze.md` and mapped to **5 strictly Scope-Locked Phases** (full patch blueprints in `notes/002-phase-roadmap.md`):

1. **Phase 01 — Runtime Config, Vite Proxies, Storage ACLs & Upload Sync** (`BUG-11`, `BUG-12`, `BUG-17`, `BUG-19`)
   - **Scope Lock**: `apps/api/src/{env,s3,index}.ts`, `apps/api/src/routes/{assets,settings}.ts`, `apps/worker/src/{env,index}.ts`, `apps/dashboard/vite.config.ts`, `apps/user/{vite.config.ts,public/demo-stream.webm}`, `.env.example` / env docs.
2. **Phase 02 — Auth Session Scope, Private Playback Access & Admin Routing** (`BUG-06`, `BUG-07`, `BUG-08`, plus `apps/user` `RootErrorBoundary`)
   - **Scope Lock**: `apps/api/src/services/auth-session.ts`, `apps/api/src/routes/{health,playback,comments}.ts`, `apps/user/src/{main,App}.tsx`, `apps/user/src/lib/{api,auth}.tsx`, `apps/user/src/components/AuthModal.tsx`, `apps/user/src/pages/WatchPage.tsx` (comment author sync only).
3. **Phase 03 — Backend Engines: Public Branding, Downloads, Worker/AI & Mock-DB Parity** (`BUG-10`, `BUG-13`, `BUG-14`, `BUG-16`, `BUG-18`)
   - **Scope Lock**: `apps/api/src/{env,mock-db}.ts`, `apps/api/src/routes/{settings,health,playback,public}.ts`, `apps/worker/src/{index,s3,ai/process}.ts`, env docs.
4. **Phase 04 — Unified Categories, Reactions, Catalog Pagination & Portal Polish** (`BUG-04`, `BUG-05`, `BUG-09`, `BUG-15`)
   - **Scope Lock**: `packages/db/src/constants.ts`, `apps/api/src/{routes/public,services/public-catalog}.ts`, `apps/dashboard/src/components/{WatchPage,ReactionBar,VideoSettingsModal}.tsx`, `apps/user/src/{App,pages/BrowsePage,pages/InfoPage,components/ui/CategoryStrip}.tsx`, remove unused `apps/user/src/components/sections/*`.
5. **Phase 05 — Real Monetization / Paywall, Live Ratings & Account Library Sync** (`BUG-01`, `BUG-02`, `BUG-03`)
   - **Scope Lock**: `packages/db/src/{schema,constants}.ts`, `packages/db/migrations/0008_monetization_and_viewer_library.sql`, `apps/api/src/{mock-db,routes/assets,routes/playback,routes/public,routes/billing,routes/viewer}.ts`, `docs/api-reference.md`, `apps/dashboard/src/components/VideoSettingsModal.tsx`, `apps/user/src/lib/{api,preferences}.ts`, `apps/user/src/pages/{WatchPage,LibraryPage}.tsx`.

### Companion Documentation Suite (`notes/`)
- `notes/000-baseline-freeze.md` — Baseline freeze, workspace contracts, frozen migrations `0001..0007`, baseline CLI checks.
- `notes/001-production-forensic-audit.md` — This full source-verified forensic audit (`19` bugs).
- `notes/002-phase-roadmap.md` — A–Z Phase 01–05 roadmap, exact code patch specs, scope locks, and verification criteria.
- `notes/003-phase-progress-log.md` — Phase completion ledger & untouched-scope checklist.
- `notes/004-error-handling.md` — Existing error handlers + missing resilience gaps (`ERR-01`..`ERR-10`).
- `notes/005-actual-implements.md` — Production vs. Demo feature reality ledger.

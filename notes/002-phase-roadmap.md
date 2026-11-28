# 002 — A–Z Step-by-Step Bugfix & Production Readiness Roadmap

> **Total Scope**: **19 Verified Bugs** (`BUG-01`..`BUG-19`) organized into **5 Sequential, Scope-Locked Phases**.  
> **Rule**: Execute phases strictly in order (`Phase 01` → `Phase 05`). Never edit files outside the active Phase's **Allowed Scope** without logging a justified exception in `003-phase-progress-log.md`.

---

## Phase Overview Map

| Phase | Title | Target Bugs | Key Outcome |
|---|---|---|---|
| **Phase 01** | Runtime Config, Vite Proxies, Storage ACLs & Upload Sync | `BUG-11`, `BUG-12`, `BUG-17`, `BUG-19` | Clean dev ports/proxies, R2/ACL-less S3 compatibility, safe prod env validation, clean prod Docker bundle |
| **Phase 02** | Auth Session Scope, Private Playback Access & Admin Routing | `BUG-06`, `BUG-07`, `BUG-08` | Signed-in owners can play/edit private videos in `apps/user`; role-safe & `ADMIN_URL`-aware studio links |
| **Phase 03** | Backend Engines: Public Branding, Downloads, Worker/AI & Mock-DB | `BUG-10`, `BUG-13`, `BUG-14`, `BUG-16`, `BUG-18` | Org theme/logo on public routes, working downloads for URL-imported videos, AI config/VTT cleanup, `mock-db` accuracy |
| **Phase 04** | Unified Categories, Cross-Portal Reactions, Pagination & Polish | `BUG-04`, `BUG-05`, `BUG-09`, `BUG-15` | Synced category slugs & real `/reactions` in Dashboard, full SQL catalog pagination past 60/500 items, real info routes |
| **Phase 05** | Real Monetization / Paywall, Live Ratings & Account Library Sync | `BUG-01`, `BUG-02`, `BUG-03` | Server-enforced paid video checkout & stream gating, DB-backed likes/ratings, account-synced History/Watch Later/Liked |

---

## Phase 01 — Runtime Config, Vite Proxies, S3/R2 ACLs & Upload Storage Sync

### Targets
- `BUG-11` (`apps/api/src/routes/assets.ts:600,701,711,738`, `apps/api/src/routes/settings.ts:128,148`)
- `BUG-12` (`apps/api/src/env.ts:20-27,40`)
- `BUG-17` (`apps/api/src/env.ts:51`, `apps/worker/src/env.ts:15`, `apps/api/src/routes/assets.ts:352-380`)
- `BUG-19` (`apps/dashboard/vite.config.ts:32-35`, `apps/user/vite.config.ts:87-101`, `apps/user/public/demo-stream.webm`)

### Scope Lock
- **Allowed Files**:
  - `apps/api/src/env.ts`, `apps/api/src/s3.ts`, `apps/api/src/routes/assets.ts`, `apps/api/src/routes/settings.ts`
  - `apps/worker/src/env.ts`, `apps/worker/src/index.ts`
  - `apps/dashboard/vite.config.ts`, `apps/user/vite.config.ts`
  - `apps/user/public/demo-stream.webm` (relocate or exclude from production `dist` build), `.env.example`, env docs needed by `check:env-docs`
- **Forbidden / Untouched**:
  - `packages/db/migrations/*`, `apps/user/src/pages/*`, `apps/user/src/components/ui/*`, `apps/api/src/routes/public.ts`, `apps/api/src/routes/playback.ts`, auth flows.

### Exact Code Patch Specification
1. **API S3 ACL & Error Safety (`BUG-11`)**:
   - Add `S3_PUBLIC_ACL: bool('true')` to `apps/api/src/env.ts` (matching `apps/worker/src/env.ts:14`) and export `publicAcl` from `apps/api/src/s3.ts`.
   - Replace hardcoded `ACL: 'public-read'` with `...(publicAcl ? { ACL: publicAcl } : {})` at `apps/api/src/routes/assets.ts:600,701,711,738` and `apps/api/src/routes/settings.ts:128`.
   - Wrap `s3Client.send(new DeleteObjectCommand(...))` in `DELETE /v1/settings/logo` (`settings.ts:148-151`) with `.catch(() => {})` so stale/missing S3 objects do not block DB cleanup.
   - When `PATCH /v1/assets/:id/transcript` or `/chapters` uploads manual AI tracks, upsert/update `ai_jobs` metadata paths so `GET /v1/playback/:playbackId` reflects manually uploaded VTT/chapters even if automated AI did not run.
2. **Production `S3_PUBLIC_BASE_URL` Validation (`BUG-12`)**:
   - In `apps/api/src/env.ts:107-121` (`superRefine` when `isProd`), fail startup if `values.S3_PUBLIC_BASE_URL.trim() === '' || values.S3_PUBLIC_BASE_URL === '/local-storage'` (because `/local-storage` is disabled in production at `apps/api/src/index.ts:201`).
3. **Upload Staging & `UPLOAD_DIR` Alignment (`BUG-17`)**:
   - Align `UPLOAD_DIR` default between `apps/api/src/env.ts:51` and `apps/worker/src/env.ts:15` (use `/data/uploads` or configurable path with fallback), **and** in `PUT /v1/assets/:id/upload` (`apps/api/src/routes/assets.ts:352-380`), stream/upload `sourceKey` to S3 directly when `!isMockS3()` (or fallback gracefully) so split API + Worker containers never hit `ENOENT` + `NoSuchKey`.
4. **Vite Dev Ports, Proxies, SW & Prod Asset Cleanliness (`BUG-19`)**:
   - Assign conflict-free Vite dev ports (`dashboard`: `5174` with proxies for `/v1`, `/local-storage`, `/local-storage-upload`; `user`: `5173` with proxies for `/v1`, `/local-storage`, `/local-storage-upload`, `/admin`, `/_admin`, `/embed`, `/_embed`).
   - Disable `VitePWA` service worker during `vite dev` (`devOptions: { enabled: false }`) so stale SW caches never hijack local development.
   - Exclude/remove `demo-stream.webm` from `apps/user/dist` production build (or only serve/load sample demo media in dev mode).

### Phase 01 Verification
- `npm run check:env-docs && npm run check:endpoints && npm run typecheck && npm run lint && npm run build`
- Confirm `apps/user/dist` contains no `demo-stream.webm`.
- Unit tests (`node --test`) validating `env.ts` production rejection on default `/local-storage` `S3_PUBLIC_BASE_URL` and `publicAcl` toggle.

---

## Phase 02 — Auth Session Scope, Private Playback Access & Admin Routing

### Targets
- `BUG-07` (`apps/api/src/services/auth-session.ts:110`, `apps/user/src/lib/api.ts:175-187`, `apps/api/src/routes/playback.ts:15-27`)
- `BUG-08` (`apps/user/src/pages/WatchPage.tsx:107-109`, `apps/user/src/lib/auth.tsx:139-141`)
- `BUG-06` (`apps/api/src/routes/health.ts:36-57`, `apps/user/src/App.tsx:251-258`, `apps/user/src/components/AuthModal.tsx:156-171,349-357`)

### Scope Lock
- **Allowed Files**:
  - `apps/api/src/services/auth-session.ts`, `apps/api/src/routes/health.ts`, `apps/api/src/routes/playback.ts`, `apps/api/src/routes/comments.ts`
  - `apps/user/src/lib/api.ts`, `apps/user/src/lib/auth.tsx`, `apps/user/src/App.tsx`, `apps/user/src/components/AuthModal.tsx`, `apps/user/src/pages/WatchPage.tsx` (comment identity sync only), `apps/user/src/main.tsx` (RootErrorBoundary addition)
- **Forbidden / Untouched**:
  - Paywall UI (`WatchPage.tsx:450-478`), `BrowsePage.tsx`, `LibraryPage.tsx`, `apps/worker/*`, `packages/db/*`.

### Exact Code Patch Specification
1. **Attach Bearer Token & Broaden Auth Validation (`BUG-07`)**:
   - In `apps/user/src/lib/api.ts:175-187` (`requestJson`), read `getPortalMemoryToken()` and attach `Authorization: Bearer <token>` when absent so `/v1/playback/*` and `/v1/playback/*/comments|reactions|download` authenticate signed-in users immediately.
   - Update `SESSION_COOKIE_NAME` cookie path in `apps/api/src/services/auth-session.ts:110,117` from `Path=/v1/auth` to `Path=/v1` (still `HttpOnly`) OR keep `/v1` scoped cleanly so playback SSR/API calls also recognize browser session cookies alongside Bearer tokens, AND validate `tokenVersion` inside `resolveViewerCanEditAsset()` (`playback.ts:15-27`) so revoked JWTs cannot bypass `PRIVATE` visibility checks.
2. **Sync Comment Author Form on Sign-In (`BUG-08`)**:
   - In `apps/user/src/pages/WatchPage.tsx:107-109`, consume `user` from `usePortalAuth()` and update `authorName`/`authorEmail` in a `useEffect` whenever `user` signs in (while preserving manually typed edits if `user` is `null`).
3. **Role-Safe & `ADMIN_URL`-Aware Studio Links (`BUG-06`)**:
   - In `apps/api/src/routes/health.ts:36-57` (`/v1/config`), include `adminUrl` (`isDedicatedAdminDomain ? adminUrl : '/admin'`), `isDedicatedAdminDomain`.
   - In `apps/user/src/lib/auth.tsx` + `AuthModal.tsx` + `App.tsx:251-258`, resolve the Admin Studio base URL from `/v1/config` (supporting both single-domain `/admin` and dedicated `ADMIN_URL` subdomain), and hide Admin Studio / Upload Studio links from `'member'` roles (only show to `'owner'` / `'admin'`, or show appropriate message for viewers).
4. **User Portal Resilience (`004-error-handling`)**:
   - Add a `RootErrorBoundary` wrapper in `apps/user/src/main.tsx` (matching `apps/dashboard/src/main.tsx:29-59`).

### Phase 02 Verification
- `npm run typecheck && npm run lint && npm run build`
- Unit + integration tests verifying: signed-in org owner gets `200` + `canEdit: true` on `PRIVATE` asset; revoked `tokenVersion` returns `404`; `ADMIN_URL` mode resolves correct studio URL without hitting `404` on main host.

---

## Phase 03 — Backend Engines: Public Branding, Downloads, Worker/AI & Mock-DB Parity

### Targets
- `BUG-10` (`apps/api/src/routes/settings.ts:59-68`)
- `BUG-13` (`apps/api/src/env.ts:98-102`, `apps/api/src/routes/health.ts:38-39`, `apps/worker/src/ai/process.ts:103-105`, `apps/worker/src/index.ts:536-540`)
- `BUG-14` (`apps/api/src/routes/playback.ts:179-194`)
- `BUG-16` (`apps/api/src/routes/public.ts:140-143`, `apps/api/src/routes/playback.ts:92-97`, `apps/worker/src/index.ts:48,663`)
- `BUG-18` (`apps/api/src/mock-db.ts:541-557,787-1033`)

### Scope Lock
- **Allowed Files**:
  - `apps/api/src/routes/settings.ts`, `apps/api/src/routes/health.ts`, `apps/api/src/routes/playback.ts`, `apps/api/src/routes/public.ts`, `apps/api/src/env.ts`, `apps/api/src/mock-db.ts`
  - `apps/worker/src/index.ts`, `apps/worker/src/ai/process.ts`, `apps/worker/src/s3.ts`
  - `.env.example` / docs if env vars mirror worker (`LLM_MODEL`, `LLM_API_URL`, `WHISPER_MODEL`)
- **Forbidden / Untouched**:
  - `apps/user/src/*`, `apps/dashboard/src/*`, `packages/db/migrations/*`.

### Exact Code Patch Specification
1. **Fix Org Branding on `GET /v1/settings/public` (`BUG-10`)**:
   - Accept optional `?orgId=` or `?playbackId=` query param, else fall back cleanly to the primary/first organization settings row (or `org_id IS NULL` legacy row if present) instead of strictly `WHERE org_id IS NULL`, so default org branding, dark/light default theme, `primaryColor`, and `logoUrl` apply globally on the public portal.
2. **Fix Public Download for URL-Imported Videos (`BUG-14`)**:
   - In `GET /v1/playback/:playbackId/download` (`playback.ts:184-194`), mirror the candidate resolution logic from `assets.ts:639-654`: check `playback/${asset.id}/download.mp4` via `HeadObjectCommand` first (preferred faststart remuxed MP4 created for *every* asset including URL imports), then fall back to `asset.sourceKey`, and return `404` only if neither exists in S3.
3. **Align AI Config, `/v1/config` Capabilities & Stale Subtitle Cleanup (`BUG-13`)**:
   - Declare `WHISPER_MODEL`, `LLM_MODEL`, `LLM_API_URL` in `apps/api/src/env.ts` (matching `apps/worker/src/env.ts`), align `AI_ENABLED` semantics, and report `chaptersAvailable: env.AI_ENABLED && !!env.LLM_PROVIDER && !!env.LLM_API_KEY && !!env.LLM_MODEL` in `apps/api/src/routes/health.ts:39`.
   - In `apps/worker/src/index.ts` / `apps/worker/src/ai/process.ts`, when `aiOptions?.subtitles === false` on re-process, explicitly delete stale `${S3_PATHS.PLAYBACK_PREFIX}/${asset.id}/${S3_PATHS.AI_SUBTITLES}` from S3 and clear `subtitlesPath: null` on the new `ai_jobs` row.
4. **Preserve Exact Quality Labels & 64-bit File Sizes (`BUG-16`)**:
   - Remove the `'1080p' | '1440p' | '720p' -> 'HD'` collapse in `public.ts:141-143` and `playback.ts:94-96` so `formatMaxQualityLabel()` displays true resolution labels (`4K`, `1440p`, `1080p`, `720p`, `480p`, `360p`).
   - Stop clamping `renditions.fileSizeBytes` to `MAX_INT32` at `apps/worker/src/index.ts:663` (`schema.ts:38` is `bigint`).
5. **Fix `mock-db` `groupBy` Ordering/Pagination & Query Warnings (`BUG-18`)**:
   - Move `groupBy` execution before `orderBy` / `offsetVal` / `limitVal` or apply sort/slice on grouped `results` in `apps/api/src/mock-db.ts:541-594`, and log an explicit debug/warning notice instead of silently swallowing unknown SQL strings in `mockPool.query`.

### Phase 03 Verification
- `npm run check:env-docs && npm run check:endpoints && npm run typecheck && npm run lint`
- Unit tests for `playback/download` key fallback (`download.mp4` vs `sourceKey`), `mock-db` `groupBy + orderBy + limit`, and `/v1/settings/public` resolution.

---

## Phase 04 — Unified Categories, Reactions, Catalog Pagination & Portal Polish

### Targets
- `BUG-09` (`apps/dashboard/src/components/WatchPage.tsx:132-153`, `apps/dashboard/src/components/ReactionBar.tsx:9-25`)
- `BUG-04` (`apps/user/src/components/ui/CategoryStrip.tsx:3-20`, `apps/dashboard/src/components/VideoSettingsModal.tsx:15-24`, `apps/user/src/App.tsx:145-170`)
- `BUG-15` (`apps/api/src/routes/public.ts:272-386`, `apps/user/src/pages/BrowsePage.tsx:43,109,158-162`)
- `BUG-05` (`apps/user/src/App.tsx:204-214`, `apps/user/src/components/sections/{Hero,Features,Pricing}.tsx`)

### Scope Lock
- **Allowed Files**:
  - `packages/db/src/constants.ts` (shared suggested categories & slugs)
  - `apps/api/src/routes/public.ts`, `apps/api/src/services/public-catalog.ts`
  - `apps/dashboard/src/components/WatchPage.tsx`, `apps/dashboard/src/components/ReactionBar.tsx`, `apps/dashboard/src/components/VideoSettingsModal.tsx`
  - `apps/user/src/App.tsx`, `apps/user/src/pages/BrowsePage.tsx`, `apps/user/src/pages/InfoPage.tsx` (new clean informational view for `/about`, `/terms`, `/privacy`, `/contact`), `apps/user/src/components/ui/CategoryStrip.tsx`, removal of unused `apps/user/src/components/sections/{Hero,Features,Pricing}.tsx`
- **Forbidden / Untouched**:
  - `packages/db/migrations/*`, `apps/worker/*`, paywall/likes DB monetization logic (reserved for Phase 05).

### Exact Code Patch Specification
1. **Unify Dashboard & User Portal Reactions (`BUG-09`)**:
   - Update `apps/dashboard/src/components/ReactionBar.tsx` + `apps/dashboard/src/components/WatchPage.tsx:132-153` to toggle real reaction keys (`'fire' | 'heart' | 'laugh' | 'clap' | 'mindblown' | 'sad'`) via `GET/POST /v1/playback/:playbackId/reactions` (using session ID + error toast feedback on failure instead of `.catch(() => {})`), completely stopping emoji comment spam in `POST /comments`.
2. **Unify Categories & Sidebar Destinations (`BUG-04`)**:
   - Define canonical shared category taxonomy in `@hovod/db/constants` consumed by both `VideoSettingsModal.tsx` and `CategoryStrip.tsx` (e.g. `Technology`, `Education`, `Tutorials`, `Design`, `Gaming`, `Music`, `Entertainment`, `Documentary`, `Science`, `Sports`, `Travel`, `Food`) plus alias resolution (`tech -> technology`) in `public.ts` so nothing misses.
   - Fix Sidebar links in `apps/user/src/App.tsx`: ensure `Library` is either a crisp section header or highlights accurately on `/history`/`/watch-later`/`/liked`, and map `Featured` / `Trending` / `Top Rated` to active catalog queries rather than dead tags.
3. **Fix Full SQL Catalog Pagination (`BUG-15`)**:
   - In `apps/api/src/routes/public.ts:272-306`, run the fast keyset SQL query on **page 1** as well (`!query.cursor || parseKeysetCursor(query.cursor)`) whenever `sort === 'newest' && !categorySlug && !qNeedle`, emitting `makeKeysetCursor(last.createdAt, last.id)`.
   - For filtered/sorted catalog paths (`L309-386`), replace the arbitrary `.limit(500)` cutoff with SQL-level `COUNT(*)` / `WHERE` filtering (and clean SQL/batched hydration) so catalogs >500 videos paginate accurately without truncating older videos.
   - In `apps/user/src/pages/BrowsePage.tsx`, switch from single `FETCH_LIMIT = 60` client-only slicing to true server-backed page/cursor pagination (`limit = 12` or `24` per request driven by `res.pagination.hasMore`, `nextCursor`, and `total`).
4. **Real Informational Routes & Dead Scaffold Removal (`BUG-05`)**:
   - Replace dummy `/settings` footer destinations (`About`, `Terms`, `Privacy`, `Contact`) with a clean `InfoPage` route (`/about`, `/terms`, `/privacy`, `/contact`) built strictly from `ui/*` primitives.
   - Delete unused scaffold components `apps/user/src/components/sections/{Hero,Features,Pricing}.tsx`.

### Phase 04 Verification
- `npm run check:endpoints && npm run typecheck && npm run lint && npm run build`
- Unit test verifying `public.ts` emits keyset cursor on page 1 AND handles `>60` / `>500` items correctly.
- Playwright browser test verifying Dashboard reaction increments User Portal reaction count (not comments) and `BrowsePage` pagination loads pages `1, 2, 3...` from API.

---

## Phase 05 — Real Monetization / Paywall, Live Ratings & Account Library Sync

### Targets
- `BUG-01` (`apps/user/src/pages/WatchPage.tsx:246-261,450-478`, `apps/api/src/routes/playback.ts:120-157`, `apps/api/src/routes/assets.ts:536-543`, `packages/db/src/schema.ts`)
- `BUG-02` (`apps/api/src/routes/public.ts:147`, `apps/api/src/routes/playback.ts:100`, `apps/user/src/pages/WatchPage.tsx:224-233,600-614`)
- `BUG-03` (`apps/user/src/pages/LibraryPage.tsx`, `apps/user/src/lib/preferences.ts`, `packages/db/src/schema.ts`)

### Scope Lock
- **Allowed Files**:
  - `packages/db/src/schema.ts`, `packages/db/src/constants.ts`, `packages/db/migrations/0008_monetization_and_viewer_library.sql`
  - `apps/api/src/mock-db.ts`, `apps/api/src/routes/{assets,playback,public,billing}.ts`, new `apps/api/src/routes/viewer.ts` (or `/v1/me/*` routes), `docs/api-reference.md`
  - `apps/dashboard/src/components/VideoSettingsModal.tsx` (real price / paid monetization fields)
  - `apps/user/src/lib/{api,preferences}.ts`, `apps/user/src/pages/{WatchPage,LibraryPage}.tsx`
- **Forbidden / Untouched**:
  - `apps/worker/*`, Vite/Docker infra, UI layout shell geometry (`MainLayout`, `Navbar`, `Sidebar`).

### Exact Code Patch Specification
1. **Database Migration `0008_monetization_and_viewer_library.sql` + Schema + `mock-db` Parity**:
   - Add monetization columns on `assets` (or structured validated columns): e.g. `priceCents` (`int('price_cents').notNull().default(0)`), `currency` (`varchar(8).default('usd')`), `tags` (`json`).
   - Add `video_votes` table (`asset_id`, `playback_id`, `voter_key` / `user_id` or `session_id`, `vote` `'like' | 'dislike'`) for real aggregated positive/negative rating % and like counts.
   - Add `viewer_library_items` table (`user_id`, `asset_id`, `playback_id`, `list_type` `'history' | 'watch_later' | 'liked'`, `position_sec`, `updated_at`) for cross-device account sync.
   - Add `video_purchases` table (`id`, `user_id`, `asset_id`, `stripe_checkout_session_id`, `amount_cents`, `status`, `created_at`) for server-verified paid video unlocks.
2. **Server-Side Paid Video Authoring & Playback Entitlement Gating (`BUG-01`)**:
   - Allow Admin Dashboard (`VideoSettingsModal.tsx` -> `PATCH /v1/assets/:id`) to configure real `priceCents` (`0` = free, `>0` = paid), `tags`, and `channelName` safely in production (`assets.ts:536-568`).
   - In `GET /v1/playback/:playbackId` (`playback.ts:120-157`), when `priceCents > 0` and viewer is neither org member (`!canEdit`) nor purchaser (`video_purchases`), redact `manifestUrl`, `ai`, and block `/download` with `402/403`.
   - Provide real purchase flow (`POST /v1/playback/:playbackId/checkout` using Stripe Checkout when configured, or explicit honest error / demo-only toggle strictly gated behind `isDemoAuth && !isProduction`) + webhook fulfillment granting `video_purchases` entitlement.
3. **Real DB-Backed Video Ratings & Likes (`BUG-02`)**:
   - Replace hardcoded `95`/`96%` in `public.ts:147`, `playback.ts:100`, and `WatchPage.tsx` with real aggregated counts from `video_votes` (with honest `No ratings yet` / `0` state when unrated instead of fabricated `96%`).
   - Wire WatchPage `#likeBtn` (and optional dislike/upvote toggle) to `POST /v1/playback/:playbackId/vote` so ratings persist in DB and power real `Top Rated` (`sort=top`) sorting.
4. **Account-Synced History, Watch Later & Liked Videos (`BUG-03`)**:
   - Add `/v1/me/library` (`GET`, `PUT`, `DELETE`) API endpoints for authenticated viewers.
   - Update `apps/user/src/pages/{WatchPage,LibraryPage}.tsx`: sync History / Watch Later / Liked with the backend when signed in, falling back cleanly to `localStorage` only for anonymous visitors (with optional merge on sign-in).

### Phase 05 Verification
- `npm run check:env-docs && npm run check:endpoints && npm run typecheck && npm run lint && npm run build`
- Comprehensive `node:test` + Playwright E2E suite verifying:
  - Paid video returns redacted `manifestUrl: null` before purchase and `403` on `/download`
  - Likes update real DB rating & `Top Rated` catalog order
  - Authenticated user History / Watch Later / Liked persists across fresh browser contexts.

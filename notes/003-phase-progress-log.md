# 003 — Phase Completion & Scope-Lock Ledger

> **Tracking Rule**: After completing each Phase in `notes/002-phase-roadmap.md`, immediately update this log with exact implemented items, modified files, verification outputs, and untouched-module confirmation.

---

## Overall Progress Summary

- **Total Planned Phases**: `5`
- **Completed Phases**: `5 / 5`
- **Remaining Phases**: `0 / 5`
- **Current Phase Status**: **ALL 5 PHASES COMPLETED (`Phase 01` → `Phase 05`)** — Production Readiness Remediation Complete.

---

## Phase Execution Tracker

### Phase 01 — Runtime Config, Vite Proxies, Storage ACLs & Upload Sync
- **Status**: `COMPLETED (2026-11-28)`
- **Target Bugs**: `BUG-11`, `BUG-12`, `BUG-17`, `BUG-19`
- **Implemented Features / Fixes**:
  - Added `S3_PUBLIC_ACL` schema flag to `apps/api/src/env.ts` and `publicAcl` / `resolvePublicAcl` in `apps/api/src/s3.ts`; removed all hardcoded `ACL: 'public-read'` across `apps/api/src/routes/assets.ts` (thumbnail, transcript, subtitles, chapters) and `apps/api/src/routes/settings.ts` (org logo)
  - Guarded `DELETE /v1/settings/logo` S3 deletion (`ERR-02`) and synced `ai_jobs` rows via `syncManualAiJob` on manual transcript/chapters updates
  - Enforced `S3_PUBLIC_BASE_URL` non-empty and non-`/local-storage` validation in `NODE_ENV=production` (`apps/api/src/env.ts`, `ERR-04`)
  - Aligned `UPLOAD_DIR` default to `/data/uploads` across API & Worker, added direct S3 source staging on `PUT /v1/assets/:id/upload` when `!isMockS3()`, taught `mockS3Client` async stream `PutObjectCommand`, and guarded worker archival S3 upload via `HeadObjectCommand`
  - Moved `apps/dashboard` Vite port `3000 -> 5174` (with `/v1`, `/local-storage`, `/local-storage-upload` proxies) and `apps/user` Vite port `3002 -> 5173` (disabled `devOptions` SW, proxied `/v1`, `/local-storage*`, `/demo-stream.webm`, `/admin`, `/_admin`, `/embed`, `/_embed`)
  - Relocated `demo-stream.webm` from `apps/user/public/` to `apps/api/dev-assets/demo-stream.webm` served only when `!isProduction && isDemoAuth` (zero demo media in `apps/user/dist` or production Docker images)
  - Added `unhandledRejection` / `uncaughtException` structured logging hooks in `apps/api/src/index.ts` (`ERR-10`)
- **Actual Modified Files**:
  - `apps/api/src/env.ts`, `apps/api/src/s3.ts`, `apps/api/src/index.ts`, `apps/api/src/routes/assets.ts`, `apps/api/src/routes/settings.ts`
  - `apps/worker/src/index.ts`
  - `apps/dashboard/vite.config.ts`, `apps/user/vite.config.ts`
  - `apps/api/dev-assets/demo-stream.webm` (moved from `apps/user/public/demo-stream.webm`)
  - `apps/api/scripts/test-auth-mode.mts`, `apps/api/scripts/test-phase01-storage.mts`
- **Untouched Scope Verification**: Verified zero edits to `packages/db/*`, `apps/user/src/*`, `apps/dashboard/src/*`, `apps/api/src/routes/{public,playback,auth,comments,analytics,billing}.ts`, and UI styling/layout tokens.
- **Automated Checks**:
  - `npx --yes tsx --test apps/api/scripts/test-auth-mode.mts apps/api/scripts/test-phase01-storage.mts` -> `10/10` pass
  - `npx --yes tsx --test apps/api/scripts/test-portal-routing.mts apps/api/scripts/test-public-catalog.mts` -> `5/5` pass
  - `npm run check:env-docs` & `npm run check:endpoints` -> pass (`0`)
  - `npm run typecheck`, `npm run lint`, `npm run build`, `compile_applet`, `lint_applet` -> pass (`0`)
  - Verified `apps/user/dist` contains zero `demo-stream.webm` and `apps/api/src` + `apps/worker/src` contain zero hardcoded `ACL: 'public-read'`.

---

### Phase 02 — Auth Session Scope, Private Playback Access & Admin Routing
- **Status**: `COMPLETED (2026-11-28)`
- **Target Bugs**: `BUG-06`, `BUG-07`, `BUG-08` (+ `ERR-01`, `ERR-09`)
- **Implemented Features / Fixes**:
  - Updated `buildSessionCookie` and `buildClearSessionCookie` in `apps/api/src/services/auth-session.ts` from `Path=/v1/auth` to `Path=/v1` so HttpOnly session cookies cover `/v1/playback/*` as well as `/v1/auth/*`
  - Attached in-memory `Authorization: Bearer` token in `apps/user/src/lib/api.ts` `requestJson` (`getPortalMemoryToken()`) for authenticated playback, download, comments, and reactions requests (`BUG-07`, `ERR-09`)
  - Made `resolveViewerCanEditAsset` async with live `users.tokenVersion` DB verification (`apps/api/src/routes/playback.ts`), awaiting all callers across `playback.ts`, `comments.ts`, and `ai.ts` so revoked JWTs are immediately blocked from `PRIVATE` videos and `canEdit: true`
  - Synced `WatchPage` comment author name/email immediately on sign-in (`usePortalAuth`) and added one-time automatic retry when a user signs in after hitting a private-video `404` (`BUG-08`)
  - Returned `adminUrl` (`isDedicatedAdminDomain ? adminUrl : '/admin'`) and `isDedicatedAdminDomain` in `GET /v1/config` (`apps/api/src/routes/health.ts`)
  - Added `canAccessAdminStudio` & `buildAdminPortalUrl` helpers in `apps/user/src/lib/auth.tsx` (blocking non-HTTP URI schemes), gated Upload/Studio links in `App.tsx` and `AuthModal.tsx` by role (`owner`/`admin` vs `member` viewer notice), and routed Admin links through `adminUrl` (`BUG-06`)
  - Added `RootErrorBoundary` in `apps/user/src/main.tsx` styled strictly with `--sd-*` theme tokens (`ERR-01`)
- **Actual Modified Files**:
  - `apps/api/src/services/auth-session.ts`, `apps/api/src/routes/health.ts`, `apps/api/src/routes/playback.ts`, `apps/api/src/routes/comments.ts`, `apps/api/src/routes/ai.ts`
  - `apps/user/src/lib/api.ts`, `apps/user/src/lib/auth.tsx`, `apps/user/src/components/AuthModal.tsx`, `apps/user/src/App.tsx`, `apps/user/src/pages/WatchPage.tsx` (comment identity + login retry only), `apps/user/src/main.tsx`
  - `apps/api/scripts/test-auth-mode.mts`, `apps/api/scripts/test-phase02-auth-playback.mts`, `apps/api/test/auth-mode.test.ts`
- **Untouched Scope Verification**: Verified zero changes to Paywall UI (`WatchPage.tsx`), `BrowsePage.tsx`, `LibraryPage.tsx`, Sidebar/Navbar visual structure, `apps/worker/*`, and `packages/db/*`.
- **Automated Checks**:
  - `npx --yes tsx --test apps/api/scripts/test-auth-mode.mts apps/api/scripts/test-phase02-auth-playback.mts apps/api/scripts/test-portal-routing.mts apps/api/scripts/test-public-catalog.mts apps/api/test/auth-mode.test.ts` -> `21/21` pass
  - `npm run check:env-docs` & `npm run check:endpoints` -> pass (`0`)
  - `npm run typecheck`, `npm run lint`, `npm run build`, `compile_applet`, `lint_applet` -> pass (`0`)
  - Playwright browser verification confirmed `member` hides Admin Studio links with neutral viewer notice, `owner` sees studio links, and `WatchPage` comment author fields sync live on sign-in.

---

### Phase 03 — Backend Engines: Public Branding, Downloads, Worker/AI & Mock-DB Parity
- **Status**: `COMPLETED (2026-11-28)`
- **Target Bugs**: `BUG-10`, `BUG-13`, `BUG-14`, `BUG-16`, `BUG-18` (+ `ERR-06`, `ERR-07`)
- **Implemented Features / Fixes**:
  - Updated `GET /v1/settings/public` (`apps/api/src/routes/settings.ts`) to accept optional `playbackId` (non-private only) and `orgId` query parameters and fall back to the primary/default organization settings row instead of only `org_id IS NULL`, enabling real admin color, theme, and logo branding on public pages (`BUG-10`)
  - Updated `GET /v1/playback/:playbackId/download` (`apps/api/src/routes/playback.ts`) with `buildPublicDownloadCandidateKeys()` checking `playback/{assetId}/download.mp4` via `HeadObjectCommand` first before falling back to `asset.sourceKey`, fixing downloads on all URL-imported videos (`BUG-14`, `ERR-07`)
  - Aligned `AI_ENABLED` default to `'true'` and added `WHISPER_MODEL`, `LLM_MODEL`, and `LLM_API_URL` to `apps/api/src/env.ts`; updated `GET /v1/config` (`apps/api/src/routes/health.ts`) `chaptersAvailable` to check `env.AI_ENABLED && !!env.LLM_PROVIDER && !!env.LLM_API_KEY && !!env.LLM_MODEL` (`BUG-13`)
  - Added `deleteObject` in `apps/worker/src/s3.ts`, cleared `subtitlesPath: null` when `subtitles === false` in `apps/worker/src/ai/process.ts`, and deleted stale `playback/{assetId}/ai/subtitles.vtt` on re-process in `apps/worker/src/index.ts` (`BUG-13`)
  - Preserved exact resolution labels (`1080p`, `1440p`, `720p`, `4K`, etc.) in `apps/api/src/routes/public.ts` and `apps/api/src/routes/playback.ts`, and removed the 32-bit `MAX_INT32` clamp on `renditions.fileSizeBytes` in `apps/worker/src/index.ts` (`BUG-16`)
  - Fixed `groupBy` in `apps/api/src/mock-db.ts` to execute `orderBy`, `offset`, and `limit` after grouping, and logged an explicit warning on unhandled `mockPool.query` SQL statements (`BUG-18`, `ERR-06`)
- **Actual Modified Files**:
  - `apps/api/src/routes/settings.ts`, `apps/api/src/routes/playback.ts`, `apps/api/src/routes/public.ts`, `apps/api/src/routes/health.ts`, `apps/api/src/env.ts`, `apps/api/src/mock-db.ts`
  - `apps/worker/src/index.ts`, `apps/worker/src/ai/process.ts`, `apps/worker/src/s3.ts`
  - `docs/configuration.md`
  - `apps/api/scripts/test-phase03-backend.mts`
- **Untouched Scope Verification**: Verified zero edits to `apps/user/src/*`, `apps/dashboard/src/*`, and `packages/db/migrations/*`.
- **Automated Checks**:
  - `npx --yes tsx --test apps/api/scripts/test-auth-mode.mts apps/api/scripts/test-phase01-storage.mts apps/api/scripts/test-phase02-auth-playback.mts apps/api/scripts/test-phase03-backend.mts apps/api/scripts/test-portal-routing.mts apps/api/scripts/test-public-catalog.mts apps/api/test/auth-mode.test.ts` -> `26/26` pass
  - `npm run check:env-docs` & `npm run check:endpoints` -> pass (`0`)
  - `npm run typecheck`, `npm run lint`, `npm run build`, `compile_applet`, `lint_applet` -> pass (`0`)

---

### Phase 04 — Unified Categories, Reactions, Catalog Pagination & Portal Polish
- **Status**: `COMPLETED (2026-11-28)`
- **Target Bugs**: `BUG-04`, `BUG-05`, `BUG-09`, `BUG-15` (+ `ERR-05`)
- **Implemented Features / Fixes**:
  - Exported shared `REACTION_META`, `SUGGESTED_VIDEO_CATEGORIES`, `PORTAL_CATEGORY_TABS`, `PORTAL_FILTER_TABS`, `normalizeCategorySlug`, and `canonicalCategoryLabel` from `@hovod/db/constants` (`packages/db/src/constants.ts`, `packages/db/package.json`)
  - Rewrote Dashboard `ReactionBar.tsx` and `WatchPage.tsx` to load and toggle real server reactions via `GET/POST /v1/playback/:playbackId/reactions` with `aria-pressed`, live counts, and a visible `role="alert"` error banner (`[data-testid="reaction-error-banner"]`) instead of posting emojis to `/comments` (`BUG-09`, `ERR-05`)
  - Unified categories across Dashboard `VideoSettingsModal.tsx`, API `services/public-catalog.ts` (alias-merging `Tech` <-> `Technology`, `Tutorial` <-> `Tutorials`), User `CategoryStrip.tsx`, `/c/Featured` non-empty top-rated fallback, and `App.tsx` Sidebar highlighting for `Featured` & `Library` routes (`BUG-04`)
  - Enabled SQL keyset cursor emission on Page 1 (`sort === 'newest'`), true SQL `COUNT(*)` totals, offset jump cursors (`encodePageOffsetCursor`), removal of the 500-row filtered catalog cap (with 250-item chunked SQL hydration), and `PER_PAGE = 12` server-backed pagination in `BrowsePage.tsx` (`BUG-15`)
  - Created `apps/user/src/pages/InfoPage.tsx` strictly using `ui/*` primitives (`Card`, `Badge`, `Button`, `Divider`) + `--sd-*` tokens (`Segoe UI`, zero box shadows), wired `/about`, `/press`, `/terms`, `/privacy`, `/contact` in `router.ts` & `App.tsx`, and removed unused `apps/user/src/components/sections/{Hero,Features,Pricing}.tsx` (`BUG-05`)
- **Actual Modified / Added / Removed Files**:
  - `packages/db/package.json`, `packages/db/src/constants.ts`
  - `apps/api/src/services/public-catalog.ts`, `apps/api/src/routes/public.ts`
  - `apps/dashboard/src/components/ReactionBar.tsx`, `apps/dashboard/src/components/WatchPage.tsx`, `apps/dashboard/src/components/VideoSettingsModal.tsx`
  - `apps/user/src/components/ui/CategoryStrip.tsx`, `apps/user/src/lib/router.ts`, `apps/user/src/pages/BrowsePage.tsx`, `apps/user/src/pages/InfoPage.tsx` (added), `apps/user/src/App.tsx`
  - Removed unused `apps/user/src/components/sections/{Hero,Features,Pricing}.tsx`
  - `apps/api/scripts/test-phase04-catalog-reactions.mts` (added), `apps/user/scripts/test-user-router.mts`
- **Untouched Scope Verification**: Verified zero edits to `packages/db/migrations/*`, `apps/worker/*`, and Phase 05 monetization/paywall/ratings/library sync (`BUG-01`, `BUG-02`, `BUG-03`, `ERR-08`). UI Constitution (`Segoe UI`, zero box shadows, dual themes, `ui/*` primitives, persistent desktop sidebar) preserved intact.
- **Automated Checks**:
  - `npx --yes tsx --test apps/api/scripts/test-public-catalog.mts apps/api/scripts/test-phase04-catalog-reactions.mts apps/api/scripts/test-phase03-backend.mts apps/api/scripts/test-auth-mode.mts apps/user/scripts/test-user-router.mts apps/dashboard/scripts/test-metadata.mts` -> `26/26` pass
  - `npm run check:env-docs`, `npm run check:endpoints`, `npm run typecheck`, `npm run lint`, `npm run build` -> pass (`0`)
  - Playwright browser verification confirmed Page 2 pagination (`/?page=2`), `/c/Technology` (`1–7 of 7 videos`), `/c/Featured`, `/history` sidebar highlight, `/about` reload persistence, and live cross-portal Dashboard <-> User Portal Fire reaction toggle (`🔥1`).

---

### Phase 05 — Real Monetization / Paywall, Live Ratings & Account Library Sync
- **Status**: `COMPLETED (2026-11-28)`
- **Target Bugs**: `BUG-01`, `BUG-02`, `BUG-03` (+ `ERR-08`)
- **Implemented Features / Fixes**:
  - Added `ID_LENGTH.{VOTE, LIBRARY_ITEM, PURCHASE}`, `VIEWER_LIBRARY_LISTS`, `VIDEO_VOTES`, and `VIDEO_PURCHASE_STATUS` (`packages/db/src/constants.ts`); added `priceCents`, `currency`, `tags` on `assets` plus `video_votes`, `viewer_library_items`, and `video_purchases` tables (`packages/db/src/schema.ts`, `packages/db/migrations/0008_monetization_and_viewer_library.sql`), registered in `apps/api/src/mock-db.ts`, and seeded demo pricing/tags in `apps/api/src/services/demo-catalog-seed.ts`
  - Built server-side monetization helpers (`apps/api/src/services/monetization.ts`), role-scoped studio bypass (`isAssetStudioManager` / `loadManagedOrgIds` restricting bypass to org `owner`/`admin` so `member` viewers remain paywalled), `POST` & `PATCH /v1/assets/:id` pricing/tags authoring (`apps/api/src/routes/assets.ts`), and Dashboard `Price (USD)` & `Tags` fields (`apps/dashboard/src/components/VideoSettingsModal.tsx`, `apps/dashboard/src/lib/types.ts`)
  - Enforced server paywall gating on `GET /v1/playback/:playbackId` (`manifestUrl: null`, `ai: null`, `thumbnailVttUrl: null`, `unlocked: false`, `paymentRequired: true`), `402 payment_required` on `/download`, Stripe Checkout `mode: 'payment'` (`POST /v1/playback/:playbackId/checkout`, `POST /v1/playback/:playbackId/checkout/sync`), and `video_purchase` Stripe webhook fulfillment (`apps/api/src/services/billing.ts`), with server-only Demo Mode unlock strictly gated behind `isDemoAuth && !isProduction && !env.STRIPE_SECRET_KEY` (`BUG-01`, `ERR-08`)
  - Implemented real DB-backed video voting (`POST /v1/playback/:playbackId/vote`), aggregated `likesCount`, `dislikesCount`, `totalVotes`, `rating` (`null` when unvoted — zero fabricated `95%`/`96%`), and DB rating/likes sorting on `GET /v1/public/videos?sort=top` (`apps/api/src/routes/public.ts`); updated `VideoCard.tsx` and `WatchPage.tsx` (`#likeBtn`, `#dislikeBtn`, `"No ratings yet"`) (`BUG-02`)
  - Implemented authenticated account library endpoints (`GET`/`PUT`/`DELETE /v1/me/library`, `GET /v1/me/purchases` in `apps/api/src/routes/viewer.ts`, exempted `/v1/me/` in `services/entitlements.ts`), documented all new endpoints in `docs/api-reference.md`, and wired DB-backed cross-device History, Watch Later & Liked sync in `WatchPage.tsx` and `LibraryPage.tsx` (`library-sync-badge`) with clean `localStorage` fallback for anonymous visitors (`BUG-03`)
  - Removed all `localStorage` paywall bypasses (`streamdock_unlocked`) and fake `setTimeout` unlocks from `BrowsePage.tsx`, `WatchPage.tsx`, and `LibraryPage.tsx`
- **Actual Modified / Added Files**:
  - `packages/db/src/constants.ts`, `packages/db/src/schema.ts`, `packages/db/migrations/0008_monetization_and_viewer_library.sql` (added)
  - `apps/api/src/mock-db.ts`, `apps/api/src/index.ts`, `apps/api/src/services/{monetization,billing,entitlements,demo-catalog-seed}.ts`
  - `apps/api/src/routes/{assets,playback,public}.ts`, `apps/api/src/routes/viewer.ts` (added)
  - `docs/api-reference.md`
  - `apps/dashboard/src/lib/types.ts`, `apps/dashboard/src/components/VideoSettingsModal.tsx`
  - `apps/user/src/lib/api.ts`, `apps/user/src/components/ui/VideoCard.tsx`, `apps/user/src/pages/{BrowsePage,WatchPage,LibraryPage}.tsx`
  - `apps/api/scripts/test-phase05-monetization-library.mts` (added)
- **Untouched Scope Verification**: Verified zero edits to `apps/worker/*`, Vite/Docker infra, migrations `0001..0007`, and UI layout shell geometry (`MainLayout`, `Navbar`, `Sidebar`, `Footer`, `--sd-*` theme tokens, `Segoe UI` rules).
- **Automated Checks**:
  - `npx --yes tsx --test apps/api/test/*.test.ts apps/api/scripts/test-phase01..05*.mts` -> all unit & integration tests pass
  - `npm run check:env-docs`, `npm run check:endpoints`, `npm run typecheck`, `npm run lint`, `npm run build` -> pass (`0`)
  - Playwright E2E + visual verification confirmed: anonymous paywall blocks `manifestUrl` (`null`) + shows `"No ratings yet"`, Demo User (`member`) sees paywall + unlocks via server checkout, DB Like persists (`100%`) across cleared `localStorage`, `/watch-later` & `/liked` sync (`Synced` badge), Home card displays `✓ $4.99` & `100%`, Dashboard `VideoSettingsModal` renders `Price (USD)` & `Tags`, and Light Mode & Mobile `390x844` have zero overflow.

---

## Discipline Checklist (Mandatory After Every Phase)
- [x] Only files inside the active Phase's Scope Lock were edited
- [x] UI Constitution (`Segoe UI`, zero box shadows, dual themes, `ui/*` primitives, persistent desktop sidebar) remained 100% intact
- [x] `npm run check:env-docs` & `npm run check:endpoints` passed (`0`)
- [x] `npm run typecheck`, `npm run lint`, and `npm run build` passed (`0`)
- [x] Relevant `node:test` unit tests + Playwright browser verification ran cleanly
- [x] `notes/003-phase-progress-log.md` and `notes/005-actual-implements.md` updated

# 005 — Actual Implements Status Ledger (Production vs. Demo Mode)

> **Purpose**: Tracks **exact verified truth** of which features work end-to-end in **real Production**, which work **only in Demo Mode / local browser storage**, and which are **broken or mismatched**, updated strictly after every completed Phase.

---

## 1. Baseline Status Snapshot (At Freeze — Prior to Phase 01)

### A. Verified Working End-to-End (Dev/Demo + Real Production)

| Feature / Subsystem | Verified Implementation | Scope / Notes |
|---|---|---|
| Real Auth (`signup`, `login`, `logout`, `logout-all`, `change-password`, `reset-password`) | `apps/api/src/routes/auth.ts`, `apps/api/src/middleware/auth.ts` | Uses real `scrypt` password hashes, HMAC JWT, `tokenVersion` revocation, CSRF validation |
| Demo vs. Production Mode Isolation | `apps/api/src/env.ts`, `demo-catalog-seed.ts`, `index.ts:201` | `NODE_ENV=production` refuses boot without real DB/Redis/S3/`JWT_SECRET`; demo seeding & `/local-storage*` disabled |
| FFmpeg Multi-Rendition HLS & Thumbnails | `apps/worker/src/index.ts` | Real FFprobe, adaptive HLS ladder, VTT sprites, poster extraction, `download.mp4` remux |
| SSRF-Guarded Remote URL Video Import | `apps/api/src/routes/assets.ts:387-408` | Public IP/DNS validation before enqueueing remote download |
| AI Whisper Transcription & LLM Chapters | `apps/worker/src/ai/{process,provider-factory}.ts` | Works when worker has Whisper/LLM keys *(config parity bug tracked in `BUG-13`)* |
| Playback Session Heartbeat Analytics | `apps/api/src/routes/analytics.ts`, `apps/user/src/lib/analytics.ts` | Real SQL `playback_sessions` tracking & dashboard analytics |
| Public Video Comments (`GET`/`POST`) | `apps/api/src/routes/comments.ts:34-138` | Real MariaDB/MySQL persistence with pagination & Gravatar hashes |
| Org Workspaces, Invitations, Members & API Keys | `apps/api/src/routes/{orgs,invitations}.ts` | Full multi-tenant RBAC, hashed API keys (`API_KEY_SECRET`), scopes |
| Cloud Plans & Stripe Billing Webhooks | `apps/api/src/routes/billing.ts` | Active when `HOVOD_CLOUD=true` |
| Public Portal Shell, Dark/Light Theme & URL Router | `apps/user/src/{App,components/layout/*,styles/globals.css}` | Persistent desktop sidebar, mobile drawer, clean `Segoe UI` tokens, PWA manifest/SW build |
| R2 / ACL-Disabled Bucket Compatibility & Manual AI Sync | `apps/api/src/{env,s3}.ts`, `apps/api/src/routes/{assets,settings}.ts` | `S3_PUBLIC_ACL` respected on all API & worker S3 uploads; manual transcript/chapters sync `ai_jobs`; safe logo delete (`BUG-11`, Phase 01) |
| Production `S3_PUBLIC_BASE_URL` Fail-Fast Validation | `apps/api/src/env.ts` | Rejects boot in `NODE_ENV=production` when `S3_PUBLIC_BASE_URL` is missing or `/local-storage` (`BUG-12`, Phase 01) |
| Split & Single-Host Direct Upload Staging | `apps/api/src/routes/assets.ts`, `apps/worker/src/index.ts` | Unified `UPLOAD_DIR` (`/data/uploads`) + automatic S3 source staging on direct upload (`BUG-17`, Phase 01) |
| Conflict-Free Dev Ports, Proxies & Clean Prod Bundle | `apps/{user,dashboard}/vite.config.ts`, `apps/api/dev-assets/demo-stream.webm` | Vite ports `5173`/`5174`, dev SW disabled, full proxy paths, zero demo video in prod `dist` (`BUG-19`, Phase 01) |
| Authenticated Private Playback & `tokenVersion` Check | `apps/api/src/{services/auth-session,routes/playback}.ts`, `apps/user/src/lib/api.ts` | `Path=/v1` HttpOnly cookie, Bearer header on `requestJson`, live `users.tokenVersion` check (`BUG-07`, Phase 02) |
| Role-Gated & `ADMIN_URL`-Aware Studio Links + ErrorBoundary | `apps/api/src/routes/health.ts`, `apps/user/src/{main,App,lib/auth,components/AuthModal,pages/WatchPage}` | `/v1/config` exposes `adminUrl` & `isDedicatedAdminDomain`; member role hides studio links; `WatchPage` comment form syncs on sign-in; `RootErrorBoundary` (`BUG-06`, `BUG-08`, `ERR-01`, Phase 02) |
| Org Public Branding, URL-Import Downloads & Quality Labels | `apps/api/src/routes/{settings,playback,public}.ts` | `/v1/settings/public` resolves org branding; public `/download` serves `download.mp4` then `sourceKey`; exact `1080p`/`1440p`/`720p` quality badges & 64-bit rendition sizes (`BUG-10`, `BUG-14`, `BUG-16`, Phase 03) |
| Synced AI Config, Subtitle Cleanup & Mock-DB Parity | `apps/api/src/{env,mock-db,routes/health}.ts`, `apps/worker/src/{index,s3,ai/process}.ts` | `AI_ENABLED` aligned; `/v1/config` checks `LLM_MODEL` & `AI_ENABLED`; stale `subtitles.vtt` deleted on disable; `mock-db` `groupBy` sorts/paginates & warns on unknown SQL (`BUG-13`, `BUG-18`, Phase 03) |
| Cross-Portal Reactions, Unified Categories & Server Catalog Pagination | `packages/db/src/constants.ts`, `apps/api/src/{routes/public,services/public-catalog}.ts`, `apps/dashboard/src/components/{ReactionBar,WatchPage,VideoSettingsModal}.tsx`, `apps/user/src/{App,lib/router,components/ui/CategoryStrip,pages/{BrowsePage,InfoPage}}.tsx` | Dashboard & User Portals share `/v1/playback/:playbackId/reactions` with `role="alert"` error banners; unified categories & aliases across Dashboard/API/User; Page-1 SQL keyset cursor + true `COUNT(*)` + unbounded filtered catalog (`PER_PAGE = 12`); real `/about`, `/press`, `/terms`, `/privacy`, `/contact` `InfoPage` routes (`BUG-04`, `BUG-05`, `BUG-09`, `BUG-15`, `ERR-05`, Phase 04) |
| Paid Video Authoring, Paywall Gating & Stripe Checkout | `packages/db/{src/schema,migrations/0008*}.ts`, `apps/api/src/{services/{monetization,billing},routes/{assets,playback,public}}.ts`, `apps/dashboard/src/components/VideoSettingsModal.tsx`, `apps/user/src/pages/{BrowsePage,WatchPage}.tsx` | Dashboard authors `priceCents`/`currency`/`tags`; `GET /v1/playback/:id` redacts `manifestUrl`/`ai`/`thumbnailVttUrl` when unpaid & `/download` returns `402`; Stripe Checkout (`mode: 'payment'`) + webhook/sync records `video_purchases` (`owner`/`admin` studio bypass only; zero client `localStorage` bypass) (`BUG-01`, `ERR-08`, Phase 05) |
| Live DB Ratings (`video_votes`) & `Top Rated` Sorting | `packages/db/src/schema.ts`, `apps/api/src/routes/{playback,public}.ts`, `apps/user/src/{components/ui/VideoCard,pages/WatchPage}.tsx` | Real `like`/`dislike` votes via `POST /v1/playback/:id/vote` compute `rating`, `likesCount`, `dislikesCount`; unvoted videos show `rating: null` / `"No ratings yet"`; powers `sort=top` ordering (`BUG-02`, Phase 05) |
| Account-Synced History, Watch Later & Liked Library | `packages/db/src/schema.ts`, `apps/api/src/routes/viewer.ts`, `apps/user/src/pages/{WatchPage,LibraryPage}.tsx` | `/v1/me/library` & `/v1/me/purchases` persist signed-in user lists across devices & sessions, with anonymous `localStorage` fallback (`BUG-03`, Phase 05) |

---

### B. Demo-Only, Fake / Local-Only, or Broken in Production (19 Tracked Defects)

| Feature | Current Reality | Blocking Bug ID | Target Fix Phase |
|---|---|---|---|
| **Premium / Paid Video Paywall & Purchase** | **FIXED (Phase 05)** — Dashboard `priceCents`/`tags` authoring, server `manifestUrl` redaction & `402` download block, Stripe Checkout (`video_purchases`), and zero client unlock bypass | `BUG-01` | Phase 05 |
| **Video Like Counter & Rating Bar (`%`)** | **FIXED (Phase 05)** — Real `video_votes` DB persistence via `/v1/playback/:id/vote`, honest `null` / `"No ratings yet"` default, and DB-sorted `Top Rated` | `BUG-02` | Phase 05 |
| **History, Watch Later & Liked Library** | **FIXED (Phase 05)** — Account-synced `/v1/me/library` DB persistence for signed-in viewers with anonymous `localStorage` fallback | `BUG-03` | Phase 05 |
| **Private Video Playback in `apps/user`** | **FIXED (Phase 02)** — Cookie `Path=/v1`, `Authorization: Bearer` attached, and `tokenVersion` validated on playback | `BUG-07` | Phase 02 |
| **Admin Portal Links (`ADMIN_URL` mode)** | **FIXED (Phase 02)** — `/v1/config` exposes `adminUrl`; studio links hidden for `member` and use configured admin URL | `BUG-06` | Phase 02 |
| **Comment Form Sync on Sign-In** | **FIXED (Phase 02)** — `WatchPage` comment name/email syncs reactively via `usePortalAuth()` | `BUG-08` | Phase 02 |
| **Public Org Branding (`GET /v1/settings/public`)** | **FIXED (Phase 03)** — Resolves `playbackId`, `orgId`, or primary org settings row instead of only `org_id IS NULL` | `BUG-10` | Phase 03 |
| **Public Download for URL-Imported Videos** | **FIXED (Phase 03)** — Checks `playback/{id}/download.mp4` via S3 HEAD before `sourceKey` fallback | `BUG-14` | Phase 03 |
| **R2 / ACL-Disabled Bucket Uploads (API)** | **FIXED (Phase 01)** — `S3_PUBLIC_ACL` respected across all API upload routes & logo delete | `BUG-11` | Phase 01 |
| **Prod `S3_PUBLIC_BASE_URL` Safety Check** | **FIXED (Phase 01)** — `parseApiEnv` rejects missing/`/local-storage` URL in `NODE_ENV=production` | `BUG-12` | Phase 01 |
| **Split API/Worker Direct Upload Staging** | **FIXED (Phase 01)** — `UPLOAD_DIR` aligned to `/data/uploads` + direct S3 staging | `BUG-17` | Phase 01 |
| **Dev Vite Ports, Proxies & Prod Bundle Cleanliness** | **FIXED (Phase 01)** — Vite ports `5173`/`5174`, full proxies, dev SW off, `demo-stream.webm` out of prod | `BUG-19` | Phase 01 |
| **AI Config Parity & Stale VTT Cleanup** | **FIXED (Phase 03)** — `AI_ENABLED` defaults synced, `/v1/config` checks `LLM_MODEL`, stale `subtitles.vtt` deleted on disable | `BUG-13` | Phase 03 |
| **Exact Quality Badges (`1080p`/`1440p`) & File Size** | **FIXED (Phase 03)** — Preserves exact resolution labels; stores full 64-bit `fileSizeBytes` | `BUG-16` | Phase 03 |
| **Mock-DB `groupBy` Pagination** | **FIXED (Phase 03)** — `mock-db` applies `orderBy`/`offset`/`limit` after grouping and logs unknown raw SQL warnings | `BUG-18` | Phase 03 |
| **Cross-Portal Emoji Reactions** | **FIXED (Phase 04)** — Dashboard `ReactionBar` & `WatchPage` use `GET/POST /v1/playback/:id/reactions` with error alerts instead of posting comments | `BUG-09` | Phase 04 |
| **Category Taxonomy & Sidebar Consistency** | **FIXED (Phase 04)** — Shared `@hovod/db/constants` taxonomy & slug normalization (`Tech` <-> `Technology`), non-empty `/c/Featured`, active `Library` sidebar state | `BUG-04` | Phase 04 |
| **Full Catalog Pagination (`>60` / `>500`)** | **FIXED (Phase 04)** — Page-1 keyset emission, true SQL `COUNT(*)`, chunked hydration without `500`-row truncation, server-backed `PER_PAGE = 12` UI pagination | `BUG-15` | Phase 04 |
| **Informational Footer Routes** | **FIXED (Phase 04)** — Real `InfoPage` (`/about`, `/press`, `/terms`, `/privacy`, `/contact`) composed with `ui/*` primitives; dead `sections/*` removed | `BUG-05` | Phase 04 |

---

## 2. Phase-by-Phase Actual Implements Log *(Updated Upon Completion)*

- **Phase 01 (`COMPLETED`)**: R2/ACL-less API uploads (`S3_PUBLIC_ACL`), `ai_jobs` sync on manual AI upload, `S3_PUBLIC_BASE_URL` prod validation, unified `UPLOAD_DIR` + S3 direct-upload staging, clean Vite dev ports (`5173`/`5174`) & proxies, and `demo-stream.webm` removed from production bundle.
- **Phase 02 (`COMPLETED`)**: Scoped session cookie to `Path=/v1`, attached Bearer token on `apps/user` API requests, verified live `users.tokenVersion` on playback/AI/comments, synced `WatchPage` comment identity on login, added role & `ADMIN_URL`-aware studio routing via `/v1/config`, and wrapped `apps/user` in `RootErrorBoundary`.
- **Phase 03 (`COMPLETED`)**: Org branding resolution in `/v1/settings/public`, URL-import & fallback `download.mp4` downloads in `/v1/playback/:playbackId/download`, aligned `AI_ENABLED` + `LLM_MODEL` config checks & stale `subtitles.vtt` S3 cleanup, exact resolution quality labels & 64-bit rendition sizes, and `mock-db` `groupBy` sorting/pagination parity + SQL warning logs.
- **Phase 04 (`COMPLETED`)**: Cross-portal `/v1/playback/:id/reactions` sync & error alerts in Dashboard, unified category taxonomy & normalization (`@hovod/db/constants`) across Dashboard/API/User, Page-1 keyset cursors + SQL `COUNT(*)` + unbounded filtered catalog + `PER_PAGE = 12` server pagination, and `InfoPage` footer routes (`/about`, `/press`, `/terms`, `/privacy`, `/contact`) replacing dead `sections/*`.
- **Phase 05 (`COMPLETED`)**: Server-enforced paid video authoring (`priceCents`, `currency`, `tags`), paywall gating (`manifestUrl: null`, `402` download block, `owner`/`admin`-only studio bypass), Stripe Checkout + webhook `video_purchases` fulfillment, DB-backed `video_votes` ratings & `Top Rated` sort (zero fabricated `95%`/`96%`), and account-synced `/v1/me/library` + `/v1/me/purchases` across devices. **All 5 / 5 Phases Completed.**

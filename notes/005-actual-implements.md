# 005 — Actual Implements Tracker (Working vs Pending)

Tracks what is **genuinely working right now** in StreamDock versus what is **scheduled across Phases 01–05**.

---

## 1. Currently Working Features (Baseline — Verified)

### Admin Dashboard (`apps/dashboard`) & Core Backend (`apps/api`, `apps/worker`, `packages/db`)
- **Dual Auth Mode (`demo` vs `production`)**:
  - Dev/Local Demo mode (`authMode === 'demo'`) with `Quick Admin Login` (`admin@demo.streamdock.local`) and `Demo User` (`member@demo.streamdock.local`), `HttpOnly` cookie (`streamdock_session`) + in-memory JWT + CSRF header (`streamdock-dashboard`).
  - Strict Production mode (`NODE_ENV=production`) requiring 32+ char `JWT_SECRET` and real MySQL/MariaDB + Redis + S3, with demo routes completely disabled.
- **Video Ingestion & Transcoding**:
  - Drag-and-drop / file picker multipart S3 upload (`16 MB` chunks, retry/resume) and SSRF-guarded URL import.
  - FFmpeg multi-rung HLS transcoding ladder (`360p` to `4320p`), poster thumbnail, sprite sheet + `thumbnails.vtt`, MP4 remux download.
- **Optional AI Pipeline**:
  - Whisper transcription, VTT subtitle generation/editing, LLM chapter generation/editing.
- **Playback, Comments & Reactions**:
  - Custom HLS player (`Player.tsx`) with quality selector, speed, captions, thumbnails preview, keyboard shortcuts.
  - Embeddable player (`/embed/:playbackId`) & public Watch page (`/watch/:playbackId`) with timestamped comments and emoji reactions.
- **Analytics**:
  - Public session-batched ingestion (`POST /v1/analytics/events`), overview + per-video charts (views, unique viewers, watch time, retention, peak hours, devices, quality distribution).
- **Multi-Tenant & Cloud Billing**:
  - Organizations, org switcher, member roles, invitations, scoped API keys, brand settings (color, theme, logo), optional Stripe subscriptions & quota enforcement (`HOVOD_CLOUD=true`).
- **Public Catalog & Visibility Controls (Phase 01 — Verified)**:
  - `assets.visibility` (`public`, `unlisted`, `private`) and `assets.category` (`0007_public_catalog.sql`).
  - Public catalog endpoints (`GET /v1/public/videos` with `q`, `category`, `quality`, `duration`, `sort`, cursor pagination; `GET /v1/public/videos/:playbackId/related`; `GET /v1/public/categories`).
  - Private asset `404` isolation across playback, download, AI, comments, reactions, and related endpoints (owning org JWT/cookie bypasses) + server-side `403` when `showComments === false`.
  - Admin `VideoSettingsModal` controls for `visibility` and `category` across EN/FR/DE/ES.
- **Dual-Portal Routing & Coolify Separate-Domain Isolation (Phase 02 — Verified)**:
  - Optional `ADMIN_URL` env config + host-aware dispatcher (`services/portal-routing.ts`) supporting single-domain (`/admin/*` Admin, `/` Users, `/embed/*` Player) and dedicated `ADMIN_URL` domain mode (`MainURL/admin*` & `/_admin*` return strict `404`).
  - Admin SPA built under `/_admin/` with runtime-injected `<meta name="streamdock-admin-base">`, `<BrowserRouter basename>`, safe redirect stripping (`stripAdminBase`), and `TRUSTED_COOKIE_HOSTS` + email/billing URL separation.
- **Public Users Streaming Portal Shell (`apps/user`, Phase 03 — Verified)**:
  - Standalone `@hovod/user` workspace built under `/` using strictly `"Segoe UI"`, zero shadows, compact radii, and Dark/Light token theming (`ThemeProvider` + `localStorage` persistence).
  - Shared `components/ui/*` catalog (`Button`, `Input`, `Select`, `Card`, `Modal`, `Badge`, `Alert`, `Divider`, `Skeleton`, `EmptyState`, `ToastStack`, `CategoryStrip`, `VideoCard`, `Icon`) and responsive `MainLayout` (`Navbar`, collapsible desktop `Sidebar` + mobile slide-out drawer, `Footer`).
  - Reload-persistent URL routes (`/`, `/trending`, `/top-rated`, `/c/:category`, `/search`, `/watch/:playbackId`, `/history`, `/watch-later`, `/liked`, `/settings`, 404) + global `ToastProvider` + local Watch Later / Liked / History storage actions.
- **Public Streaming & Watch Interactions (`apps/user`, Phase 04 — Verified)**:
  - Live `BrowsePage` catalog connected to `GET /v1/public/videos` & `GET /v1/public/categories` with cursor pagination, skeleton loaders, error retry banner, and URL query sync.
  - Adaptive `hls.js` `VideoPlayer` (lazy chunk, automatic network/media recovery, quality selector, VTT subtitle toggle, real `WatchAnalytics` heartbeat/event batching to `POST /v1/analytics/events`).
  - Full `WatchPage` (`/watch/:playbackId`): related videos queue, AI chapters & searchable transcript, download action (`allowDownload`), live emoji reactions (`POST /v1/playback/:playbackId/reactions`), timestamped comments (`POST /v1/playback/:playbackId/comments`), and Watch History auto-recording.
- **PWA, Multi-App Build & Production Packaging (`apps/user` + Root/Docker, Phase 05 — Verified)**:
  - Installable PWA (`manifest.webmanifest`, `icon.svg`, `192x192`, `512x512`, `512x512` maskable, `180x180` Apple touch PNG, `offline.html`, Workbox `sw.js` with strict `/admin` & `/v1` denylist, `PWAInstallButton`, and `OfflineIndicator`).
  - Root `package.json` (`build`, `dev`, `lint`) and `Dockerfile` build & bundle both `@hovod/user` and `@hovod/dashboard`, documented for Coolify single & split (`ADMIN_URL`) modes in `DOCKER.md` & `README.md`.

---

## 2. Pending Implementation Roadmap (To Be Built Step-by-Step)

### Phase 01 — Public Catalog & Visibility Controls (Completed & Verified)
- [x] DB migration `0007_public_catalog.sql` (`visibility` + `category` on `assets`)
- [x] `GET /v1/public/videos`, `GET /v1/public/videos/:playbackId/related`, `GET /v1/public/categories`
- [x] Private video block on public `/v1/playback/:playbackId` & `/download` (plus `/ai`, `/comments`, `/reactions`, `/related`)
- [x] Server-side `showComments` enforcement on comment creation
- [x] Admin `VideoSettingsModal` toggle for `visibility` (`public`/`unlisted`/`private`) & `category`

### Phase 02 — Dual-Portal Routing & Coolify Domain Split (Completed & Verified)
- [x] `ADMIN_URL` env config + host detection in `apps/api/src/index.ts` & `services/portal-routing.ts`
- [x] Strict `404` block on `{MainURL}/admin/*` & `{MainURL}/_admin/*` when `ADMIN_URL` is configured
- [x] Admin build with `base: '/_admin/'` + dynamic `<BrowserRouter basename>` (`/admin` vs `/`)
- [x] Updated `TRUSTED_COOKIE_HOSTS` & email/billing/embed/watch URL separation

### Phase 03 — `apps/user` UI System, Dark/Light Themes & URL Router (Completed & Verified)
- [x] `@hovod/user` Vite + React + TypeScript + Tailwind v4 package setup
- [x] Complete frozen UI components (`Segoe UI`, zero shadows, dark+light tokens, `ui/*`, `layout/*`)
- [x] Global `ThemeProvider` & `ToastProvider`
- [x] Unique URL routing for all main & inner views with refresh persistence

### Phase 04 — `apps/user` Real Streaming Portal & Interactions (Completed & Verified)
- [x] Live video grid connected to `/v1/public/videos` with search, category strip, quality/duration/sort filters & pagination
- [x] Full Watch Page (`/watch/:playbackId`) with adaptive HLS playback, analytics events, chapters, transcript/captions, comments, reactions, related videos, and optional premium/access gate UI
- [x] Persistent History, Watch Later, Liked views & user Toast notifications

### Phase 05 — PWA, Docker Multi-App Build & Final E2E Verification (Completed & Verified)
- [x] PWA `manifest.webmanifest`, icons & service worker offline shell
- [x] `Dockerfile` & root `package.json` updated to build/serve both `@hovod/user` and `@hovod/dashboard`
- [x] Coolify single-domain & dual-domain documentation + full verification suite

### Phase 06 — `StreamDock_UI.html` Forensic Audit & 100% UI Alignment (Completed & Verified)
- [x] Seeded exact 30 reference videos (`DEMO_RAW_VIDEOS`) from `StreamDock_UI.html` (`Neon Nights: A Cinematic City Walk`, `Deep Focus — 3 Hour Lo-Fi Study Session`, `The Physics of a Perfect Free Kick`, etc.) with 16:9 thumbnails, durations, `4K`/`HD` badges, views, ratings (`85%`–`99%`), relative times, category tags, free/paid prices (`$2.99`–`$9.99`), and local `/demo-stream.webm` playback
- [x] Sticky `h-14` top header with `#menuBtn`, `STREAMDOCK` crimson brand mark, centered live `#search` input (`/` shortcut + `#clearBtn`), `Trending` / `Top Rated` / `HD` quick filters, Upload button, Dark/Light theme switcher, and `SD` avatar badge
- [x] Slide-out overlay `#drawer` (`Home`, `Trending`, `Subscriptions`, `Premium`, `Library`, `History`, `Watch Later`, `Liked Videos`, `Settings`) + sticky 16-category strip (`All`, `Newest`, `Popular`, `4K`, `Short`, `Free`, `Paid`, `Featured`, `Music`, `Gaming`, `Tech`, `Sports`, `Travel`, `Food`, `Science`, `Education`)
- [x] 6-column responsive video grid (`#grid`, 12 cards per page), `#count` (`1–12 of 30 videos`) + `#sortLabel` status row, and numbered pagination (`#pagination`: `‹ 1 2 3 ›`)
- [x] Full Watch View (`/watch/:playbackId`) with `"Now Playing"` header bar, interactive Paywall Overlay (`Premium Video`, `$4.99`, `#unlockBtn` `"Unlock Now"` -> `"Processing…"` -> `localStorage` unlock + `"<title>" unlocked!` Toast + `UNLOCKED • $4.99` badge), channel avatar initials, computed Like button, Save/Download/Share, crimson Rating progress bar, `#Tag` pills, Live Reactions, Comments, and Related Videos queue

### Phase 07 — Unified Users/Admin Auth & Strict Dev vs. Production Separation (Completed & Verified)
- [x] Unified Users & Admin Auth (`apps/user/src/lib/auth.tsx` + `apps/user/src/components/AuthModal.tsx` + `apps/dashboard/src/lib/auth.ts`) sharing `HttpOnly` session cookies (`POST /v1/auth/session`) while keeping Bearer JWTs strictly in JS memory
- [x] Local/Dev Mode (`NODE_ENV=development` -> `authMode: 'demo'`): seeds Demo Admin (`admin@demo.streamdock.local`) and Demo User (`member@demo.streamdock.local`) plus 30-video demo catalog, and enables one-click Dev Demo Quick Login in both Users Portal (`/`) and Admin Login (`/admin/login`)
- [x] Production Mode (`NODE_ENV=production` -> `authMode: 'production'`, automatically active on `npm start` and Docker/Coolify builds): disables all demo accounts, demo routes (`/v1/auth/demo-login`, `/local-storage*`), demo catalog seeding, and mock DB/S3/Redis fallbacks, requiring real `JWT_SECRET` (>=32 chars), `DATABASE_URL`, `REDIS_URL`, and `S3_*` infrastructure

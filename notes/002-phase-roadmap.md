# 002 — A–Z Phase-by-Phase Implementation Roadmap

---

## Phase 00 — Baseline Freeze, Governance, Forensic Notes & UI Skeleton (CURRENT)
- Freeze verified baseline (`notes/000-baseline-freeze.md`).
- Document forensic audit, roadmap, progress log, error-handling matrix, and implements tracker (`notes/001`–`005`).
- Lock UI/UX & global component rules in `AGENTS.md`.
- Scaffold `apps/user/src/` foundation directories and base primitives (`ui/`, `layout/`, `sections/`, `styles/globals.css`, `lib/cn.ts`).

---

## Phase 01 — Shared Database Visibility & Public Catalog API
**Scope Lock**: `packages/db/`, `apps/api/src/routes/{public,playback,comments,assets}.ts`, `apps/api/src/middleware/auth.ts`, `apps/dashboard/src/components/VideoSettingsModal.tsx`, `docs/api-reference.md`.

1. **DB Schema & Migration (`0007_public_catalog.sql`)**:
   - Add `ASSET_VISIBILITY = { PUBLIC: 'public', UNLISTED: 'unlisted', PRIVATE: 'private' }` in `packages/db/src/constants.ts`.
   - Add `visibility` (`varchar(16)`, default `'public'`) and `category` (`varchar(64)`, nullable) to `assets` in `packages/db/src/schema.ts` + index `(status, visibility, created_at)`.
2. **Public Catalog Endpoints (`apps/api/src/routes/public.ts`)**:
   - Add `/v1/public/` to `PUBLIC_PREFIXES` in `apps/api/src/middleware/auth.ts`.
   - `GET /v1/public/videos`: Keyset pagination (`cursor`, `limit`), search (`q`), filters (`category`, `quality`, `duration`: short <= 300s, `sort`: newest | popular | top), excluding `private` and non-`ready` assets, computed via Drizzle query builder (works identically on MySQL & `mock-db.ts`).
   - `GET /v1/public/videos/:playbackId/related`: Up to 8 related `public` + `ready` videos matching category/tags or recent fallback.
   - `GET /v1/public/categories`: Distinct active categories + counts.
3. **Server Security & Integrity Fixes**:
   - In `GET /v1/playback/:playbackId` & `/download`, treat `visibility === 'private'` as `404` unless caller holds a valid org JWT.
   - In `POST /v1/playback/:playbackId/comments`, enforce `publicSettings.showComments !== false` server-side (`403`).
   - Allow admin `PATCH /v1/assets/:id` and `VideoSettingsModal.tsx` to update `visibility` and `category` (in all 4 locales).
4. **Tests & Doc Gate**: Unit tests for public visibility filtering + `npm run check:endpoints`.

---

## Phase 02 — Dual-Portal Routing & Coolify Separate-Domain Isolation
**Scope Lock**: `apps/api/src/{env.ts,index.ts,routes/auth.ts,routes/orgs.ts,services/asset.ts,services/billing.ts}`, `apps/dashboard/`, `.env.example`, `docs/configuration.md`.

1. **Environment Config (`apps/api/src/env.ts`)**:
   - Add `ADMIN_URL` (`z.string().url().optional()`).
   - Export `adminUrl`, `isDedicatedAdminDomain` (`Boolean(env.ADMIN_URL)`), and `isAdminRequestHost(headers)`.
2. **Host-Aware Fastify Routing (`apps/api/src/index.ts`)**:
   - When `ADMIN_URL` is **unset** (Single-Domain Mode):
     - `/` & public user routes → `apps/user/dist` (fallback to `apps/dashboard/dist` only if `apps/user/dist` has not been built yet during intermediate phases).
     - `/admin` & `/admin/*` + `/_admin/*` → `apps/dashboard/dist`.
     - `/embed/*` → `embed.html`.
   - When `ADMIN_URL` is **set** (Separate-Domain Mode, e.g. Coolify `APP_URL` + `ADMIN_URL`):
     - On `adminHost`: `/` serves `apps/dashboard/dist` directly (assets at `/_admin/*`).
     - On `mainHost` (`!isAdminRequestHost`): `/admin`, `/admin/*`, and `/_admin/*` strictly return **`404 Not Found`**. All other non-API routes serve `apps/user/dist`.
   - Inject runtime `<meta name="streamdock-admin-base" content="...">` when serving `apps/dashboard/dist/index.html`.
3. **Admin Dashboard Basename Compatibility (`apps/dashboard/`)**:
   - Set `base: '/_admin/'` in `apps/dashboard/vite.config.ts`.
   - Pass dynamic `basename` (`'/admin'` vs `'/'`) into `<BrowserRouter>` in `App.tsx`.
   - Replace `<a href="/videos">` with `<Link to="/videos">` in `Sidebar.tsx` and `DashboardLayout.tsx`.
   - Update `auth.ts` (`stripBasename`) & `LoginPage.tsx` so `?from=` redirects never double `/admin/admin/`.
4. **Auth & Email Separation**:
   - Add `adminUrl` host to `TRUSTED_COOKIE_HOSTS` in `apps/api/src/routes/auth.ts`.
   - Use `adminUrl` for password reset links, invitation links, and Stripe portal/checkout return URLs; keep `appUrl` for public `/embed/` and `/watch/`.
5. **Tests & Doc Gate**: Unit tests for host isolation (`MainURL/admin/` 404 when `ADMIN_URL` is set) + `npm run check:env-docs`.

---

## Phase 03 — `apps/user` Package Setup, Global Design Tokens, Themes & URL Router
**Scope Lock**: `apps/user/` only.

1. Configure `apps/user/package.json` (`@hovod/user`), `tsconfig.json`, `vite.config.ts`, `eslint.config.js`, `index.html` (`StreamDock`).
2. Finalize `src/styles/globals.css` with frozen `AGENTS.md` tokens (`Segoe UI` font-only, dark + light theme variables, zero box-shadow, subtle borders, compact radii, 1–2 accents).
3. Complete global `src/components/ui/*` primitives (`Button`, `Input`, `Card`, `Modal`, `Badge`, `Toast`, `Skeleton`, `EmptyState`, `Icon`, `Select`, `Divider`) and `src/components/layout/*` (`Navbar`, `Sidebar`, `Footer`, `MainLayout`).
4. Implement global `ThemeProvider` (persisted dark/light toggle changing colors only), `ToastProvider`, and unique URL routes (`/`, `/trending`, `/top-rated`, `/c/:category`, `/search`, `/watch/:playbackId`, `/history`, `/watch-later`, `/liked`, `/settings`, `*` NotFound) with 100% reload/refresh persistence.

---

## Phase 04 — `apps/user` Streaming Portal Integration, HLS Player & Real Interactions
**Scope Lock**: `apps/user/src/` only.

1. Wire Home/Browse/Search/Category grids to real `GET /v1/public/videos` & `GET /v1/public/categories` with keyset pagination and filter state synced to URL query params (`?q=`, `?quality=`, `?duration=`, `?sort=`).
2. Build dedicated Watch Page (`/watch/:playbackId`) featuring HLS.js adaptive playback (reusing clean HLS recovery & analytics heartbeat batching to `POST /v1/analytics/events`), chapters, transcript/subtitles toggle, download button (when `allowDownload`), comments & emoji reactions, related videos queue, and clean error/retry handling.
3. Implement real local Library features (History, Watch Later, Liked persistence via `localStorage` synced with `/v1/playback/:playbackId/reactions`) and crisp Toast feedback for every action.
4. Implement optional Access/Premium gate view (driven cleanly if metadata indicates gated content, without breaking public free playback).

---

## Phase 05 — PWA Integration, Docker/Coolify Build & Full E2E Verification
**Scope Lock**: `apps/user/public/`, `Dockerfile`, `package.json`, `DOCKER.md`, `README.md`, tests.

1. Add PWA `manifest.webmanifest`, app icons, offline fallback shell, and service worker registration in `apps/user`.
2. Update `Dockerfile` and root `package.json` (`build`, `lint`, `typecheck`) to include `@hovod/user` in the single-image build (`HOVOD_ROLE=allinone` / `api`).
3. Update `DOCKER.md` and `README.md` with Coolify single-domain & separate-domain (`APP_URL` + `ADMIN_URL`) instructions.
4. Run full verification:
   - All backend + frontend unit tests
   - `npm run check:env-docs` & `npm run check:endpoints`
   - `compile_applet` + `lint_applet`
   - Headless Chromium Playwright verification across:
     - `http://localhost:8080/` (Users Portal: dark/light toggle, search, category URLs, reload persistence, Watch page HLS + Toast)
     - `http://localhost:8080/admin/` (Admin Portal: Quick Admin Login, `/admin/videos`, reload persistence)
     - Host-header simulation confirming `ADMIN_URL` blocks `MainURL/admin/` with `404` while serving Admin on `ADMIN_URL` root `/`.

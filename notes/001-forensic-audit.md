# 001 — Forensic Audit Report (Production Readiness & Dual-Portal Upgrade)

Every finding below is verified directly against the current repository source files and line numbers.

---

## Audit Finding 01 — Single-SPA Static Serving Coupled to Root `/`

**Files & Exact Proof**:
- `apps/api/src/index.ts` (lines 230–263):
```ts
const dashboardDir = path.resolve(__dirname, '../../dashboard/dist');

if (existsSync(dashboardDir)) {
  app.register(fastifyStatic, {
    root: dashboardDir,
    wildcard: false,
    ...
  });
  ...
  app.setNotFoundHandler(async (request, reply) => {
    if (request.url.startsWith('/v1/') || request.url.startsWith('/health/')) {
      reply.code(404);
      return { error: 'Not found' };
    }
    reply.header('Cache-Control', 'no-cache');
    if (hasEmbedEntry && request.url.startsWith('/embed/')) {
      return reply.sendFile('embed.html');
    }
    return reply.sendFile('index.html');
  });
}
```
- **Problem**: `apps/api` unconditionally serves `apps/dashboard/dist` at `/` and treats every non-API/non-embed URL as the Admin Dashboard SPA. There is no `apps/user/dist` serving, no `/admin/` routing, and no host-based separation when `ADMIN_URL` is configured.
- **Fix Plan**: Serve `apps/user/dist` at `/` on the public host, serve `apps/dashboard/dist` either at `/admin/` (when `ADMIN_URL` is unset) or at `/` on the dedicated `ADMIN_URL` host (while strictly returning `404` for `/admin` and `/admin/*` on the public host when `ADMIN_URL` is set). Keep `/embed/*` serving lightweight `embed.html`.

---

## Audit Finding 02 — Admin Dashboard Assumes Root `/` Routing & Asset Paths

**Files & Exact Proof**:
- `apps/dashboard/vite.config.ts` (lines 28–49): No `base` configured (defaults to `/`).
- `apps/dashboard/src/App.tsx` (lines 42, 122, 141):
```tsx
const PUBLIC_ROUTE_RE = /^\/(embed|watch)\/|^\/(login|signup|forgot-password|reset-password|invite|billing)(\/|$)/;
...
<Route index element={<Navigate to="/videos" replace />} />
...
<BrowserRouter>
```
- `apps/dashboard/src/components/layout/Sidebar.tsx` (line 65) & `DashboardLayout.tsx` (line 81):
```tsx
<a href="/videos" className="flex items-center gap-2.5">
```
- `apps/dashboard/src/lib/auth.ts` (lines 2–10, 171–175, 221) & `apps/dashboard/src/components/LoginPage.tsx` (lines 11–16):
```ts
export function loginUrlFromHere(): string {
  const here = window.location.pathname + window.location.search;
  if (isPublicPath(window.location.pathname)) return '/login';
  return `/login?from=${encodeURIComponent(here)}`;
}
```
- **Problem**:
  1. Hardcoded `<a href="/videos">` bypasses React Router `basename` and jumps to the public root `/` instead of `/admin/videos`.
  2. Building Vite with `base: './'` breaks nested URLs like `/admin/videos/:id` (relative `./assets/...` resolves to `/admin/videos/assets/...`).
  3. `auth.ts` `loginUrlFromHere()` captures `window.location.pathname` (including `/admin/...`), which breaks `safeRedirect` or doubles `/admin/admin/...` inside `<BrowserRouter basename="/admin">`.
- **Fix Plan**:
  1. Set `base: '/_admin/'` in `apps/dashboard/vite.config.ts` so all admin JS/CSS assets always resolve from `/_admin/` in BOTH subpath (`/admin/`) and dedicated-domain (`ADMIN_URL`) modes (and block `/_admin/*` with `404` on non-admin hosts when `ADMIN_URL` is set).
  2. Inject/detect `adminBasePath` (`'/admin'` vs `'/'`) dynamically for `<BrowserRouter basename={adminBase}>`, replace `<a href="/videos">` with `<Link to="/videos">`, and strip `adminBase` cleanly in `auth.ts` `stripBasename()`.

---

## Audit Finding 03 — Missing `ADMIN_URL`, Host Header Resolution & Cross-Host Auth Config

**Files & Exact Proof**:
- `apps/api/src/env.ts` (lines 41–46, 176):
```ts
APP_URL: z.string().url().optional(),
DASHBOARD_URL: z.string().url().optional(),
CORS_ORIGIN: z.string().default('*'),
...
export const appUrl = (env.APP_URL ?? env.DASHBOARD_URL ?? 'http://localhost:3000').replace(/\/+$/, '');
```
- `apps/api/src/routes/auth.ts` (lines 31–43, 123):
```ts
const TRUSTED_COOKIE_HOSTS: readonly string[] = Array.from(
  new Set([appUrl, ...corsOrigins].map(...)),
);
...
return { resetUrl: `${appUrl}/reset-password/${raw}`, expiresAt };
```
- `apps/api/src/services/asset.ts` (line 43):
```ts
playerUrl: `${appUrl}/embed/${playbackId}`,
```
- **Problem**:
  1. No `ADMIN_URL` env variable exists in `envSchema`.
  2. When `ADMIN_URL` is on a separate Coolify domain (e.g. `https://admin.site.com` vs `https://site.com`), `TRUSTED_COOKIE_HOSTS` must trust `adminHost`, and password-reset / org-invite / Stripe return URLs must point to `adminUrl` while public `/embed/` and `/watch/` URLs point to `appUrl`.
  3. Behind Coolify (Traefik) or nginx, `x-forwarded-host` can be comma-separated or portless; host matching must compare normalized lowercase hostname/host safely.
- **Fix Plan**: Add `ADMIN_URL: z.string().url().optional()` to `apps/api/src/env.ts`, compute `adminUrl` (falling back to `${appUrl}/admin` when unset) and `adminHost` / `isAdminHost(request)`. Include `adminUrl` host in `TRUSTED_COOKIE_HOSTS` and `corsOrigins` validation.

---

## Audit Finding 04 — No Visibility Flag / Category / Public Catalog Endpoint + `mock-db.ts` Constraint

**Files & Exact Proof**:
- `packages/db/src/schema.ts` (lines 3–26): `assets` has `status`, `title`, `playbackId`, `metadata`, `customMetadata`, `description`, `publicSettings`, `customThumbnailKey`, `durationSec`, `storageBytes`, `createdAt` — **no `visibility` or `category` column**.
- `apps/api/src/routes/playback.ts` (lines 22–28):
```ts
const [asset] = await db
  .select()
  .from(assets)
  .where(and(eq(assets.playbackId, playbackId), eq(assets.status, ASSET_STATUS.READY)))
  .limit(1);
```
- `apps/api/src/routes/comments.ts` (lines 39–45): Inserts comments without checking `asset.publicSettings.showComments`.
- `apps/api/src/mock-db.ts` (lines 857–1017): Only handles Drizzle query builder ops or hardcoded `pool.query` regexes (e.g. `playback_sessions`, `assets COUNT(*)`).
- **Problem**:
  1. Any `ready` asset is publicly playable if `playbackId` is known—there is no `'private'` vs `'unlisted'` vs `'public'` distinction, nor a public catalog endpoint `GET /v1/public/videos`.
  2. Disabling `showComments` in `VideoSettingsModal.tsx` hides the UI box in `WatchPage.tsx`, but `POST /v1/playback/:playbackId/comments` still accepts writes server-side.
  3. Any new catalog query MUST use standard Drizzle query builder (`db.select().from(assets)...`) so dev/demo `mock-db.ts` behaves identically to production MySQL!
- **Fix Plan**:
  1. Add `0007_public_catalog.sql` (`visibility VARCHAR(16) NOT NULL DEFAULT 'public'`, `category VARCHAR(64) NULL`, index on `(status, visibility, created_at)` — safe default preserves existing share links while letting admins mark videos `private`, `unlisted`, or `public`).
  2. Add `GET /v1/public/videos` + `GET /v1/public/videos/:playbackId/related` using Drizzle query builder + keyset cursors (`encodeCursor`/`decodeCursor`).
  3. Reject `private` assets on `GET /v1/playback/:playbackId` (404) and reject comments with 403 when `publicSettings.showComments === false`.

---

## Audit Finding 05 — Documentation Sync CI Checks

**Files & Exact Proof**:
- `scripts/check-env-docs.mjs` (lines 38–92) and `scripts/check-endpoint-docs.mjs` (lines 22–106).
- **Problem**: Adding `ADMIN_URL` to `env.ts` or `/v1/public/videos` to `routes/` will cause `npm run check:env-docs` and `npm run check:endpoints` to exit with code `1` unless `docs/configuration.md`, `.env.example`, and `docs/api-reference.md` / `README.md` are updated in sync.
- **Fix Plan**: Include doc updates inside Phase 01 & Phase 02 and run both scripts in verification.

---

## Audit Finding 06 — User Portal UI Constitution, Theme Tokens, PWA & URL Deep-Linking

**Files & Exact Proof**:
- `apps/dashboard/index.html` & `apps/dashboard/src/index.css`: Dark-only styling (`bg-zinc-950`), no PWA `manifest.webmanifest`, no Service Worker, no global Toast provider.
- Reference `public/assets/aistudio/StreamDock_UI_74bbf923.html`:
  - Uses Tailwind CDN with `font-extrabold`, `rounded-full` pills, `shadow-lg`/`shadow-2xl`, dark-only `#0f0f0f`, and opens video playback in an unrouted `#modal` div (`openVideo(id)`) that resets on browser reload.
- **Fix Plan**: Build `apps/user` using frozen `AGENTS.md` rules: `"Segoe UI"` only, zero shadows, subtle radius, dual `dark`/`light` CSS token switching, global `ui/*` + `layout/*` + `sections/*` primitives, dedicated URL routes (`/`, `/trending`, `/c/:slug`, `/search`, `/watch/:playbackId`, `/history`, `/watch-later`, `/liked`, `/settings`), global Toast reports, and PWA support.

---

## Audit Finding 07 — Dockerfile & Workspace Build Pipeline

**Files & Exact Proof**:
- `Dockerfile` (lines 50–64, 120–122): Only copies `apps/dashboard/package.json`, builds `@hovod/dashboard`, and copies `apps/dashboard/dist`.
- `package.json` (lines 27–31): `"build"`, `"lint"`, `"typecheck"` scripts don't build/lint `@hovod/user` yet.
- **Fix Plan**: Add `apps/user/package.json` to `Dockerfile` build/deps stages, build both `@hovod/dashboard` and `@hovod/user` with `VITE_API_BASE_URL=""`, and copy `apps/user/dist` into the single runtime container.

---

## Exact Scope Lock Matrix Across Phases

| Phase | Allowed Files / Directories (Locked Scope) | Strictly Forbidden to Touch |
|---|---|---|
| **Phase 00 (Current)** | `AGENTS.md`, `notes/*.md`, `apps/user/src/{components,styles,lib}/*` | `apps/api/*`, `apps/dashboard/*`, `apps/worker/*`, `packages/db/*`, `Dockerfile`, `package.json` |
| **Phase 01** | `packages/db/{src/schema.ts,src/constants.ts,migrations/0007_public_catalog.sql,scripts/test-migrations.mjs}`, `apps/api/src/{routes/public.ts,routes/playback.ts,routes/comments.ts,routes/assets.ts,middleware/auth.ts,index.ts}`, `apps/dashboard/src/{components/VideoSettingsModal.tsx,lib/types.ts,lib/i18n/*}`, `docs/api-reference.md` | Auth session logic, Worker transcoding, `apps/user` UI pages |
| **Phase 02** | `apps/api/src/{env.ts,index.ts,routes/auth.ts,routes/orgs.ts,services/asset.ts,services/billing.ts}`, `apps/dashboard/{vite.config.ts,src/App.tsx,src/lib/auth.ts,src/components/LoginPage.tsx,src/components/layout/Sidebar.tsx,src/components/layout/DashboardLayout.tsx}`, `.env.example`, `docs/configuration.md` | Transcoding worker, DB migrations, existing video upload/playback internals |
| **Phase 03** | `apps/user/{package.json,tsconfig.json,vite.config.ts,index.html,eslint.config.js,src/**/*}` | `apps/api/*`, `apps/dashboard/*`, `apps/worker/*`, `packages/db/*` |
| **Phase 04** | `apps/user/src/**/*` (API integration, HLS player, comments, reactions, analytics, paywall UI, toast & library state) | `apps/dashboard/*`, `apps/worker/*`, `packages/db/migrations/0001..0006` |
| **Phase 05** | `apps/user/public/*` (PWA manifest/sw/icons), `Dockerfile`, `package.json`, `DOCKER.md`, `README.md`, tests | Feature logic inside `apps/dashboard` or `apps/worker` |

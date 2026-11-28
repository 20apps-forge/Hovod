# 000 — Baseline Freeze & Architecture Contract

> **Freeze Timestamp**: `2026-11-28`  
> **Repository / Package Version**: `streamdock@1.0.4` (`package.json:1-5`, Node `>=22.23.4`)  
> **Baseline Status**: **FROZEN** prior to Phase 01 bugfix execution. Matched 1:1 with `notes/001-production-forensic-audit.md` (**19 verified bugs**: `BUG-01`..`BUG-19`).

---

## 1. Frozen Workspace Inventory

| Workspace | Package Name | Entry / Config | Role |
|---|---|---|---|
| `packages/db` | `@hovod/db` | `packages/db/src/{schema,constants,index}.ts` | Shared Drizzle MySQL schema, constants, URL SSRF guard, migrations |
| `apps/api` | `@hovod/api` | `apps/api/src/{index,env,db,s3,queue,mock-db}.ts` | Fastify REST API + static portal hosting (`@fastify/static`) |
| `apps/worker` | `@hovod/worker` | `apps/worker/src/{index,env,s3}.ts` | BullMQ worker: FFmpeg HLS transcode, thumbnails, MP4 remux, AI Whisper/LLM |
| `apps/dashboard` | `@hovod/dashboard` | `apps/dashboard/{vite.config.ts,src/main.tsx}` | Admin Studio SPA (built with `base: '/_admin/'`, `main` + `embed` entries) |
| `apps/user` | `@hovod/user` | `apps/user/{vite.config.ts,src/main.tsx}` | Public Video Streaming Portal SPA + PWA (`vite-plugin-pwa`) |

---

## 2. Frozen Database Migrations (`packages/db/migrations/`)

All existing baseline migrations (`0001`–`0007`) are **FROZEN** and MUST NOT be edited retroactively:
- `0001_baseline.sql`
- `0002_playback_sessions.sql`
- `0003_api_hardening.sql`
- `0004_cloud.sql`
- `0005_assets_list_index.sql`
- `0006_repair_asset_json.sql`
- `0007_public_catalog.sql`

> **Rule**: Any database schema additions required in Phase 05 (`BUG-01`, `BUG-02`, `BUG-03`) MUST be introduced cleanly in `0008_*.sql` alongside `packages/db/src/schema.ts` and `apps/api/src/mock-db.ts` parity.

---

## 3. Baseline Automated Verification Snapshot

All root baseline verification commands executed at freeze time exited with `0`:

| Check | Command | Exit Code | Notes |
|---|---|---|---|
| Env Docs Parity | `npm run check:env-docs` | `0` | All API/Worker env vars documented |
| Endpoint Docs Parity | `npm run check:endpoints` | `0` | 60 route paths verified across `apps/api/src/routes/` |
| Full Typecheck | `npm run typecheck` | `0` | All 5 workspaces (`@hovod/db`, `api`, `worker`, `dashboard`, `user`) clean |
| Frontend ESLint | `npm run lint` | `0` | `@hovod/dashboard` and `@hovod/user` clean |

---

## 4. Baseline Runtime, Ports & Build Matrix (Matched Against Audit)

| Component | Baseline Config | Verified Audit Note |
|---|---|---|
| `@hovod/api` | `PORT=3000` (`apps/api/src/env.ts:31`) | Serves REST `/v1/*`, `/health/*`, and static portals in prod (`Dockerfile`) |
| `@hovod/dashboard` | `port: 3000`, `base: '/_admin/'`, no proxy (`apps/dashboard/vite.config.ts:28-35`) | **Collides with API `:3000`** in dev (`BUG-19`) |
| `@hovod/user` | `port: 3002`, `VitePWA devOptions: true`, proxy `/v1` + `/local-storage` (`apps/user/vite.config.ts:87-101`) | **Collides with Compose `API_PORT:-3002`**, missing `/admin`/`/embed`/`/local-storage-upload` proxies, `demo-stream.webm` in `public/` (`BUG-19`) |
| `docker-compose.yml` | API `${API_PORT:-3002}:3000`, MySQL, Redis, MinIO, Worker (`docker-compose.yml:88`) | Shares named volume `/data/uploads` with `UPLOAD_DIR` mismatch in non-Compose defaults (`BUG-17`) |
| `Dockerfile` | `s6-overlay`, `NODE_ENV=production`, `PORT=3000`, `HOVOD_ROLE=allinone` (`Dockerfile:138-150`) | Bundles `apps/user/dist` including `demo-stream.webm` (`BUG-19`) |

---

## 5. Frozen Governance & Regression Lock Rules

Every phase (`Phase 01`..`Phase 05`) MUST obey:
1. **Strict Scope Lock**: Modify ONLY the files explicitly listed in the active Phase's Scope Lock in `notes/002-phase-roadmap.md`.
2. **UI/UX Constitution Preservation (`apps/user`)**: Preserve `"Segoe UI"`, soft weights (`400`/`500`/`600`), zero box shadows, compact radii (`4px`/`6px`/`8px`), dual Dark/Light CSS tokens (`[data-theme="dark"|"light"]`), `src/components/ui/*` primitives, persistent desktop sidebar + mobile collapsible drawer, and URL-per-view refresh safety.
3. **Production vs. Demo Isolation**: Never relax `NODE_ENV=production` infrastructure checks (`apps/api/src/env.ts:104-121`), and keep `isDemoAuth` / `ensureDemoCatalogSeeded` strictly off in production.
4. **Docs Sync Guarantee**: Whenever adding env vars to `apps/*/src/env.ts` or routes to `apps/api/src/routes/*.ts`, update `.env.example` / `docs/api-reference.md` (and any checked docs) so `npm run check:env-docs` and `npm run check:endpoints` continue passing with exit code `0`.
5. **Post-Phase Logging**: Upon completing each phase, immediately update `notes/003-phase-progress-log.md` and `notes/005-actual-implements.md`.

# 000 — Baseline Freeze Record

**Frozen Timestamp**: `2026-11-27`  
**Project Name**: **StreamDock** (rebranded from Hovod)  
**Baseline Status**: Verified Passing (Unit Tests + Build + Lint + Dev Browser Auth E2E)

---

## 1. Verified Baseline State

### Rebranding Completed
- Dashboard HTML & Embed titles: `apps/dashboard/index.html` (`StreamDock Dashboard`), `apps/dashboard/embed.html` (`StreamDock Player`).
- Dashboard UI branding: `AuthShell.tsx`, `Sidebar.tsx`, `DashboardLayout.tsx`, `WatchPage.tsx`, and all 4 locales (`en.ts`, `fr.ts`, `es.ts`, `de.ts`).
- Backend Auth & Branding:
  - `apps/api/src/services/auth-session.ts`: `SESSION_COOKIE_NAME = 'streamdock_session'`, `AUTH_CSRF_VALUE = 'streamdock-dashboard'`, demo accounts `admin@demo.streamdock.local` & `member@demo.streamdock.local`.
  - `apps/api/src/routes/auth.ts`: `DUMMY_PASSWORD_HASH` guard string updated.
  - `apps/api/src/services/email.ts`: All templates branded `StreamDock`.
  - `apps/api/src/services/billing.ts`: Stripe `appInfo.name = 'StreamDock'`.
  - `apps/api/src/index.ts`: Startup banner updated to `StreamDock is ready`.
  - Root `package.json`: `"name": "streamdock"`, description updated.

### Auth Separation Verified
- **Demo Mode (`NODE_ENV !== 'production'`)**: Ephemeral in-memory fallback (`mock-db.ts` + local `/tmp/hovod/storage` S3 fallback), ephemeral JWT secret when omitted, seeded `admin@demo.streamdock.local` / `member@demo.streamdock.local`, `Quick Admin Login` button in `LoginPage.tsx`.
- **Production Mode (`NODE_ENV === 'production'`)**: Requires `JWT_SECRET` (>= 32 chars) and real `DATABASE_URL`, `REDIS_URL`, `S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`; omits `/v1/auth/demo-login`, omits `/local-storage*` routes, omits demo credentials from `/v1/config`.

### Baseline Automated Checks Passed
| Check | Scope | Result |
|---|---|---|
| `apps/api/scripts/test-auth-mode.mts` | Auth mode, cookies, CSRF, prod env | 8 / 8 pass |
| `apps/api/scripts/test-pagination.mjs` | Keyset cursor & LIKE escaping | 5 / 5 pass |
| `apps/api/scripts/test-asset-filters.mjs` | Status & metadata JSON filters | 6 pass, 1 DB-gated skip |
| `apps/api/scripts/test-entitlements.mjs` | Cloud plans & entitlement guard | 7 / 7 pass |
| `apps/dashboard/scripts/test-metadata.mts` | Metadata normalization | 5 / 5 pass |
| `npm run build` (`compile_applet`) | `@hovod/db`, `api`, `worker`, `dashboard` | Pass |
| `npm run lint` (`lint_applet`) | `@hovod/dashboard` ESLint | Pass (0 errors) |

---

## 2. Frozen Contracts (Do Not Break During Updates)
1. **Workspace Package Scopes**: `@hovod/db`, `@hovod/api`, `@hovod/worker`, `@hovod/dashboard` stay intact so `package-lock.json` / `bun.lock` and workspace imports continue resolving.
2. **Existing Applied SQL Migrations**: `packages/db/migrations/0001_baseline.sql` through `0006_repair_asset_json.sql` are immutable. Any schema addition MUST use `0007_*.sql` or higher.
3. **Existing API Endpoints**: All `/v1/assets/*`, `/v1/playback/:playbackId`, `/v1/analytics/*`, `/v1/ai/*`, `/v1/comments`, `/v1/auth/*`, `/v1/orgs/*`, `/v1/invitations/*`, `/v1/billing/*`, `/v1/settings*`, `/health/*`, and `/embed/:playbackId` contracts stay backward-compatible.
4. **S3 Key Layout**: `sources/{assetId}/input.mp4`, `playback/{assetId}/master.m3u8`, `playback/{assetId}/thumbnail.jpg` remain unchanged.

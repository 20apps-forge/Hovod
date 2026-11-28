# 004 — Error Handling Audit & Implementation Matrix

---

## 1. Existing Error Handling Verified in Codebase

### Backend (`apps/api`)
- **Central Fastify Error Handler** (`apps/api/src/middleware/error-handler.ts`):
  - `AppError(statusCode, message, code?)` → JSON `{ error, code? }`
  - `NotFoundError(message)` → `404`
  - `LimitError` (`services/entitlements.ts`) → `402` with `subscription_required` / quota codes
  - `ZodError` → `400` (`Validation failed` + field errors in non-production only)
  - Framework 4xx (`429` rate limit, `413` body too large, `400` malformed JSON, `415` unsupported media) preserved cleanly
  - Unexpected errors logged and masked in production as `500 Internal server error`
- **Auth & Rate Limit Guards** (`apps/api/src/middleware/auth.ts`, `apps/api/src/routes/auth.ts`):
  - Missing/expired JWT or invalid API key → `401` + per-IP failure throttling (`429` with `Retry-After`)
  - Constant-time dummy scrypt hash guard (`DUMMY_PASSWORD_HASH`) prevents email timing enumeration
  - Cookie CSRF origin + `X-Requested-With` check → `403`
- **Infrastructure & SSRF Guards**:
  - `packages/db/src/url-guard.ts`: `BlockedUrlError` blocks private/loopback/metadata IPs on URL imports and webhooks
  - `packages/db/src/migrations.ts`: `MigrationError` aborts boot on failed DDL with advisory lock cleanup
  - `apps/api/src/db.ts` & `apps/api/src/s3.ts`: Production throws fatally if DB/Redis/S3 missing; Dev/Demo gracefully warns and falls back to mock-db / local disk

### Frontend (`apps/dashboard`)
- **HTTP Client** (`apps/dashboard/src/lib/api.ts`):
  - `30s` `AbortController` timeout
  - Typed `ApiError(message, status, code)`
  - Auto `401` session expiration redirect (`/login?from=...`), ignoring auth endpoints
  - Broadcasts `402` via `SUBSCRIPTION_REQUIRED_EVENT` to `SubscriptionGate`
- **Upload Pipeline** (`apps/dashboard/src/lib/upload.ts`, `NewVideoPage.tsx`):
  - Client-side file type/size validation before asset creation
  - `beforeunload` guard while uploading
  - Part retry & resume support on failed multipart chunks

---

## 2. Missing Error Handling & New Additions Required (Phases 01–05)

| Area | Current Gap | Required Addition | Target Phase |
|---|---|---|---|
| **Private Video Guard** | Fixed in Phase 01 (`routes/playback.ts`, `comments.ts`, `ai.ts`, `public.ts`) | Returns `404` for `visibility === 'private'` when requester is not an authenticated owning-org member (Bearer JWT or session cookie) | **Implemented (Phase 01)** |
| **Disabled Comments Guard** | Fixed in Phase 01 (`routes/comments.ts`) | Enforces `403 Comments are disabled for this video` server-side when `publicSettings.showComments === false` | **Implemented (Phase 01)** |
| **Blocked Admin Subpath** | Fixed in Phase 02 (`services/portal-routing.ts`) | Explicit `404 { error: 'Not found' }` via `onRequest` hook + `setNotFoundHandler` on `/admin`, `/admin/*`, `/_admin`, `/_admin/*` when `isDedicatedAdminDomain` and request host !== `adminUrl` | **Implemented (Phase 02)** |
| **Invalid Public Query Params** | Fixed in Phase 01 (`services/public-catalog.ts`, `routes/public.ts`) | Zod validation (`limit`, `cursor`, `quality`, `duration`, `sort`) returning `400` on invalid params or malformed cursors | **Implemented (Phase 01)** |
| **Global Toast Reporting (`apps/user`)** | Fixed across Phase 03 & Phase 04 (`lib/toast.tsx`, `lib/api.ts`, `pages/*`) | `ApiError` surfaces exact server `{ error }` messages through global `showToast(..., 'error')` on pagination, download, reaction, comment, and playback failures | **Implemented (Phase 04)** |
| **HLS Player Recovery & Fallback** | Fixed in Phase 04 (`components/VideoPlayer.tsx`) | `hls.js` network/media automatic recovery (`NETWORK_RETRY_MAX=3`, `MEDIA_RETRY_MAX=2`) plus crisp error overlay with Retry button, native Safari fallback, and Toast feedback | **Implemented (Phase 04)** |
| **Route 404 & Refresh Safety** | Fixed in Phase 03 & Phase 04 (`NotFoundPage.tsx`, `WatchPage.tsx`) | Clean `NotFoundPage` on unknown routes + inline Retry & Back Home card on 404/private `/watch/:playbackId` | **Implemented (Phase 04)** |
| **Offline / PWA Error Handling** | Fixed in Phase 05 (`vite.config.ts`, `public/offline.html`, `lib/pwa.ts`, `lib/api.ts`, `PwaControls.tsx`, `App.tsx`) | Workbox Service Worker offline shell + `/v1/public/*` cache + `OfflineIndicator` banner + offline Toast & `ApiError(..., 'offline')` handling | **Implemented (Phase 05)** |

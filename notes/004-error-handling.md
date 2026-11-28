# 004 — Error Handling Audit & Hardening Plan

> **Audit Basis**: Verified directly against `apps/api/src/middleware/{error-handler,auth}.ts`, `apps/worker/src/index.ts`, `apps/dashboard/src/{main,lib/api,components/WatchPage}.tsx`, and `apps/user/src/{main,lib/api,components/VideoPlayer}.tsx`.

---

## 1. Existing Verified Error Handling (Already Implemented)

### 1.1 Fastify API Global Error Handler (`apps/api/src/middleware/error-handler.ts:24-52`)
- Handles `AppError` (custom status + optional machine-readable `code`), `NotFoundError` (`404`), `ZodError` (`400 Validation failed` with `fieldErrors` hidden in `NODE_ENV=production`), and Fastify plugin `4xx` errors (`429`, `413`, `415`, `400` malformed JSON) cleanly while logging unexpected errors and returning generic `500 Internal server error`:
```ts
    if (error instanceof ZodError) {
      const response: { error: string; details?: Record<string, string[]> } = {
        error: 'Validation failed',
      };
      if (env.NODE_ENV !== 'production') {
        response.details = error.flatten().fieldErrors as Record<string, string[]>;
      }
      return reply.code(400).send(response);
    }
```

### 1.2 API Auth & Rate Limiter Middleware (`apps/api/src/middleware/auth.ts:105-161`)
- Differentiates missing credentials (`401`), expired/revoked JWT (`tokenVersion` mismatch -> `401 Session expired`), and read-only API keys (`403` without burning auth-failure brute-force budget).
- Rate limiter checks fail open (`catch { return false; }`) so a transient limiter issue never takes down authenticated requests (`auth.ts:112-116`).

### 1.3 Worker Retry, Stall Recovery & Process Lifecycle (`apps/worker/src/index.ts:720-856`)
- Distinguishes retryable failures from `UnrecoverableError` (`index.ts:722`), updates job/asset status (`markRetryPending` vs `markAssetFailed`), fires `ASSET_ERROR` webhooks, cleans temp work directories in `finally`, sweeps stale dirs and reconciles interrupted assets on startup, and binds `SIGTERM`, `SIGINT`, `unhandledRejection`, and `uncaughtException` handlers (`index.ts:819-828`).

### 1.4 Dashboard Client Error Boundary & HTTP Interceptor (`apps/dashboard/src/`)
- **React Error Boundary**: `RootErrorBoundary` (`apps/dashboard/src/main.tsx:29-59`) catches uncaught render crashes with a recovery reload UI.
- **API Interceptor**: `apps/dashboard/src/lib/api.ts:82-115` enforces a `30s` `AbortController` timeout, centralizes `401` session expiration logout, broadcasts `402` quota/subscription limits via `SUBSCRIPTION_REQUIRED_EVENT`, and throws typed `ApiError`.

### 1.5 User Portal Retry & HLS Recovery (`apps/user/src/`)
- **Network Retry**: `fetchWithRetry` (`apps/user/src/lib/api.ts:148-173`) retries `502`/`503`/`504` and transient network errors up to `3` times while respecting `AbortError`, and distinguishes offline state (`navigator.onLine === false`).
- **Player Recovery**: `VideoPlayer.tsx:142-160, 252-260` automatically retries fatal `HLS.js` `NETWORK_ERROR` (max `3`) and `MEDIA_ERROR` (max `2`), logs player errors to analytics, and renders a Retry overlay.

---

## 2. Verified Error-Handling Gaps & Additions Required

| Gap ID | Location & Evidence | Failure Behavior Today | Planned Addition (Target Phase) |
|---|---|---|---|
| `ERR-01` | `apps/user/src/main.tsx:9-56` | `apps/user` now wraps the root app in `RootErrorBoundary` styled with `--sd-*` theme tokens and `Go Home` / `Reload` recovery actions. | **RESOLVED (Phase 02)** |
| `ERR-02` | `apps/api/src/routes/settings.ts:148-153` | `DELETE /v1/settings/logo` now catches missing/unreachable S3 object deletion errors gracefully before clearing DB `logoKey`. | **RESOLVED (Phase 01)** |
| `ERR-03` | `apps/api/src/routes/{assets,settings}.ts` | API upload routes now use `publicAcl` (`S3_PUBLIC_ACL`), preventing `500 AccessControlListNotSupported` on R2/ACL-less buckets (`BUG-11`). | **RESOLVED (Phase 01)** |
| `ERR-04` | `apps/api/src/env.ts:121-128` | `NODE_ENV=production` now fails fast if `S3_PUBLIC_BASE_URL` is empty or `/local-storage` (`BUG-12`). | **RESOLVED (Phase 01)** |
| `ERR-05` | `apps/dashboard/src/components/WatchPage.tsx` | Dashboard `WatchPage` now loads/toggles `/v1/playback/:playbackId/reactions` via `postReaction()` and displays a visible `role="alert"` error banner (`[data-testid="reaction-error-banner"]`) on API failure (`BUG-09`). | **RESOLVED (Phase 04)** |
| `ERR-06` | `apps/api/src/mock-db.ts:1029` | `mockPool.query` now emits an explicit `console.warn` on unhandled SQL queries instead of silently masking broken dev queries (`BUG-18`). | **RESOLVED (Phase 03)** |
| `ERR-07` | `apps/api/src/routes/playback.ts:190-207` | Public download checks `playback/{id}/download.mp4` first via `HeadObjectCommand`, falls back to `sourceKey`, and returns `404` only when neither exists (`BUG-14`). | **RESOLVED (Phase 03)** |
| `ERR-08` | `apps/api/src/routes/playback.ts`, `apps/api/src/services/monetization.ts`, `apps/user/src/pages/WatchPage.tsx` | Paid playback now redacts `manifestUrl`, `ai`, and `thumbnailVttUrl` (`paymentRequired: true`) until server entitlement is verified, returns `402 payment_required` on `/download`, requires auth (`401`) on `/checkout`, enforces purchase-session ownership (`403`) on `/checkout/sync`, returns explicit `503 stripe_unavailable` when unconfigured in prod, and surfaces inline paywall errors in `WatchPage`. | **RESOLVED (Phase 05)** |
| `ERR-09` | `apps/user/src/lib/api.ts`, `apps/api/src/routes/playback.ts` | User portal `requestJson` now attaches Bearer JWT alongside `Path=/v1` session cookies, and playback auth checks `users.tokenVersion` against revoked tokens (`BUG-07`). | **RESOLVED (Phase 02)** |
| `ERR-10` | `apps/api/src/index.ts:271-277` | API process now binds structured `unhandledRejection` & `uncaughtException` logging/shutdown hooks matching worker. | **RESOLVED (Phase 01)** |

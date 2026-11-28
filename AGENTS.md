# AGENTS.md — StreamDock Governance & UI Design Constitution

This document is the binding engineering and UI/UX rulebook for **StreamDock**. Every update, bugfix, and new page MUST follow these rules strictly.

---

## 1. Monorepo Architecture & Scope Lock Discipline

```text
streamdock/
├── packages/db/        # Shared Drizzle schema, constants, SQL migrations, URL guard
├── apps/api/           # Single Fastify server (REST API + dual SPA static hosting)
├── apps/worker/        # FFmpeg HLS transcoding, thumbnails, AI subtitles/chapters
├── apps/dashboard/     # Admin Panel (mounted at /admin/ or dedicated ADMIN_URL host)
├── apps/user/          # Public Video Streaming Portal (mounted at / on main domain)
└── notes/              # Baseline freeze, forensic audit, phase roadmap, progress & error logs
```

### Strict Scope Lock Rules
1. **Never break or alter working features** outside the active phase's Scope Lock listed in `notes/002-phase-roadmap.md`.
2. **Single database & minimal API**: `apps/user` and `apps/dashboard` share `@hovod/db` and `apps/api`. Never duplicate endpoints or spin up a second database.
3. **Preserve internal workspace contracts**: Keep `@hovod/*` workspace names, existing `packages/db/migrations/0001..0006` files untouched, and always keep Drizzle schema changes paired with numbered SQL migrations and `apps/api/src/mock-db.ts` parity.
4. **Doc checks**: Whenever adding env vars to `apps/*/src/env.ts` or Fastify routes to `apps/api/src/routes/*.ts`, update documentation so `npm run check:env-docs` and `npm run check:endpoints` pass.
5. **Log every phase**: Update `notes/003-phase-progress-log.md` and `notes/005-actual-implements.md` immediately upon completing any phase.

---

## 2. Frozen UI/UX Design Constitution (100% Mandatory)

All UI work across `apps/user` (and any new shared UI primitives) MUST follow every rule below without exception:

### 2.1 Typography & Font Lock
- **Font Family**: **One and only `"Segoe UI"`** (`font-family: "Segoe UI", sans-serif`). No external web fonts, no display fonts, no mixed font families.
- **Font Weights**: Smooth, soft, clean weights only (`400` normal, `500` medium, `600` semibold ceiling). Heavy/bold weights (`font-bold`, `font-extrabold`, `font-black`) are forbidden.
- **Zero Noise Text**: No `extraText`, `subTitle`, `subDescription`, `extraIntro`, marketing fluff, or multi-line filler copy. Keep labels crisp, direct, and compact.

### 2.2 Clean & Compact Visual Tokens
- **Compact Density**: Small, clean, modern layout proportions suited for fast browsing and video playback.
- **No Box Shadows or Glows**: Zero `box-shadow` (`shadow-none`) and zero glowing/neon highlights. Depth is expressed solely through subtle surface contrast and `1px solid` hairline borders.
- **Minimal Border Radius**: Compact radius tokens only (`--sd-radius-sm: 4px`, `--sd-radius-md: 6px`, `--sd-radius-lg: 8px`). Avoid oversized pill bloat or overly rounded containers.
- **Restrained Color Palette**: Soft, calm neutral surfaces + **1–2 clean accent colors maximum** (`--sd-accent`, `--sd-accent-hover`). Semantic status colors (success, warning, error) are muted and functional only.

### 2.3 Dual Theme Support (Dark & Light)
- Both **`dark`** (`[data-theme="dark"]`) and **`light`** (`[data-theme="light"]`) themes MUST be supported globally.
- Switching themes MUST change **CSS color variables only** (`--sd-bg`, `--sd-surface`, `--sd-surface-hover`, `--sd-border`, `--sd-text`, `--sd-text-muted`, `--sd-accent`). Font family, sizes, spacing, borders, and layout geometry MUST remain identical across both themes.

---

## 3. Global Component-Driven Design Rules

**No per-page or inline styling is permitted.** Every visual element across every page MUST be built strictly from shared tokens and global primitives:

| Concern | Single Source of Truth | Rule |
|---|---|---|
| Colors, themes, spacing, radius, font, sizes | `src/styles/globals.css` | All pages read CSS tokens via UI primitives only |
| Utility class merging | `src/lib/cn.ts` | Always merge classes via `cn(...)` |
| Buttons, Inputs, Cards, Modals | `src/components/ui/` | `Button`, `Input`, `Card`, `Modal`, badges, alerts, skeletons, tables, forms, icons, text primitives |
| Page shell, header, sidebar, footer | `src/components/layout/` | `Navbar`, `Sidebar`, `Footer`, `MainLayout` |
| Feature sections | `src/components/sections/` | Compose `ui/*` primitives; zero custom palette/font/shadow overrides |

> **Golden Rule**: Changing one token in `styles/globals.css` or one primitive in `components/ui/` MUST update the entire application consistently across every page.

### Reference Alignment (`StreamDock_UI_74bbf923.html`)
- Follow `StreamDock_UI_74bbf923.html` for **information architecture and user flow**: sticky compact top header with centered search + quick filters, category strip, high-density responsive video grid, collapsible sidebar/drawer, watch/player view with metadata/reactions/tags/related queue, optional paywall state, and bottom toast bar.
- **Mandatory normalization**: Replace raw pill radii, `shadow-*` classes, `font-extrabold` weights, and modal-only playback from the HTML reference with our frozen Design Constitution (`Segoe UI`, zero shadows, subtle radius, dual dark/light CSS tokens, `components/ui/*` primitives, and URL-routed Watch/Category/Library pages).

---

## 4. Responsive, PWA, Routing & Toast Rules

1. **Responsive + PWA**:
   - **Desktop**: Clean compact top header + persistent/collapsible left `Sidebar`.
   - **Mobile**: Native mobile-app feel with responsive top bar, slide-out drawer / touch-friendly controls, Web App Manifest, and Service Worker offline shell (PWA supported).
2. **Unique URL Per View & Refresh Persistence**:
   - Every page and inner view (Home `/`, Category `/c/:slug`, Search `/search?q=...`, Watch `/watch/:playbackId`, Library/History/Watch Later/Liked, Settings `/settings`, Admin `/admin/...`) MUST have a unique URL managed cleanly under its base URL.
   - Reloading or refreshing ANY inner route MUST keep the user on that exact route and view—never redirect unexpectedly to the home page.
3. **Real Toast & Action Reporting**:
   - Every user action (save, unlock, comment, reaction, theme switch, upload, copy link, error) MUST show an immediate, accurate Toast report reflecting the real server/runtime outcome (exact success, error, or failure message—never fake success).

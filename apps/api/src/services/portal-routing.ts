export interface ParsedAdminConfig {
  adminUrl: string;
  adminBasePath: '/' | '/admin';
  isDedicatedAdminDomain: boolean;
}

export function normalizeUrlNoTrailingSlash(url: string): string {
  return url.replace(/\/+$/, '');
}

export function parseAdminUrlConfig(appUrl: string, rawAdminUrl?: string): ParsedAdminConfig {
  const trimmed = rawAdminUrl?.trim();
  if (!trimmed) {
    return {
      adminUrl: `${normalizeUrlNoTrailingSlash(appUrl)}/admin`,
      adminBasePath: '/admin',
      isDedicatedAdminDomain: false,
    };
  }
  return {
    adminUrl: normalizeUrlNoTrailingSlash(trimmed),
    adminBasePath: '/',
    isDedicatedAdminDomain: true,
  };
}

function firstHeaderValue(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) return value[0];
  return value;
}

/**
 * Extract the normalized client-facing Host header (preferring `X-Forwarded-Host`
 * from Traefik / Coolify / reverse proxies, falling back to `Host`).
 */
export function extractRequestHost(headers: Record<string, string | string[] | undefined>): string {
  const raw = firstHeaderValue(headers['x-forwarded-host']) ?? firstHeaderValue(headers['host']) ?? '';
  return raw.split(',')[0]?.trim().toLowerCase() ?? '';
}

function stripDefaultPort(host: string): string {
  if (host.startsWith('[')) {
    const endBracket = host.indexOf(']');
    if (endBracket !== -1) {
      return host.slice(0, endBracket + 1);
    }
  }
  const idx = host.lastIndexOf(':');
  return idx === -1 ? host : host.slice(0, idx);
}

/**
 * Compare an HTTP `Host` / `X-Forwarded-Host` value against a configured URL (`APP_URL` / `ADMIN_URL`).
 * When the target URL includes a non-default port (e.g. `http://localhost:3001`), the port must match too.
 */
export function matchesHostUrl(requestHost: string, targetUrl: string): boolean {
  const normalizedReq = requestHost.trim().toLowerCase();
  if (!normalizedReq) return false;
  try {
    const parsed = new URL(targetUrl);
    if (parsed.port) {
      return normalizedReq === parsed.host.toLowerCase();
    }
    return stripDefaultPort(normalizedReq) === parsed.hostname.toLowerCase();
  } catch {
    return false;
  }
}

export function isAdminSubpath(pathname: string): boolean {
  return (
    pathname === '/admin' ||
    pathname.startsWith('/admin/') ||
    pathname === '/_admin' ||
    pathname.startsWith('/_admin/')
  );
}

export type PortalRouteDecision =
  | { target: 'api-404' }
  | { target: 'not-found' }
  | { target: 'embed' }
  | { target: 'dashboard'; basename: '/' | '/admin' }
  | { target: 'user-portal' };

export interface PortalResolveInput {
  pathname: string;
  headers: Record<string, string | string[] | undefined>;
  isDedicatedAdminDomain: boolean;
  adminUrl: string;
  hasDashboard: boolean;
  hasUserPortal: boolean;
  hasEmbedEntry: boolean;
}

/**
 * Determine which portal (User Portal, Admin Dashboard, Embed Player, or 404) handles a request.
 *
 * - Single-domain mode (`!isDedicatedAdminDomain`):
 *   - `/admin` & `/admin/*` -> Admin Dashboard (`basename: '/admin'`)
 *   - `/embed/*` -> Embed Player (`embed.html`)
 *   - All other non-API routes -> User Portal when built, otherwise Dashboard fallback (`basename: '/'`)
 *
 * - Separate-domain mode (`isDedicatedAdminDomain`, e.g. Coolify `APP_URL` + `ADMIN_URL`):
 *   - On `adminUrl` host -> Admin Dashboard at `/` (`basename: '/'`)
 *   - On any other host (`mainHost`):
 *     - `/admin`, `/admin/*`, `/_admin`, `/_admin/*` -> strict `404 Not Found`
 *     - `/embed/*` -> Embed Player (`embed.html`)
 *     - All other routes -> User Portal (`404` if not built, never falling back to Admin)
 */
export function resolvePortalAction(input: PortalResolveInput): PortalRouteDecision {
  const pathname = input.pathname || '/';
  if (
    pathname.startsWith('/v1/') ||
    pathname.startsWith('/health/') ||
    pathname.startsWith('/local-storage')
  ) {
    return { target: 'api-404' };
  }

  const reqHost = extractRequestHost(input.headers);
  const onAdminHost = input.isDedicatedAdminDomain && matchesHostUrl(reqHost, input.adminUrl);

  if (input.isDedicatedAdminDomain) {
    if (onAdminHost) {
      if (input.hasEmbedEntry && pathname.startsWith('/embed/')) {
        return { target: 'embed' };
      }
      return input.hasDashboard ? { target: 'dashboard', basename: '/' } : { target: 'not-found' };
    }
    if (isAdminSubpath(pathname)) {
      return { target: 'not-found' };
    }
    if (input.hasEmbedEntry && pathname.startsWith('/embed/')) {
      return { target: 'embed' };
    }
    return input.hasUserPortal ? { target: 'user-portal' } : { target: 'not-found' };
  }

  // Single-domain mode
  if (input.hasEmbedEntry && pathname.startsWith('/embed/')) {
    return { target: 'embed' };
  }
  if (pathname === '/admin' || pathname.startsWith('/admin/')) {
    return input.hasDashboard ? { target: 'dashboard', basename: '/admin' } : { target: 'not-found' };
  }
  if (input.hasUserPortal) {
    return { target: 'user-portal' };
  }
  return input.hasDashboard ? { target: 'dashboard', basename: '/' } : { target: 'not-found' };
}

function escapeHtmlAttr(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function injectDashboardMeta(
  html: string,
  opts: { basename: '/' | '/admin'; publicOrigin?: string | null },
): string {
  const tags = [
    `<meta name="streamdock-admin-base" content="${escapeHtmlAttr(opts.basename)}" />`,
    ...(opts.publicOrigin
      ? [`<meta name="streamdock-public-url" content="${escapeHtmlAttr(opts.publicOrigin)}" />`]
      : []),
  ].join('\n    ');

  if (html.includes('</head>')) {
    return html.replace('</head>', `    ${tags}\n  </head>`);
  }
  return `${tags}\n${html}`;
}

export function rewriteEmbedAssetsForMainHost(html: string): string {
  return html.replace(/(["'])\/_admin\/assets\//g, '$1/_embed/assets/');
}

export interface RegisterPortalStaticOptions {
  dashboardDir: string;
  userDir: string;
  isDedicatedAdminDomain: boolean;
  adminUrl: string;
  explicitPublicAppUrl?: string | null;
  isProduction?: boolean;
}

export async function registerPortalStatic(
  app: import('fastify').FastifyInstance,
  opts: RegisterPortalStaticOptions,
): Promise<{ hasDashboard: boolean; hasUserPortal: boolean; hasEmbedEntry: boolean }> {
  const { existsSync } = await import('node:fs');
  const { readFile } = await import('node:fs/promises');
  const path = await import('node:path');
  const { default: fastifyStatic } = await import('@fastify/static');

  const dashboardIndexPath = path.join(opts.dashboardDir, 'index.html');
  const embedIndexPath = path.join(opts.dashboardDir, 'embed.html');
  const userIndexPath = path.join(opts.userDir, 'index.html');

  const hasDashboard = existsSync(dashboardIndexPath);
  const hasEmbedEntry = existsSync(embedIndexPath);
  const hasUserPortal = existsSync(userIndexPath);

  if (opts.isDedicatedAdminDomain) {
    app.addHook('onRequest', async (request, reply) => {
      const pathname = request.url.split('?')[0] ?? '/';
      if (isAdminSubpath(pathname) && !matchesHostUrl(extractRequestHost(request.headers), opts.adminUrl)) {
        return reply.code(404).send({ error: 'Not found' });
      }
    });
  }

  const setStaticHeaders: NonNullable<import('@fastify/static').FastifyStaticOptions['setHeaders']> = (
    res,
    filePath,
  ) => {
    if (filePath.endsWith('.html')) {
      res.setHeader('Cache-Control', 'no-cache');
    } else {
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    }
  };

  if (hasDashboard) {
    await app.register(fastifyStatic, {
      root: opts.dashboardDir,
      prefix: '/_admin/',
      wildcard: false,
      index: false,
      decorateReply: false,
      setHeaders: setStaticHeaders,
    });

    const dashboardAssetsDir = path.join(opts.dashboardDir, 'assets');
    if (existsSync(dashboardAssetsDir)) {
      await app.register(fastifyStatic, {
        root: dashboardAssetsDir,
        prefix: '/_embed/assets/',
        wildcard: false,
        index: false,
        decorateReply: false,
        setHeaders: setStaticHeaders,
      });
    }
  }

  if (hasUserPortal) {
    await app.register(fastifyStatic, {
      root: opts.userDir,
      prefix: '/',
      wildcard: false,
      index: false,
      decorateReply: false,
      setHeaders: setStaticHeaders,
    });
  }

  if (hasDashboard || hasUserPortal) {
    const cache = new Map<string, string>();
    const readHtml = async (filePath: string): Promise<string> => {
      if (opts.isProduction && cache.has(filePath)) {
        return cache.get(filePath)!;
      }
      const content = await readFile(filePath, 'utf8');
      if (opts.isProduction) cache.set(filePath, content);
      return content;
    };

    app.setNotFoundHandler(async (request, reply) => {
      const pathname = request.url.split('?')[0] ?? '/';
      const decision = resolvePortalAction({
        pathname,
        headers: request.headers,
        isDedicatedAdminDomain: opts.isDedicatedAdminDomain,
        adminUrl: opts.adminUrl,
        hasDashboard,
        hasUserPortal,
        hasEmbedEntry,
      });

      if (decision.target === 'api-404' || decision.target === 'not-found') {
        reply.code(404);
        return { error: 'Not found' };
      }

      reply.header('Cache-Control', 'no-cache');
      reply.type('text/html; charset=utf-8');

      if (decision.target === 'embed') {
        const raw = await readHtml(embedIndexPath);
        return rewriteEmbedAssetsForMainHost(raw);
      }

      if (decision.target === 'dashboard') {
        const raw = await readHtml(dashboardIndexPath);
        return injectDashboardMeta(raw, {
          basename: decision.basename,
          publicOrigin: opts.isDedicatedAdminDomain ? opts.explicitPublicAppUrl : null,
        });
      }

      return readHtml(userIndexPath);
    });
  }

  return { hasDashboard, hasUserPortal, hasEmbedEntry };
}

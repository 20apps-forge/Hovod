import os from 'node:os';
import { nanoid } from 'nanoid';
import {
  createDb,
  ID_LENGTH,
  ORG_ROLE,
  MIGRATIONS_DIR,
  runMigrations as runDbMigrations,
  type MigrationLogger,
} from '@hovod/db';
import { env, hasExternalDb, isProduction } from './env.js';
import { hashPassword } from './services/cloud.js';
import { createMockDb } from './mock-db.js';

/* ─── Auto-detect DB pool size from hardware ──────────────── */
const totalMemGB = os.totalmem() / (1024 ** 3);
// ~3 connections per GB, capped at [10, 50]
const autoPoolSize = Math.min(50, Math.max(10, Math.floor(totalMemGB * 3)));
const poolSize = env.DB_POOL_SIZE ?? autoPoolSize;

type RealDbReturn = ReturnType<typeof createDb>;

let realInstance: RealDbReturn | null = null;
let mockInstance: ReturnType<typeof createMockDb> | null = null;
let usingMock = !hasExternalDb && !isProduction;

if (hasExternalDb) {
  try {
    realInstance = createDb(env.DATABASE_URL, {
      connectionLimit: poolSize,
      idleTimeout: 60_000,
    });
  } catch (err) {
    if (isProduction) throw err;
    usingMock = true;
  }
}

if (usingMock && !isProduction) {
  mockInstance = createMockDb();
}

function activeDb(): RealDbReturn['db'] {
  if (usingMock || !realInstance) {
    if (!mockInstance) mockInstance = createMockDb();
    return mockInstance.db as unknown as RealDbReturn['db'];
  }
  return realInstance.db;
}

function activePool(): RealDbReturn['pool'] {
  if (usingMock || !realInstance) {
    if (!mockInstance) mockInstance = createMockDb();
    return mockInstance.pool as unknown as RealDbReturn['pool'];
  }
  return realInstance.pool;
}

export const db = new Proxy({} as RealDbReturn['db'], {
  get(_target, prop, receiver) {
    const inst = activeDb();
    const val = Reflect.get(inst as object, prop, receiver);
    return typeof val === 'function' ? val.bind(inst) : val;
  },
});

export const pool = new Proxy({} as RealDbReturn['pool'], {
  get(_target, prop, receiver) {
    const inst = activePool();
    const val = Reflect.get(inst as object, prop, receiver);
    return typeof val === 'function' ? val.bind(inst) : val;
  },
});

export function isMockDb(): boolean {
  return usingMock;
}

/**
 * Verify DB connectivity at startup. Falls back to the in-memory mock DB if
 * `DATABASE_URL` is unset or unreachable.
 */
export async function initDb(logger: MigrationLogger = console): Promise<void> {
  const logInfo = logger.info ? logger.info.bind(logger) : logger.warn.bind(logger);
  if (!hasExternalDb || !realInstance) {
    if (isProduction) {
      throw new Error('Production mode requires a valid DATABASE_URL and real MySQL/MariaDB database');
    }
    usingMock = true;
    if (!mockInstance) mockInstance = createMockDb();
    logInfo('[Dev/Demo] DATABASE_URL not configured — using in-memory database (data resets on restart)');
    return;
  }
  let timer: NodeJS.Timeout | null = null;
  try {
    await Promise.race([
      realInstance.pool.query('SELECT 1'),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('Connection timeout')), isProduction ? 5000 : 1500);
      }),
    ]);
    usingMock = false;
  } catch (err) {
    if (isProduction) {
      throw new Error(`Production database connection failed: ${(err as Error).message}`);
    }
    usingMock = true;
    if (!mockInstance) mockInstance = createMockDb();
    realInstance.pool.end().catch(() => {});
    logInfo(`[Dev/Demo] Database unreachable (${(err as Error).message}) — falling back to in-memory database`);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Apply pending SQL migrations from `packages/db/migrations`.
 *
 * Delegates to the shared runner in `@hovod/db` (advisory lock, `schema_migrations`
 * bookkeeping, legacy-install repair). Any failure is rethrown so the boot aborts.
 */
export async function runMigrations(logger: MigrationLogger = console): Promise<void> {
  if (usingMock) return;
  await runDbMigrations(activePool(), { migrationsDir: MIGRATIONS_DIR, logger });
}

/**
 * Bootstrap migration for self-hosted → unified mode.
 *
 * When upgrading from a self-hosted instance (no auth), existing assets have
 * org_id = NULL. This function creates a default admin user and organization,
 * assigns orphaned assets, and applies the NOT NULL constraint.
 */
export async function bootstrapDefaultOrg(): Promise<void> {
  if (usingMock) return;

  const currentPool = activePool();
  const [result] = await currentPool.query(
    'SELECT COUNT(*) as cnt FROM assets WHERE org_id IS NULL',
  ) as any;
  const nullCount = result?.[0]?.cnt ?? 0;

  if (nullCount === 0) {
    // Ensure NOT NULL constraint (idempotent)
    await currentPool.query(
      'ALTER TABLE assets MODIFY org_id VARCHAR(36) NOT NULL',
    ).catch(() => { /* already NOT NULL */ });
    return;
  }

  // Check if a default org already exists
  const DEFAULT_ORG_SLUG = 'default';
  const [existingOrg] = await currentPool.query(
    'SELECT id FROM organizations WHERE slug = ?',
    [DEFAULT_ORG_SLUG],
  ) as any;

  let defaultOrgId: string;

  if (existingOrg?.[0]?.id) {
    defaultOrgId = existingOrg[0].id;
  } else {
    const userId = nanoid(ID_LENGTH.USER);
    const orgId = nanoid(ID_LENGTH.ORG);
    const memberId = nanoid(ID_LENGTH.MEMBER);
    const tempPassword = nanoid(32);

    await currentPool.query(
      'INSERT INTO users (id, email, password_hash, name) VALUES (?, ?, ?, ?)',
      [userId, 'admin@localhost', hashPassword(tempPassword), 'Admin'],
    );

    await currentPool.query(
      'INSERT INTO organizations (id, name, slug, owner_id) VALUES (?, ?, ?, ?)',
      [orgId, 'Default', DEFAULT_ORG_SLUG, userId],
    );

    await currentPool.query(
      'INSERT INTO org_members (id, org_id, user_id, role) VALUES (?, ?, ?, ?)',
      [memberId, orgId, userId, ORG_ROLE.OWNER],
    );

    defaultOrgId = orgId;

    console.log('='.repeat(60));
    console.log('MIGRATION: Created default organization and admin user');
    console.log(`  Email:    admin@localhost`);
    console.log(`  Password: ${tempPassword}`);
    console.log('  IMPORTANT: Change this password after login!');
    console.log('='.repeat(60));
  }

  // Assign orphaned assets and settings to the default org
  await currentPool.query('UPDATE assets SET org_id = ? WHERE org_id IS NULL', [defaultOrgId]);
  await currentPool.query('UPDATE settings SET org_id = ? WHERE org_id IS NULL', [defaultOrgId]);
  // Sessions imported by migration 0002 from assets that had no org yet
  await currentPool.query("UPDATE playback_sessions SET org_id = ? WHERE org_id = ''", [defaultOrgId]);

  // Apply NOT NULL constraint
  await currentPool.query(
    'ALTER TABLE assets MODIFY org_id VARCHAR(36) NOT NULL',
  ).catch(() => { /* already NOT NULL */ });

  console.log(`Migration complete: ${nullCount} assets assigned to org ${defaultOrgId}`);
}

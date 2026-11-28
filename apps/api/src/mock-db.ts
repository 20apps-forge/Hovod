import {
  getTableColumns,
  getTableName,
  is,
  SQL,
  type Column,
  type Table,
} from 'drizzle-orm';
import { MySqlDialect } from 'drizzle-orm/mysql-core';
import * as schema from '@hovod/db';

const dialect = new MySqlDialect();

interface TableMeta {
  name: string;
  columns: Record<string, Column>;
  dbToCamel: Map<string, string>;
  primaryKeys: string[];
}

const ALL_TABLES: Table[] = [
  schema.assets,
  schema.renditions,
  schema.jobs,
  schema.aiJobs,
  schema.playbackSessions,
  schema.settings,
  schema.comments,
  schema.reactions,
  schema.videoVotes,
  schema.viewerLibraryItems,
  schema.videoPurchases,
  schema.users,
  schema.organizations,
  schema.orgMembers,
  schema.apiKeys,
  schema.stripeEvents,
  schema.usageMonthly,
  schema.orgInvitations,
  schema.passwordResets,
];

const tableMetaByName = new Map<string, TableMeta>();
for (const tbl of ALL_TABLES) {
  const name = getTableName(tbl);
  const columns = getTableColumns(tbl);
  const dbToCamel = new Map<string, string>();
  const primaryKeys: string[] = [];
  for (const [camel, col] of Object.entries(columns)) {
    dbToCamel.set(col.name, camel);
    if (col.primary) primaryKeys.push(camel);
  }
  tableMetaByName.set(name, { name, columns, dbToCamel, primaryKeys });
}

function getMeta(table: Table): TableMeta {
  const name = getTableName(table);
  const meta = tableMetaByName.get(name);
  if (meta) return meta;
  const columns = getTableColumns(table);
  const dbToCamel = new Map<string, string>();
  const primaryKeys: string[] = [];
  for (const [camel, col] of Object.entries(columns)) {
    dbToCamel.set(col.name, camel);
    if (col.primary) primaryKeys.push(camel);
  }
  const built = { name, columns, dbToCamel, primaryKeys };
  tableMetaByName.set(name, built);
  return built;
}

type Row = Record<string, unknown>;

/* ─── SQL expression tokenizer & evaluator for Drizzle WHERE clauses ───────── */

type Token =
  | { type: 'paren'; value: '(' | ')' }
  | { type: 'comma' }
  | { type: 'param'; index: number }
  | { type: 'ident'; table?: string; col: string }
  | { type: 'str'; value: string }
  | { type: 'num'; value: number }
  | { type: 'op'; value: string }
  | { type: 'kw'; value: string };

function tokenizeSql(sqlStr: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  let paramIdx = 0;
  const len = sqlStr.length;

  while (i < len) {
    const ch = sqlStr[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (ch === '(' || ch === ')') {
      tokens.push({ type: 'paren', value: ch });
      i++;
      continue;
    }
    if (ch === ',') {
      tokens.push({ type: 'comma' });
      i++;
      continue;
    }
    if (ch === '?') {
      tokens.push({ type: 'param', index: paramIdx++ });
      i++;
      continue;
    }
    if (ch === "'") {
      let str = '';
      i++;
      while (i < len) {
        if (sqlStr[i] === "'" && sqlStr[i + 1] === "'") {
          str += "'";
          i += 2;
        } else if (sqlStr[i] === '\\' && i + 1 < len) {
          str += sqlStr[i + 1];
          i += 2;
        } else if (sqlStr[i] === "'") {
          i++;
          break;
        } else {
          str += sqlStr[i++];
        }
      }
      tokens.push({ type: 'str', value: str });
      continue;
    }
    if (ch === '`') {
      const readQuoted = () => {
        i++; // skip opening `
        let out = '';
        while (i < len && sqlStr[i] !== '`') out += sqlStr[i++];
        i++; // skip closing `
        return out;
      };
      const first = readQuoted();
      if (sqlStr[i] === '.' && sqlStr[i + 1] === '`') {
        i++; // skip .
        const second = readQuoted();
        tokens.push({ type: 'ident', table: first, col: second });
      } else {
        tokens.push({ type: 'ident', col: first });
      }
      continue;
    }
    if (sqlStr.slice(i, i + 2) === '<>' || sqlStr.slice(i, i + 2) === '!=' || sqlStr.slice(i, i + 2) === '<=' || sqlStr.slice(i, i + 2) === '>=') {
      tokens.push({ type: 'op', value: sqlStr.slice(i, i + 2) });
      i += 2;
      continue;
    }
    if (ch === '=' || ch === '<' || ch === '>') {
      tokens.push({ type: 'op', value: ch });
      i++;
      continue;
    }
    if (/[0-9-]/.test(ch) && (ch !== '-' || /[0-9]/.test(sqlStr[i + 1] ?? ''))) {
      let numStr = ch;
      i++;
      while (i < len && /[0-9.]/.test(sqlStr[i])) numStr += sqlStr[i++];
      tokens.push({ type: 'num', value: Number(numStr) });
      continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      let word = '';
      while (i < len && /[A-Za-z0-9_]/.test(sqlStr[i])) word += sqlStr[i++];
      const upper = word.toUpperCase();
      if (['AND', 'OR', 'NOT', 'IS', 'NULL', 'IN', 'LIKE', 'JSON_CONTAINS', 'JSON_OBJECT', 'TRUE', 'FALSE'].includes(upper)) {
        tokens.push({ type: 'kw', value: upper });
      } else if (sqlStr[i] === '.') {
        i++;
        let colWord = '';
        while (i < len && /[A-Za-z0-9_]/.test(sqlStr[i])) colWord += sqlStr[i++];
        tokens.push({ type: 'ident', table: word, col: colWord });
      } else {
        tokens.push({ type: 'ident', col: word });
      }
      continue;
    }
    i++;
  }
  return tokens;
}

type RowContext = Map<string, Row>; // tableName -> row

function resolveIdent(ctx: RowContext, table: string | undefined, col: string): unknown {
  if (table) {
    const row = ctx.get(table);
    if (!row) return undefined;
    const meta = tableMetaByName.get(table);
    const camel = meta?.dbToCamel.get(col) ?? col;
    return row[camel];
  }
  for (const [tName, row] of ctx.entries()) {
    const meta = tableMetaByName.get(tName);
    const camel = meta?.dbToCamel.get(col) ?? col;
    if (camel in row) return row[camel];
  }
  return undefined;
}

function likeMatch(haystack: unknown, pattern: unknown): boolean {
  if (typeof haystack !== 'string' || typeof pattern !== 'string') return false;
  // Convert SQL LIKE pattern (with \ escape for \%, \_, \\) to RegExp
  let regexStr = '^';
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i];
    if (c === '\\' && i + 1 < pattern.length) {
      regexStr += pattern[i + 1].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      i++;
    } else if (c === '%') {
      regexStr += '.*';
    } else if (c === '_') {
      regexStr += '.';
    } else {
      regexStr += c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }
  }
  regexStr += '$';
  return new RegExp(regexStr, 'is').test(haystack);
}

function parseIsoDateMs(v: unknown): number | null {
  if (v instanceof Date) return v.getTime();
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(\.\d+)?Z?$/.test(v)) {
    const iso = v.endsWith('Z') ? v.replace(' ', 'T') : `${v.replace(' ', 'T')}Z`;
    const ms = Date.parse(iso);
    return Number.isNaN(ms) ? null : ms;
  }
  return null;
}

function cmpVal(v: unknown): number | string | null {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return v.getTime();
  if (typeof v === 'boolean') return v ? 1 : 0;
  return v as number | string;
}

function cmpPair(a: unknown, b: unknown): [number | string | null, number | string | null] {
  if (a instanceof Date || b instanceof Date) {
    const da = parseIsoDateMs(a);
    const db = parseIsoDateMs(b);
    if (da !== null && db !== null) return [da, db];
  }
  return [cmpVal(a), cmpVal(b)];
}

function eqVal(a: unknown, b: unknown): boolean {
  const [ca, cb] = cmpPair(a, b);
  if (ca === null || cb === null) return false;
  return ca === cb;
}

function evaluateWhere(expr: SQL | undefined, ctx: RowContext): boolean {
  if (!expr) return true;
  const { sql: sqlStr, params } = dialect.sqlToQuery(expr);
  const tokens = tokenizeSql(sqlStr);
  let pos = 0;

  const peek = () => tokens[pos];
  const next = () => tokens[pos++];
  const isParen = (t: Token | undefined, v: '(' | ')') => t?.type === 'paren' && t.value === v;
  const isKw = (t: Token | undefined, v: string) => t?.type === 'kw' && t.value === v;

  function parseValue(): unknown {
    const t = peek();
    if (!t) return undefined;
    if (t.type === 'param') {
      next();
      return params[t.index];
    }
    if (t.type === 'str') {
      next();
      return t.value;
    }
    if (t.type === 'num') {
      next();
      return t.value;
    }
    if (t.type === 'ident') {
      next();
      return resolveIdent(ctx, t.table, t.col);
    }
    if (t.type === 'kw' && t.value === 'NULL') {
      next();
      return null;
    }
    if (t.type === 'kw' && t.value === 'TRUE') {
      next();
      return true;
    }
    if (t.type === 'kw' && t.value === 'FALSE') {
      next();
      return false;
    }
    if (isKw(t, 'JSON_OBJECT')) {
      next(); // JSON_OBJECT
      if (isParen(peek(), '(')) next();
      const obj: Record<string, unknown> = {};
      while (peek() && !isParen(peek(), ')')) {
        const k = String(parseValue());
        if (peek()?.type === 'comma') next();
        const v = parseValue();
        obj[k] = v;
        if (peek()?.type === 'comma') next();
      }
      if (isParen(peek(), ')')) next();
      return obj;
    }
    return undefined;
  }

  function parsePrimary(): boolean {
    const t = peek();
    if (!t) return true;

    if (isParen(t, '(')) {
      next();
      const val = parseOr();
      if (isParen(peek(), ')')) next();
      return val;
    }

    if (isKw(t, 'NOT')) {
      next();
      return !parsePrimary();
    }

    if (isKw(t, 'JSON_CONTAINS')) {
      next();
      if (isParen(peek(), '(')) next();
      const target = parseValue();
      if (peek()?.type === 'comma') next();
      const candidate = parseValue();
      if (isParen(peek(), ')')) next();
      if (!target || typeof target !== 'object' || !candidate || typeof candidate !== 'object') return false;
      const tObj = typeof target === 'string' ? JSON.parse(target) : (target as Record<string, unknown>);
      for (const [k, v] of Object.entries(candidate as Record<string, unknown>)) {
        if (tObj[k] !== v) return false;
      }
      return true;
    }

    const lhs = parseValue();
    const opTok = peek();

    if (isKw(opTok, 'IS')) {
      next();
      if (isKw(peek(), 'NOT')) {
        next();
        if (isKw(peek(), 'NULL')) next();
        return lhs !== null && lhs !== undefined;
      }
      if (isKw(peek(), 'NULL')) next();
      return lhs === null || lhs === undefined;
    }

    if (isKw(opTok, 'IN')) {
      next();
      if (isParen(peek(), '(')) next();
      const list: unknown[] = [];
      while (peek() && !isParen(peek(), ')')) {
        list.push(parseValue());
        if (peek()?.type === 'comma') next();
      }
      if (isParen(peek(), ')')) next();
      return list.some((item) => eqVal(lhs, item));
    }

    if (isKw(opTok, 'LIKE')) {
      next();
      const pat = parseValue();
      return likeMatch(lhs, pat);
    }

    if (opTok?.type === 'op') {
      next();
      const rhs = parseValue();
      const [cl, cr] = cmpPair(lhs, rhs);
      switch (opTok.value) {
        case '=':
          return eqVal(lhs, rhs);
        case '<>':
        case '!=':
          return !eqVal(lhs, rhs);
        case '<':
          return cl !== null && cr !== null && cl < cr;
        case '<=':
          return cl !== null && cr !== null && cl <= cr;
        case '>':
          return cl !== null && cr !== null && cl > cr;
        case '>=':
          return cl !== null && cr !== null && cl >= cr;
      }
    }

    return Boolean(lhs);
  }

  function parseAnd(): boolean {
    let left = parsePrimary();
    while (isKw(peek(), 'AND')) {
      next();
      const right = parsePrimary();
      left = left && right;
    }
    return left;
  }

  function parseOr(): boolean {
    let left = parseAnd();
    while (isKw(peek(), 'OR')) {
      next();
      const right = parseAnd();
      left = left || right;
    }
    return left;
  }

  return parseOr();
}

/* ─── Mock Store & Drizzle-compatible API ────────────────── */

export function createMockDb() {
  const store = new Map<string, Row[]>();
  for (const t of ALL_TABLES) {
    store.set(getTableName(t), []);
  }

  const getRows = (name: string): Row[] => {
    let arr = store.get(name);
    if (!arr) {
      arr = [];
      store.set(name, arr);
    }
    return arr;
  };

  function applyDefaults(meta: TableMeta, input: Row): Row {
    const out: Row = {};
    const now = new Date();
    for (const [camel, col] of Object.entries(meta.columns)) {
      if (input[camel] !== undefined) {
        out[camel] = input[camel];
      } else if (camel === 'createdAt' || camel === 'updatedAt' || camel === 'startedAt' || camel === 'lastSeenAt' || camel === 'processedAt') {
        out[camel] = col.notNull ? now : null;
      } else if (col.hasDefault && col.default !== undefined) {
        out[camel] = col.default;
      } else {
        out[camel] = null;
      }
    }
    return out;
  }

  function projectRow(projection: Record<string, unknown> | undefined, ctx: RowContext, primaryMeta: TableMeta, groupRows?: RowContext[]): Row {
    if (!projection) {
      return { ...(ctx.get(primaryMeta.name) ?? {}) };
    }
    const out: Row = {};
    for (const [key, sel] of Object.entries(projection)) {
      if (is(sel, SQL)) {
        const { sql: s } = dialect.sqlToQuery(sel);
        const upper = s.toUpperCase();
        const rowsInGroup = groupRows ?? [ctx];
        if (upper.includes('COUNT(*)')) {
          out[key] = rowsInGroup.length;
        } else if (upper.includes('SUM(')) {
          const m = s.match(/`([^`]+)`\.`([^`]+)`/);
          if (m) {
            const [, tbl, col] = m;
            let total = 0;
            for (const gCtx of rowsInGroup) {
              total += Number(resolveIdent(gCtx, tbl, col) ?? 0);
            }
            out[key] = total;
          } else {
            out[key] = 0;
          }
        } else {
          out[key] = null;
        }
      } else if (sel && typeof sel === 'object' && 'table' in sel && 'name' in sel) {
        const col = sel as Column;
        const tblName = getTableName(col.table);
        out[key] = resolveIdent(ctx, tblName, col.name) ?? null;
      } else {
        out[key] = sel;
      }
    }
    return out;
  }

  function hasAggregateProjection(projection: Record<string, unknown> | undefined): boolean {
    if (!projection) return false;
    return Object.values(projection).some((v) => {
      if (!is(v, SQL)) return false;
      const upper = dialect.sqlToQuery(v).sql.toUpperCase();
      return upper.includes('COUNT(') || upper.includes('SUM(');
    });
  }

  function makeSelectBuilder(projection?: Record<string, unknown>) {
    let mainTable: Table | null = null;
    const joins: Array<{ table: Table; on: SQL }> = [];
    let whereExpr: SQL | undefined;
    const groupCols: Column[] = [];
    const orderExprs: Array<SQL | Column> = [];
    let limitVal: number | undefined;
    let offsetVal = 0;

    const execute = async (): Promise<Row[]> => {
      if (!mainTable) return [];
      const mainMeta = getMeta(mainTable);
      let contexts: RowContext[] = getRows(mainMeta.name).map((r) => new Map([[mainMeta.name, r]]));

      for (const j of joins) {
        const jMeta = getMeta(j.table);
        const jRows = getRows(jMeta.name);
        const nextContexts: RowContext[] = [];
        for (const ctx of contexts) {
          for (const jr of jRows) {
            const combined = new Map(ctx);
            combined.set(jMeta.name, jr);
            if (evaluateWhere(j.on, combined)) {
              nextContexts.push(combined);
            }
          }
        }
        contexts = nextContexts;
      }

      if (whereExpr) {
        contexts = contexts.filter((ctx) => evaluateWhere(whereExpr, ctx));
      }

      const buildOrderSpecs = () =>
        orderExprs.map((expr) => {
          if (is(expr, SQL)) {
            const { sql: s } = dialect.sqlToQuery(expr);
            const m = s.match(/`([^`]+)`\.`([^`]+)`(?:\s+(asc|desc))?/i);
            if (m) return { table: m[1], col: m[2], desc: (m[3] || '').toLowerCase() === 'desc' };
            return { table: undefined, col: s, desc: /\bdesc\b/i.test(s) };
          }
          const col = expr as Column;
          return { table: getTableName(col.table), col: col.name, desc: false };
        });

      const resolveGroupedOrderValue = (
        row: Row,
        ctx: RowContext,
        spec: { table: string | undefined; col: string; desc: boolean },
      ): unknown => {
        if (spec.table) {
          const meta = tableMetaByName.get(spec.table);
          const camel = meta?.dbToCamel.get(spec.col) ?? spec.col;
          if (camel in row) return row[camel];
          return resolveIdent(ctx, spec.table, spec.col);
        }
        const cleaned = spec.col.replace(/\b(asc|desc)\b/gi, '').replace(/`/g, '').trim();
        if (cleaned in row) return row[cleaned];
        if (/COUNT\(\*\)/i.test(spec.col) && projection) {
          for (const [key, sel] of Object.entries(projection)) {
            if (is(sel, SQL) && /COUNT\(\*\)/i.test(dialect.sqlToQuery(sel).sql)) {
              return row[key];
            }
          }
        }
        return resolveIdent(ctx, spec.table, cleaned);
      };

      if (groupCols.length > 0) {
        const groups = new Map<string, RowContext[]>();
        for (const ctx of contexts) {
          const key = JSON.stringify(groupCols.map((c) => resolveIdent(ctx, getTableName(c.table), c.name)));
          let arr = groups.get(key);
          if (!arr) {
            arr = [];
            groups.set(key, arr);
          }
          arr.push(ctx);
        }
        let grouped = [...groups.values()].map((grp) => ({
          ctx: grp[0],
          row: projectRow(projection, grp[0], mainMeta, grp),
        }));

        if (orderExprs.length > 0) {
          const specs = buildOrderSpecs();
          grouped.sort((a, b) => {
            for (const spec of specs) {
              const va = cmpVal(resolveGroupedOrderValue(a.row, a.ctx, spec));
              const vb = cmpVal(resolveGroupedOrderValue(b.row, b.ctx, spec));
              if (va === vb) continue;
              if (va === null) return spec.desc ? 1 : -1;
              if (vb === null) return spec.desc ? -1 : 1;
              const cmp = va < vb ? -1 : 1;
              return spec.desc ? -cmp : cmp;
            }
            return 0;
          });
        }

        if (offsetVal > 0) grouped = grouped.slice(offsetVal);
        if (limitVal !== undefined) grouped = grouped.slice(0, limitVal);
        return grouped.map((entry) => entry.row);
      }

      if (hasAggregateProjection(projection)) {
        if (contexts.length === 0) {
          return [projectRow(projection, new Map([[mainMeta.name, {}]]), mainMeta, [])];
        }
        return [projectRow(projection, contexts[0], mainMeta, contexts)];
      }

      if (orderExprs.length > 0) {
        const specs = buildOrderSpecs();

        contexts.sort((a, b) => {
          for (const spec of specs) {
            const va = cmpVal(resolveIdent(a, spec.table, spec.col));
            const vb = cmpVal(resolveIdent(b, spec.table, spec.col));
            if (va === vb) continue;
            if (va === null) return spec.desc ? 1 : -1;
            if (vb === null) return spec.desc ? -1 : 1;
            const cmp = va < vb ? -1 : 1;
            return spec.desc ? -cmp : cmp;
          }
          return 0;
        });
      }

      if (offsetVal > 0) contexts = contexts.slice(offsetVal);
      if (limitVal !== undefined) contexts = contexts.slice(0, limitVal);

      return contexts.map((ctx) => projectRow(projection, ctx, mainMeta));
    };

    const builder: Record<string, unknown> = {
      from(t: Table) {
        mainTable = t;
        return builder;
      },
      innerJoin(t: Table, on: SQL) {
        joins.push({ table: t, on });
        return builder;
      },
      where(cond: SQL | undefined) {
        whereExpr = cond;
        return builder;
      },
      groupBy(...cols: Column[]) {
        groupCols.push(...cols);
        return builder;
      },
      orderBy(...exprs: Array<SQL | Column>) {
        orderExprs.push(...exprs);
        return builder;
      },
      limit(n: number) {
        limitVal = n;
        return builder;
      },
      offset(n: number) {
        offsetVal = n;
        return builder;
      },
      then(onFulfilled?: (v: Row[]) => unknown, onRejected?: (e: unknown) => unknown) {
        return execute().then(onFulfilled, onRejected);
      },
    };
    return builder;
  }

  function cascadeDelete(tableName: string, deletedRows: Row[]) {
    if (deletedRows.length === 0) return;
    const ids = new Set(deletedRows.map((r) => String(r.id)));
    if (tableName === 'assets') {
      for (const child of ['renditions', 'jobs', 'ai_jobs', 'playback_sessions', 'comments', 'reactions', 'video_votes', 'viewer_library_items', 'video_purchases']) {
        store.set(child, getRows(child).filter((r) => !ids.has(String(r.assetId))));
      }
    } else if (tableName === 'organizations') {
      for (const child of ['org_members', 'api_keys', 'settings', 'org_invitations', 'usage_monthly']) {
        store.set(child, getRows(child).filter((r) => !ids.has(String(r.orgId))));
      }
    } else if (tableName === 'users') {
      for (const child of ['org_members', 'password_resets', 'viewer_library_items', 'video_purchases']) {
        store.set(child, getRows(child).filter((r) => !ids.has(String(r.userId))));
      }
    }
  }

  const mockDb = {
    select(projection?: Record<string, unknown>) {
      return makeSelectBuilder(projection);
    },
    insert(table: Table) {
      let ignoreDuplicates = false;
      const meta = getMeta(table);
      const insertBuilder = {
        ignore() {
          ignoreDuplicates = true;
          return insertBuilder;
        },
        async values(input: Row | Row[]) {
          const list = Array.isArray(input) ? input : [input];
          const rows = getRows(meta.name);
          let affected = 0;
          for (const item of list) {
            const row = applyDefaults(meta, item);
            if (meta.primaryKeys.length > 0) {
              const dup = rows.some((existing) =>
                meta.primaryKeys.every((pk) => existing[pk] === row[pk]),
              );
              if (dup) {
                if (ignoreDuplicates) continue;
                throw new Error(`Duplicate primary key in ${meta.name}`);
              }
            }
            rows.push(row);
            affected++;
          }
          return [{ affectedRows: affected }];
        },
      };
      return insertBuilder;
    },
    update(table: Table) {
      const meta = getMeta(table);
      let patch: Row = {};
      let whereExpr: SQL | undefined;
      const execute = async () => {
        const rows = getRows(meta.name);
        let affected = 0;
        const now = new Date();
        for (const row of rows) {
          const ctx = new Map([[meta.name, row]]);
          if (!evaluateWhere(whereExpr, ctx)) continue;
          for (const [k, v] of Object.entries(patch)) {
            if (is(v, SQL)) {
              const { sql: s } = dialect.sqlToQuery(v);
              const plusMatch = s.match(/`([^`]+)`\s*\+\s*(\d+)/);
              if (plusMatch) {
                const camel = meta.dbToCamel.get(plusMatch[1]) ?? k;
                row[camel] = Number(row[camel] ?? 0) + Number(plusMatch[2]);
              }
            } else {
              row[k] = v;
            }
          }
          if ('updatedAt' in meta.columns && patch.updatedAt === undefined) {
            row.updatedAt = now;
          }
          affected++;
        }
        return [{ affectedRows: affected }];
      };
      const builder: Record<string, unknown> = {
        set(p: Row) {
          patch = p;
          return builder;
        },
        where(cond: SQL | undefined) {
          whereExpr = cond;
          return builder;
        },
        then(onFulfilled?: (v: unknown) => unknown, onRejected?: (e: unknown) => unknown) {
          return execute().then(onFulfilled, onRejected);
        },
      };
      return builder;
    },
    delete(table: Table) {
      const meta = getMeta(table);
      let whereExpr: SQL | undefined;
      const execute = async () => {
        const rows = getRows(meta.name);
        const kept: Row[] = [];
        const deleted: Row[] = [];
        for (const row of rows) {
          const ctx = new Map([[meta.name, row]]);
          if (evaluateWhere(whereExpr, ctx)) deleted.push(row);
          else kept.push(row);
        }
        store.set(meta.name, kept);
        cascadeDelete(meta.name, deleted);
        return [{ affectedRows: deleted.length }];
      };
      const builder: Record<string, unknown> = {
        where(cond: SQL | undefined) {
          whereExpr = cond;
          return builder;
        },
        then(onFulfilled?: (v: unknown) => unknown, onRejected?: (e: unknown) => unknown) {
          return execute().then(onFulfilled, onRejected);
        },
      };
      return builder;
    },
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    transaction<T>(fn: (tx: any) => Promise<T>): Promise<T> {
      return fn(mockDb);
    },
  };

  /* ─── Mock mysql2 Pool (health, bootstrap, analytics) ─────── */

  function filterSessions(sqlStr: string, params: unknown[]): Row[] {
    const all = getRows('playback_sessions');
    const isAsset = /s\.asset_id\s*=\s*\?/i.test(sqlStr);
    const id = String(params[0] ?? '');
    const hasStart = /s\.started_at\s*>=\s*\?/i.test(sqlStr);
    const start = hasStart && params[1] instanceof Date ? params[1] : hasStart && params[1] ? new Date(String(params[1])) : null;
    const requireView = /watched_sec\s*>=\s*1/i.test(sqlStr);
    const requireDur = /duration_sec\s*>\s*0/i.test(sqlStr);
    const requireQuality = /quality_height\s+is\s+not\s+null/i.test(sqlStr);

    return all.filter((s) => {
      if (isAsset ? s.assetId !== id : s.orgId !== id) return false;
      if (start && (!(s.startedAt instanceof Date) || s.startedAt < start)) return false;
      if (requireView && !(Number(s.watchedSec ?? 0) >= 1 || Number(s.maxPositionSec ?? 0) >= 1)) return false;
      if (requireDur && !(Number(s.durationSec ?? 0) > 0)) return false;
      if (requireQuality && (s.qualityHeight === null || s.qualityHeight === undefined)) return false;
      return true;
    });
  }

  const mockPool = {
    async query(sqlStr: string, params: unknown[] = []): Promise<[unknown, unknown]> {
      const normalized = sqlStr.trim();

      if (/^SELECT\s+1$/i.test(normalized)) {
        return [[{ 1: 1 }], []];
      }

      if (/SELECT\s+COUNT\(\*\)\s+as\s+cnt\s+FROM\s+assets\s+WHERE\s+org_id\s+IS\s+NULL/i.test(normalized)) {
        const cnt = getRows('assets').filter((a) => a.orgId === null || a.orgId === undefined).length;
        return [[{ cnt }], []];
      }

      if (/^ALTER\s+TABLE/i.test(normalized)) {
        return [[], []];
      }

      if (/SELECT\s+id,\s*org_id\s+FROM\s+assets\s+WHERE\s+playback_id\s*=\s*\?\s+AND\s+status\s*=\s*\?/i.test(normalized)) {
        const [playbackId, status] = params;
        const hit = getRows('assets').find((a) => a.playbackId === playbackId && a.status === status);
        return [hit ? [{ id: hit.id, org_id: hit.orgId }] : [], []];
      }

      if (/^INSERT\s+INTO\s+playback_sessions/i.test(normalized)) {
        const [
          sessionId, assetId, orgId, playbackId, viewerId, playerType, deviceType, country,
          referrer, userAgent, startedAt, lastSeenAt, watchedSec, maxPosition, durationSec, qualityHeight,
          qualityChanges, bufferCount, bufferMs, errorCount, seekCount, pauseCount, completed, lastError,
        ] = params;

        const sessions = getRows('playback_sessions');
        const existing = sessions.find((s) => s.id === sessionId);
        const tsNow = startedAt instanceof Date ? startedAt : new Date();
        const tsSeen = lastSeenAt instanceof Date ? lastSeenAt : new Date();

        if (!existing) {
          sessions.push({
            id: sessionId,
            assetId,
            orgId,
            playbackId,
            viewerId: viewerId ?? null,
            playerType: playerType ?? null,
            deviceType: deviceType ?? null,
            country: country ?? null,
            referrer: referrer ?? null,
            userAgent: userAgent ?? null,
            startedAt: tsNow,
            lastSeenAt: tsSeen,
            watchedSec: Number(watchedSec ?? 0),
            maxPositionSec: Number(maxPosition ?? 0),
            durationSec: durationSec !== null && durationSec !== undefined ? Number(durationSec) : null,
            qualityHeight: qualityHeight !== null && qualityHeight !== undefined ? Number(qualityHeight) : null,
            qualityChanges: Number(qualityChanges ?? 0),
            bufferCount: Number(bufferCount ?? 0),
            bufferMs: Number(bufferMs ?? 0),
            errorCount: Number(errorCount ?? 0),
            seekCount: Number(seekCount ?? 0),
            pauseCount: Number(pauseCount ?? 0),
            completed: Number(completed ?? 0),
            lastError: lastError ?? null,
          });
        } else {
          if (tsSeen > (existing.lastSeenAt as Date)) existing.lastSeenAt = tsSeen;
          if (!existing.viewerId && viewerId) existing.viewerId = viewerId;
          if (!existing.playerType && playerType) existing.playerType = playerType;
          if (!existing.referrer && referrer) existing.referrer = referrer;
          existing.watchedSec = Number(existing.watchedSec ?? 0) + Number(watchedSec ?? 0);
          existing.maxPositionSec = Math.max(Number(existing.maxPositionSec ?? 0), Number(maxPosition ?? 0));
          if (durationSec !== null && durationSec !== undefined) existing.durationSec = Number(durationSec);
          if (qualityHeight !== null && qualityHeight !== undefined) existing.qualityHeight = Number(qualityHeight);
          existing.qualityChanges = Number(existing.qualityChanges ?? 0) + Number(qualityChanges ?? 0);
          existing.bufferCount = Number(existing.bufferCount ?? 0) + Number(bufferCount ?? 0);
          existing.bufferMs = Number(existing.bufferMs ?? 0) + Number(bufferMs ?? 0);
          existing.errorCount = Number(existing.errorCount ?? 0) + Number(errorCount ?? 0);
          existing.seekCount = Number(existing.seekCount ?? 0) + Number(seekCount ?? 0);
          existing.pauseCount = Number(existing.pauseCount ?? 0) + Number(pauseCount ?? 0);
          if (lastError) existing.lastError = lastError;
          const dur = Number(existing.durationSec ?? 0);
          const threshold = Number(params[params.length - 1] ?? 0.9);
          if (dur > 0 && Number(existing.maxPositionSec) >= threshold * dur) {
            existing.completed = 1;
          }
        }
        return [{ affectedRows: 1 }, []];
      }

      if (/FROM\s+playback_sessions\s+s/i.test(normalized)) {
        const list = filterSessions(normalized, params);

        // loadSummary
        if (/AS\s+views/i.test(normalized) && /AS\s+watch_time_sec/i.test(normalized) && !/GROUP\s+BY/i.test(normalized)) {
          const viewers = new Set(list.map((s) => String(s.viewerId ?? s.id)));
          const withDur = list.filter((s) => Number(s.durationSec ?? 0) > 0);
          const avgWatch = withDur.length
            ? withDur.reduce((acc, s) => acc + Math.min(1, Number(s.maxPositionSec) / Number(s.durationSec)), 0) / withDur.length
            : null;
          const completion = list.length
            ? list.reduce((acc, s) => acc + Number(s.completed ?? 0), 0) / list.length
            : null;
          return [[{
            views: list.length,
            unique_viewers: viewers.size,
            watch_time_sec: list.reduce((a, s) => a + Number(s.watchedSec ?? 0), 0),
            avg_watch: avgWatch,
            completion,
            error_sessions: list.filter((s) => Number(s.errorCount ?? 0) > 0).length,
            error_count: list.reduce((a, s) => a + Number(s.errorCount ?? 0), 0),
            buffer_count: list.reduce((a, s) => a + Number(s.bufferCount ?? 0), 0),
            buffer_ms: list.reduce((a, s) => a + Number(s.bufferMs ?? 0), 0),
          }], []];
        }

        // loadPeakHours
        if (/HOUR\(s\.started_at\)\s+AS\s+hour/i.test(normalized)) {
          const map = new Map<number, number>();
          for (const s of list) {
            const h = (s.startedAt as Date).getUTCHours();
            map.set(h, (map.get(h) ?? 0) + 1);
          }
          return [[...map.entries()].map(([hour, views]) => ({ hour, views })), []];
        }

        // loadDevices
        if (/AS\s+device/i.test(normalized)) {
          const map = new Map<string, number>();
          for (const s of list) {
            const d = String(s.deviceType || 'unknown');
            map.set(d, (map.get(d) ?? 0) + 1);
          }
          return [[...map.entries()].map(([device, views]) => ({ device, views })), []];
        }

        // loadQualityDistribution
        if (/s\.quality_height\s+AS\s+height/i.test(normalized)) {
          const map = new Map<number, number>();
          for (const s of list) {
            const h = Number(s.qualityHeight);
            map.set(h, (map.get(h) ?? 0) + 1);
          }
          return [[...map.entries()].map(([height, views]) => ({ height, views })), []];
        }

        // loadRetention
        if (/AS\s+total/i.test(normalized) && /AS\s+d0/i.test(normalized)) {
          const row: Record<string, number> = { total: list.length };
          for (let i = 0; i < 10; i++) {
            const threshold = (i + 1) / 10;
            row[`d${i}`] = list.filter((s) => Math.min(1, Number(s.maxPositionSec) / Number(s.durationSec)) >= threshold).length;
          }
          return [[row], []];
        }

        // loadTopReferrers
        if (/AS\s+ref/i.test(normalized)) {
          const map = new Map<string, number>();
          for (const s of list) {
            let ref = '(direct)';
            if (typeof s.referrer === 'string' && s.referrer) {
              try {
                ref = s.referrer.startsWith('http') ? new URL(s.referrer).host : s.referrer;
              } catch {
                ref = s.referrer;
              }
            }
            map.set(ref, (map.get(ref) ?? 0) + 1);
          }
          return [[...map.entries()]
            .map(([ref, views]) => ({ ref, views }))
            .sort((a, b) => b.views - a.views || a.ref.localeCompare(b.ref))
            .slice(0, 5), []];
        }

        // loadTimeSeries
        if (/DATE_FORMAT\(s\.started_at/i.test(normalized)) {
          const hourly = normalized.includes('%H:00:00Z');
          const buckets = new Map<string, { views: number; viewers: Set<string>; watchTime: number; firstSeen: Date }>();
          for (const s of list) {
            const dt = s.startedAt as Date;
            const iso = dt.toISOString();
            const key = hourly ? `${iso.slice(0, 13)}:00:00Z` : iso.slice(0, 10);
            let b = buckets.get(key);
            if (!b) {
              b = { views: 0, viewers: new Set(), watchTime: 0, firstSeen: dt };
              buckets.set(key, b);
            }
            b.views++;
            b.viewers.add(String(s.viewerId ?? s.id));
            b.watchTime += Number(s.watchedSec ?? 0);
            if (dt < b.firstSeen) b.firstSeen = dt;
          }
          return [[...buckets.entries()]
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([bucket, b]) => ({
              bucket,
              views: b.views,
              unique_viewers: b.viewers.size,
              watch_time_sec: b.watchTime,
              first_seen: b.firstSeen,
            })), []];
        }

        // topAssetsQuery
        if (/INNER\s+JOIN\s+assets\s+a/i.test(normalized)) {
          const byAsset = new Map<string, { title: string; rows: Row[] }>();
          const assetMap = new Map(getRows('assets').map((a) => [String(a.id), a]));
          for (const s of list) {
            const asset = assetMap.get(String(s.assetId));
            if (!asset || asset.status === 'deleted') continue;
            let entry = byAsset.get(String(s.assetId));
            if (!entry) {
              entry = { title: String(asset.title ?? 'Unknown'), rows: [] };
              byAsset.set(String(s.assetId), entry);
            }
            entry.rows.push(s);
          }
          return [[...byAsset.entries()].map(([assetId, { title, rows }]) => {
            const viewers = new Set(rows.map((r) => String(r.viewerId ?? r.id)));
            const withDur = rows.filter((r) => Number(r.durationSec ?? 0) > 0);
            const avgWatch = withDur.length
              ? withDur.reduce((acc, r) => acc + Math.min(1, Number(r.maxPositionSec) / Number(r.durationSec)), 0) / withDur.length
              : null;
            const completion = rows.length
              ? rows.reduce((acc, r) => acc + Number(r.completed ?? 0), 0) / rows.length
              : null;
            return {
              asset_id: assetId,
              title,
              views: rows.length,
              unique_viewers: viewers.size,
              watch_time_sec: rows.reduce((a, r) => a + Number(r.watchedSec ?? 0), 0),
              avg_watch: avgWatch,
              completion,
              error_sessions: rows.filter((r) => Number(r.errorCount ?? 0) > 0).length,
            };
          }).sort((a, b) => b.views - a.views || b.watch_time_sec - a.watch_time_sec).slice(0, 10), []];
        }
      }

      if (/SELECT\s+COUNT\(\*\)\s+AS\s+cnt\s+FROM\s+assets\s+WHERE\s+org_id\s*=\s*\?/i.test(normalized)) {
        const [orgId, excludedStatus] = params;
        const cnt = getRows('assets').filter((a) => a.orgId === orgId && a.status !== excludedStatus).length;
        return [[{ cnt }], []];
      }

      console.warn(`[mock-db] Unhandled mockPool.query SQL statement: ${normalized.slice(0, 160)}`);
      return [[], []];
    },
  };

  return { db: mockDb, pool: mockPool };
}

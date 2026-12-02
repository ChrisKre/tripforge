// Tiny database wrapper: Postgres (Supabase) when DATABASE_URL is set, otherwise an embedded
// PGlite database in app/.pglite for local development and tests. Both speak the same SQL.
import { SCHEMA } from './schema';

export interface Db {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  exec(sql: string): Promise<void>;
  close(): Promise<void>;
}

async function connect(): Promise<Db> {
  const url = process.env.DATABASE_URL;
  if (url) {
    const { default: postgres } = await import('postgres');
    // prepare: false is required for Supabase's transaction pooler (port 6543).
    const sql = postgres(url, { prepare: false, max: 3, idle_timeout: 20, onnotice: () => {} });
    return {
      async query<T>(text: string, params: unknown[] = []) {
        return (await sql.unsafe(text, params as never[])) as unknown as T[];
      },
      async exec(text: string) { await sql.unsafe(text); },
      async close() { await sql.end({ timeout: 5 }); },
    };
  }
  const { PGlite } = await import('@electric-sql/pglite');
  const dir = process.env.PGLITE_DIR || `${process.cwd()}/.pglite`;
  const pg = dir === 'memory://' ? new PGlite() : new PGlite(dir);
  await pg.waitReady;
  return {
    async query<T>(text: string, params: unknown[] = []) {
      return (await pg.query<T>(text, params)).rows;
    },
    async exec(text: string) { await pg.exec(text); },
    async close() { await pg.close(); },
  };
}

const g = globalThis as unknown as { __tripDb?: Promise<Db> };

export function getDb(): Promise<Db> {
  if (!g.__tripDb) {
    g.__tripDb = connect().then(async (db) => {
      await db.exec(SCHEMA);
      return db;
    });
    g.__tripDb.catch(() => { g.__tripDb = undefined; });
  }
  return g.__tripDb;
}

export function newId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

export const nowIso = () => new Date().toISOString();

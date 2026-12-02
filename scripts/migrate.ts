// Applies the schema (idempotent). `npm run db:migrate`
import { getDb } from '../src/server/db';

const db = await getDb();
const tables = await db.query<{ table_name: string }>("select table_name from information_schema.tables where table_schema = 'public' order by 1");
console.log(`schema OK (${process.env.DATABASE_URL ? 'Postgres' : 'local PGlite'}): ${tables.map((t) => t.table_name).join(', ')}`);
await db.close();

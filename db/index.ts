// db/index.ts — the one database connection pool for the app.
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

// Reuse the pool across hot reloads in development.
const globalForDb = globalThis as unknown as { mediaLibraryPool?: Pool };

const pool =
    globalForDb.mediaLibraryPool ??
    new Pool({ connectionString: process.env.DATABASE_URL, max: 10 });

if (process.env.NODE_ENV !== "production") globalForDb.mediaLibraryPool = pool;

export const db = drizzle(pool, { schema });
export { schema };

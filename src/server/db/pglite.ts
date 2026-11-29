import { mkdirSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import type { DB } from "./client";
import { MIGRATIONS } from "./migrations-dir";
import * as schema from "./schema";

/**
 * PGlite (embedded Postgres in WASM) for dev and tests. Never imported by the Cloudflare
 * Worker build: next.config.ts aliases this module to `pglite.stub.ts` there.
 */

/** Fresh in-memory database with migrations applied. For tests. */
export async function createMemoryDb(): Promise<DB> {
  const db = drizzle(new PGlite(), { schema });
  await migrate(db, { migrationsFolder: MIGRATIONS });
  return db;
}

/** File-backed PGlite in `PGLITE_DIR` (default `./.data/pglite`), migrated. */
export async function createPgliteDb(): Promise<DB> {
  const dir = process.env.PGLITE_DIR ?? path.join(process.cwd(), ".data/pglite");
  mkdirSync(dir, { recursive: true });
  const db = drizzle(new PGlite(dir), { schema });
  await migrate(db, { migrationsFolder: MIGRATIONS });
  return db;
}

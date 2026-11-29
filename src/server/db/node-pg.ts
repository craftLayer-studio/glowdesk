import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import type { DB } from "./client";
import { MIGRATIONS } from "./migrations-dir";
import * as schema from "./schema";

/** node-postgres on plain Node (`DATABASE_URL`). One pool per process. */
export function createNodePgDb(url: string): DB {
  return drizzle(new Pool({ connectionString: url }), { schema }) as unknown as DB;
}

/** Apply the committed SQL migrations. */
export async function migrateNodePg(db: DB): Promise<void> {
  await migrate(db as unknown as Parameters<typeof migrate>[0], { migrationsFolder: MIGRATIONS });
}

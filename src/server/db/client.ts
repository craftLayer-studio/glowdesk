import type { PgliteDatabase } from "drizzle-orm/pglite";
import type * as schema from "./schema";

/** Drizzle database. node-postgres is used through the same query-builder surface. */
export type DB = PgliteDatabase<typeof schema>;
export type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];
export type Conn = DB | Tx;

interface HyperdriveEnv {
  HYPERDRIVE?: { connectionString: string };
}

/** Cloudflare request context when running on Workers (OpenNext), else undefined. */
async function workerContext(): Promise<{ env: HyperdriveEnv; ctx: object } | undefined> {
  if (process.env.GLOWDESK_TARGET !== "cloudflare") return undefined;
  const { getCloudflareContext } = await import("@opennextjs/cloudflare");
  const { env, ctx } = await getCloudflareContext({ async: true });
  return { env: env as HyperdriveEnv, ctx };
}

/**
 * One pool per request on Workers: Hyperdrive does the real pooling, and a socket opened in one
 * request must never be used by another. Keyed by the request's ExecutionContext.
 */
const perRequest = new WeakMap<object, Promise<DB>>();

async function workerDb(env: HyperdriveEnv): Promise<DB> {
  const connectionString = env.HYPERDRIVE?.connectionString;
  if (!connectionString) throw new Error("HYPERDRIVE binding is missing");
  const { Pool } = await import("pg");
  const { drizzle } = await import("drizzle-orm/node-postgres");
  const sch = await import("./schema");
  return drizzle(new Pool({ connectionString, max: 5 }), { schema: sch }) as unknown as DB;
}

async function createAppDb(): Promise<DB> {
  const url = process.env.DATABASE_URL;
  if (url) {
    const { createNodePgDb, migrateNodePg } = await import("./node-pg");
    const db = createNodePgDb(url);
    await migrateNodePg(db);
    return db;
  }
  const { createPgliteDb } = await import("./pglite");
  return createPgliteDb();
}

const g = globalThis as unknown as { __glowdeskDb?: Promise<DB> };

/**
 * App database. On Workers: a per-request node-postgres pool over Hyperdrive (migrations and seed
 * are run ahead of time with `pnpm db:migrate` and `pnpm db:seed`). On Node: one shared database,
 * Postgres via `DATABASE_URL` or PGlite, migrated and auto-seeded with the demo salon when empty.
 */
export async function getDb(): Promise<DB> {
  const cf = await workerContext();
  if (cf) {
    let db = perRequest.get(cf.ctx);
    if (!db) {
      db = workerDb(cf.env);
      perRequest.set(cf.ctx, db);
    }
    return db;
  }
  if (!g.__glowdeskDb) {
    g.__glowdeskDb = (async () => {
      const db = await createAppDb();
      const { seedIfEmpty } = await import("./seed");
      await seedIfEmpty(db);
      return db;
    })();
    g.__glowdeskDb.catch(() => {
      g.__glowdeskDb = undefined;
    });
  }
  return g.__glowdeskDb;
}

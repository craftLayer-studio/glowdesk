import path from "node:path";

/** Committed Drizzle SQL migrations. Read from disk, so only usable on Node (not on Workers). */
export const MIGRATIONS = path.join(process.cwd(), "src/server/db/migrations");

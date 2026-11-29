import { createNodePgDb, migrateNodePg } from "./node-pg";

/** `pnpm db:migrate`: apply the committed SQL migrations to `DATABASE_URL`. */
async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is required");
  await migrateNodePg(createNodePgDb(url));
  console.log("Migrations applied.");
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

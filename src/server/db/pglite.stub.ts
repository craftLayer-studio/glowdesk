import type { DB } from "./client";

/** Stand-in for `pglite.ts` in the Cloudflare Worker build, so PGlite and its WASM stay out of the bundle. */
function unavailable(): never {
  throw new Error("PGlite is not available on Cloudflare Workers; the HYPERDRIVE binding is used instead");
}

export async function createMemoryDb(): Promise<DB> {
  return unavailable();
}

export async function createPgliteDb(): Promise<DB> {
  return unavailable();
}

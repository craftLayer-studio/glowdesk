import { and, eq } from "drizzle-orm";
import type { Tx } from "../db/client";
import { orgs, savedActions } from "../db/schema";
import { notFound, StoreError } from "./errors";

/** Who is doing this. Comes from the signed session, never from the request body. */
export interface Actor {
  userId: string | null;
  role: "owner" | "staff";
}

/** The fewest rights: used when a caller does not say who it is. */
export const DESK: Actor = { userId: null, role: "staff" };

export function requireOwner(actor: Actor): void {
  if (actor.role !== "owner") throw new StoreError("Only the owner can do this", 403);
}

/** Every correction says why, so the owner can read it later. */
export function cleanReason(input: string): string {
  const reason = input.trim().replace(/\s+/g, " ");
  if (reason.length < 3 || reason.length > 200) throw new StoreError("Write a short reason (3 to 200 characters)");
  return reason;
}

/** One money action at a time per salon. A second tap waits here, and then sees what the first one saved. */
export async function lockOrg(tx: Tx, orgId: string) {
  const [org] = await tx.select().from(orgs).where(eq(orgs.id, orgId)).for("no key update");
  if (!org) throw notFound("Salon");
  return org;
}

/**
 * When a money action counts. A payment that waited behind "Close day" was asked for before the close and saved after it:
 * it must fall in the next close, not in the closed one.
 */
export function bookingTime(org: { booksClosedAt: Date | null }, clock: Date): Date {
  return org.booksClosedAt && org.booksClosedAt >= clock ? new Date(org.booksClosedAt.getTime() + 1) : clock;
}

/**
 * Run a money action once per `key`. The screen makes one key per open form, so a double tap or a retry
 * after a lost connection gets the first answer back. Call it after lockOrg().
 */
export async function once<T extends object>(tx: Tx, orgId: string, key: string | undefined, run: () => Promise<T>): Promise<T> {
  if (!key) return run();
  const [done] = await tx.select().from(savedActions).where(and(eq(savedActions.orgId, orgId), eq(savedActions.key, key)));
  if (done) return done.result as T;
  const result = await run();
  await tx.insert(savedActions).values({ orgId, key, result });
  return result;
}

import { DAY_MS, guessColumns, istDate, MINUTE_MS } from "@/domain";
import type { DB } from "./client";
import type { Actor } from "../store/guard";
import { importClients } from "../store/import";

/**
 * A page of the owner's old register, brought in an hour ago. Made-up people from the demo number range.
 * Nobody on it has answered the notice, so the owner sees whom to ask.
 */
export async function seedOldList(db: DB, orgId: string, nowMs: number, owner: Actor) {
  const daysAgo = (days: number) => istDate(nowMs - days * DAY_MS);
  const grid = [
    ["Name", "Phone", "Last visit", "Service", "Birthday", "Notes"],
    ["Usha Trivedi", "98260 00021", daysAgo(65), "Facial", "14/2", ""],
    ["Farhan Sheikh", "+91 98260 00022", daysAgo(48), "Men's haircut", "", "Short on the sides"],
    ["Lata Bhargava", "098260 00023", daysAgo(110), "Root touch-up", "3/11", ""],
    ["Omkar Pawar", "9826000024", "", "", "", ""],
    ["Sharma uncle", "", daysAgo(30), "Beard trim", "", "Comes on Sunday morning"],
  ];
  await importClients(db, orgId, { grid, ...guessColumns(grid), skip: [], source: "csv", fileName: "old-register.csv" }, new Date(nowMs - 60 * MINUTE_MS), owner);
}

import { getDb } from "@/server/db/client";
import { handleCsv } from "@/server/http";
import { requireRole } from "@/server/session";
import { closesCsv } from "@/server/store";

/** All day closes as a CSV file. */
export async function GET() {
  return handleCsv("day-closes.csv", async () => {
    const s = await requireRole("owner");
    return closesCsv(await getDb(), s.orgId);
  });
}

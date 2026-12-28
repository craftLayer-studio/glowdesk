import { getDb } from "@/server/db/client";
import { handle } from "@/server/http";
import { requireRole } from "@/server/session";
import { awaitingBills, floor } from "@/server/store";

export async function GET() {
  return handle(async () => {
    const s = await requireRole("staff");
    const db = await getDb();
    const [desk, awaiting] = await Promise.all([floor(db, s.orgId), awaitingBills(db, s.orgId)]);
    return { ...desk, awaiting, role: s.role };
  });
}

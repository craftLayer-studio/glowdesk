import { getDb } from "@/server/db/client";
import { handle, int, oneOf, readBody, str, text } from "@/server/http";
import { actorOf, requireRole } from "@/server/session";
import { giveBackCredit, writeOffDues } from "@/server/store";

/** The owner writes off a due, or hands back money the shop owes the client. */
export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const s = await requireRole("owner");
    const b = await readBody(request);
    const db = await getDb();
    const id = (await ctx.params).id;
    const requestKey = str(b, "requestKey", 64);
    if (oneOf(b, "action", ["write_off", "give_back"] as const) === "write_off") {
      return writeOffDues(db, s.orgId, id, { amountPaise: int(b, "amountPaise", 1), reason: text(b, "reason", 200), requestKey }, new Date(), actorOf(s));
    }
    return giveBackCredit(db, s.orgId, id, { method: oneOf(b, "method", ["cash", "upi", "card"] as const), requestKey }, new Date(), actorOf(s));
  });
}

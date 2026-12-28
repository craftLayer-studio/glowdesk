import { getDb } from "@/server/db/client";
import { handle, readBody, text } from "@/server/http";
import { actorOf, requireRole } from "@/server/session";
import { cancelMoneyOut } from "@/server/store";

/** Correct an entry typed by mistake. Staff can do this for their own entries of the open day only. */
export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const s = await requireRole("staff");
    const reason = text(await readBody(request), "reason", 200);
    return cancelMoneyOut(await getDb(), s.orgId, (await ctx.params).id, reason, new Date(), actorOf(s));
  });
}

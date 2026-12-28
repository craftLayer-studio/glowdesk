import { getDb } from "@/server/db/client";
import { handle, readBody, text } from "@/server/http";
import { actorOf, requireRole } from "@/server/session";
import { cancelDuePayment } from "@/server/store";

/** A due payment that was typed by mistake. */
export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const s = await requireRole("owner");
    const b = await readBody(request);
    return cancelDuePayment(await getDb(), s.orgId, (await ctx.params).id, text(b, "reason", 200), new Date(), actorOf(s));
  });
}

import { getDb } from "@/server/db/client";
import { handle, readBody, text } from "@/server/http";
import { actorOf, requireRole } from "@/server/session";
import { reopenDay } from "@/server/store";

/** Open the latest day close again. */
export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const s = await requireRole("owner");
    const reason = text(await readBody(request), "reason", 200);
    return reopenDay(await getDb(), s.orgId, (await ctx.params).id, reason, new Date(), actorOf(s));
  });
}

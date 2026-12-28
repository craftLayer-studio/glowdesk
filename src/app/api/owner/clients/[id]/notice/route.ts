import { getDb } from "@/server/db/client";
import { handle } from "@/server/http";
import { actorOf, requireRole } from "@/server/session";
import { markNoticeOpened } from "@/server/store";

/** The owner opened the notice for this client in WhatsApp. */
export async function POST(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const s = await requireRole("owner");
    return markNoticeOpened(await getDb(), s.orgId, (await ctx.params).id, new Date(), actorOf(s));
  });
}

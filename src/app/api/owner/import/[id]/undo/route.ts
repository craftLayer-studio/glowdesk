import { getDb } from "@/server/db/client";
import { handle } from "@/server/http";
import { actorOf, requireRole } from "@/server/session";
import { undoImport } from "@/server/store";

export async function POST(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const s = await requireRole("owner");
    return undoImport(await getDb(), s.orgId, (await ctx.params).id, new Date(), actorOf(s));
  });
}

import { getDb } from "@/server/db/client";
import { handle, readBody, text } from "@/server/http";
import { actorOf, requireRole } from "@/server/session";
import { voidBill } from "@/server/store";

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const s = await requireRole("owner");
    const b = await readBody(request);
    return voidBill(await getDb(), s.orgId, (await ctx.params).id, text(b, "reason", 200), new Date(), actorOf(s));
  });
}

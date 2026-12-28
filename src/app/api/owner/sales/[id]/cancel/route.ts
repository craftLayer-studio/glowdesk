import { getDb } from "@/server/db/client";
import { handle, oneOf, readBody, text } from "@/server/http";
import { actorOf, requireRole } from "@/server/session";
import { cancelSale } from "@/server/store";

/** A package or membership that was sold by mistake and is not used yet. */
export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const s = await requireRole("owner");
    const b = await readBody(request);
    return cancelSale(await getDb(), s.orgId, oneOf(b, "kind", ["package", "membership"] as const), (await ctx.params).id, text(b, "reason", 200), new Date(), actorOf(s));
  });
}

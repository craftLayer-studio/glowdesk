import { getDb } from "@/server/db/client";
import { handle, int, oneOf, optInt, optStr, readBody, str } from "@/server/http";
import { actorOf, requireRole } from "@/server/session";
import { payDues } from "@/server/store";

/** The client pays old dues. */
export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const s = await requireRole("staff");
    const b = await readBody(request);
    const input = {
      amountPaise: int(b, "amountPaise", 1),
      method: oneOf(b, "method", ["cash", "upi", "card"] as const),
      upiRefLast4: optStr(b, "upiRefLast4", 4),
      receivedPaise: optInt(b, "receivedPaise") ?? undefined,
      requestKey: str(b, "requestKey", 64),
    };
    return payDues(await getDb(), s.orgId, (await ctx.params).id, input, new Date(), actorOf(s));
  });
}

import { getDb } from "@/server/db/client";
import { bool, handle, oneOf, optInt, optStr, readBody, str } from "@/server/http";
import { actorOf, requireRole } from "@/server/session";
import { settleAwaiting } from "@/server/store";

/** Close a bill that is waiting for UPI: the money arrived, or the client paid another way. */
export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const s = await requireRole("staff");
    const b = await readBody(request);
    return settleAwaiting(
      await getDb(),
      s.orgId,
      (await ctx.params).id,
      {
        how: oneOf(b, "how", ["upi", "cash", "card", "due"] as const),
        receivedPaise: optInt(b, "receivedPaise") ?? undefined,
        upiRefLast4: optStr(b, "upiRefLast4", 4),
        allowOverLimit: bool(b, "allowOverLimit"),
        requestKey: str(b, "requestKey", 64),
      },
      new Date(),
      actorOf(s),
    );
  });
}

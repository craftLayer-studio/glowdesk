import { EXPENSE_TYPES, MONEY_OUT_KINDS } from "@/domain";
import { getDb } from "@/server/db/client";
import { handle, int, oneOf, optStr, readBody, str, text } from "@/server/http";
import { actorOf, requireRole } from "@/server/session";
import { addMoneyOut } from "@/server/store";

/** Money that left the shop: an expense, or an advance, pay or a tip for one barber. */
export async function POST(request: Request) {
  return handle(async () => {
    const s = await requireRole("staff");
    const b = await readBody(request);
    const kind = oneOf(b, "kind", MONEY_OUT_KINDS);
    const input = {
      kind,
      type: kind === "expense" ? oneOf(b, "type", EXPENSE_TYPES) : undefined,
      amountPaise: int(b, "amountPaise", 1),
      method: oneOf(b, "method", ["cash", "upi", "card"] as const),
      note: text(b, "note", 200),
      stylistId: optStr(b, "stylistId", 64),
      requestKey: str(b, "requestKey", 64),
    };
    return addMoneyOut(await getDb(), s.orgId, input, new Date(), actorOf(s));
  });
}

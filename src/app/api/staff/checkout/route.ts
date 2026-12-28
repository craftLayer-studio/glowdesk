import { getDb } from "@/server/db/client";
import { bool, handle, int, readBody, str } from "@/server/http";
import { upiQr } from "@/server/qr";
import { actorOf, requireRole } from "@/server/session";
import { checkout, previewCheckout } from "@/server/store";
import { parseCheckout } from "./parse";

/**
 * Bill a visit. Prices and totals are always computed on the server. `preview: true` prices without saving
 * and, for UPI, returns the QR to show the client. Saving needs the total the screen showed and a key per form,
 * so a price that changed or a second tap never makes a wrong or double bill. UPI money needs `receivedPaise`,
 * or `awaitUpi` to save the bill as not paid yet.
 */
export async function POST(request: Request) {
  return handle(async () => {
    const s = await requireRole("staff");
    const b = await readBody(request);
    const input = parseCheckout(b);
    const db = await getDb();
    if (!bool(b, "preview")) {
      return checkout(db, s.orgId, { ...input, expectedTotalPaise: int(b, "expectedTotalPaise"), requestKey: str(b, "requestKey", 64) }, new Date(), actorOf(s));
    }
    const preview = await previewCheckout(db, s.orgId, input, new Date(), actorOf(s));
    return { ...preview, ...(await upiQr(preview.upiLink)) };
  });
}

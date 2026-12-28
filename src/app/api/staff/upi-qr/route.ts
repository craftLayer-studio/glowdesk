import { upiLink } from "@/domain";
import { getDb } from "@/server/db/client";
import { handle, int, readBody } from "@/server/http";
import { upiQr } from "@/server/qr";
import { requireRole } from "@/server/session";
import { settings } from "@/server/store";

/** A QR that asks for an exact amount: a package sale, a due or a bill that waits for UPI. Saves nothing. */
export async function POST(request: Request) {
  return handle(async () => {
    const s = await requireRole("staff");
    const amount = int(await readBody(request), "amountPaise", 1, 100_000_000);
    const org = await settings(await getDb(), s.orgId);
    return { amountPaise: amount, ...(await upiQr(org.upiVpa !== "" ? upiLink({ vpa: org.upiVpa, payeeName: org.name, amount, note: org.name }) : null)) };
  });
}

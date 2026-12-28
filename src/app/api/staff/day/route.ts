import { getDb } from "@/server/db/client";
import { handle, int, optInt, readBody, str, text } from "@/server/http";
import { actorOf, requireRole } from "@/server/session";
import { closeDay, openDay, pastCloses } from "@/server/store";

/** The open day. The owner also gets the past closes; staff only see the last one. */
export async function GET() {
  return handle(async () => {
    const s = await requireRole("staff");
    const db = await getDb();
    const isOwner = s.role === "owner";
    const [day, closes] = await Promise.all([openDay(db, s.orgId, new Date(), actorOf(s)), pastCloses(db, s.orgId, isOwner ? 60 : 1)]);
    return { ...day, closes, isOwner };
  });
}

/** Close the day. */
export async function POST(request: Request) {
  return handle(async () => {
    const s = await requireRole("staff");
    const b = await readBody(request);
    return closeDay(
      await getDb(),
      s.orgId,
      {
        from: int(b, "from"),
        openingFloat: optInt(b, "openingFloat") ?? undefined,
        expectedPaise: int(b, "expectedPaise", Number.MIN_SAFE_INTEGER),
        countedPaise: int(b, "countedPaise"),
        leftPaise: int(b, "leftPaise"),
        note: text(b, "note", 300),
        requestKey: str(b, "requestKey", 64),
      },
      new Date(),
      actorOf(s),
    );
  });
}

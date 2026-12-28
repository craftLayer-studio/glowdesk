import { SHOP_TYPES } from "@/domain";
import { getDb } from "@/server/db/client";
import { BadRequest, bool, handle, int, objectList, oneOf, optInt, readBody, str, text } from "@/server/http";
import { actorOf, requireRole } from "@/server/session";
import { runSetup, setupState } from "@/server/store";

export async function GET() {
  return handle(async () => {
    const s = await requireRole("owner");
    return setupState(await getDb(), s.orgId);
  });
}

export async function POST(request: Request) {
  return handle(async () => {
    const s = await requireRole("owner");
    const b = await readBody(request);
    const closeMinute = int(b, "closeMinute", 0, 1440);
    const openMinute = int(b, "openMinute", 0, 1440);
    if (closeMinute <= openMinute) throw new BadRequest("Closing time must be after opening time");
    return runSetup(
      await getDb(),
      s.orgId,
      {
        name: str(b, "name", 80),
        city: text(b, "city", 60),
        shopType: oneOf(b, "shopType", SHOP_TYPES),
        openMinute,
        closeMinute,
        weeklyOffDay: optInt(b, "weeklyOffDay", 0, 6),
        menu: objectList(b, "menu", 60).map((m) => ({
          name: str(m, "name", 80),
          category: str(m, "category", 40),
          gender: oneOf(m, "gender", ["women", "men", "unisex"] as const),
          pricePaise: int(m, "pricePaise", 0, 10_000_000),
          durationMin: int(m, "durationMin", 5, 480),
          cycleDays: int(m, "cycleDays", 0, 365),
        })),
        barbers: objectList(b, "barbers", 30).map((x) => ({ name: str(x, "name", 60), sharePercent: int(x, "sharePercent", 0, 100) })),
        withPlans: bool(b, "withPlans"),
        requestKey: str(b, "requestKey", 64),
      },
      new Date(),
      actorOf(s),
    );
  });
}

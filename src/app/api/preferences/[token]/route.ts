import { getDb } from "@/server/db/client";
import { bool, handle, limit, readBody } from "@/server/http";
import { preferences, savePreferences } from "@/server/store";

export async function GET(request: Request, ctx: { params: Promise<{ token: string }> }) {
  return handle(async () => {
    limit(request, "public-read", 60);
    return preferences(await getDb(), (await ctx.params).token);
  });
}

export async function POST(request: Request, ctx: { params: Promise<{ token: string }> }) {
  return handle(async () => {
    limit(request, "public-write", 30);
    const b = await readBody(request);
    return savePreferences(await getDb(), (await ctx.params).token, { serviceUpdates: bool(b, "serviceUpdates"), marketing: bool(b, "marketing") });
  });
}

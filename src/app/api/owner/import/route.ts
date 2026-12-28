import { IMPORT_FIELDS, type ColumnMap } from "@/domain";
import { getDb } from "@/server/db/client";
import { BadRequest, bool, handle, oneOf, optInt, readBody, str, text } from "@/server/http";
import { actorOf, requireRole } from "@/server/session";
import { importClients, importHistory, previewImport } from "@/server/store";

/** The biggest list, in letters of JSON. */
const MAX_BYTES = 2_000_000;
const MAX_COLUMNS = 40;
const MAX_CELL = 1_000;
/** A phone's contact file can be long. Only the ticked people are imported, see `skip`. */
const MAX_SHEET_ROWS = 10_000;

function gridOf(body: Record<string, unknown>): string[][] {
  const grid = body.grid;
  if (!Array.isArray(grid) || grid.length === 0 || grid.length > MAX_SHEET_ROWS) throw new BadRequest(`Send 1 to ${MAX_SHEET_ROWS} rows`);
  const isRow = (r: unknown): r is string[] => Array.isArray(r) && r.length <= MAX_COLUMNS && r.every((c) => typeof c === "string" && c.length <= MAX_CELL);
  if (!grid.every(isRow)) throw new BadRequest(`A row can have ${MAX_COLUMNS} columns, and a cell ${MAX_CELL} letters`);
  return grid;
}

function columnsOf(body: Record<string, unknown>): ColumnMap {
  const raw = body.columns;
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) throw new BadRequest("columns is required");
  const typed = raw as Record<string, unknown>;
  return Object.fromEntries(IMPORT_FIELDS.flatMap((f) => {
    const column = optInt(typed, f, 0, MAX_COLUMNS - 1);
    return column === null ? [] : [[f, column]];
  }));
}

function skipOf(body: Record<string, unknown>): number[] {
  const skip = body.skip ?? [];
  if (!Array.isArray(skip) || skip.length > MAX_SHEET_ROWS || !skip.every((n) => Number.isInteger(n))) throw new BadRequest("skip must be a list of row numbers");
  return skip;
}

/** Past imports and the clients who still need the notice. */
export async function GET() {
  return handle(async () => {
    const s = await requireRole("owner");
    return importHistory(await getDb(), s.orgId, new Date(), actorOf(s));
  });
}

/** With `preview`: only say what would happen. Without it: save. */
export async function POST(request: Request) {
  return handle(async () => {
    const s = await requireRole("owner");
    const b = await readBody(request, MAX_BYTES);
    const input = {
      grid: gridOf(b),
      hasHeader: bool(b, "hasHeader"),
      columns: columnsOf(b),
      skip: skipOf(b),
      source: oneOf(b, "source", ["paste", "csv", "vcf"] as const),
      fileName: text(b, "fileName", 200),
    };
    const db = await getDb();
    if (bool(b, "preview")) return previewImport(db, s.orgId, input, new Date(), actorOf(s));
    return importClients(db, s.orgId, { ...input, requestKey: str(b, "requestKey", 64) }, new Date(), actorOf(s));
  });
}

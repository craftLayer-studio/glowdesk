import type { ColumnMap } from "@/domain";

/** The list as the browser read it. */
export type Draft = {
  source: "paste" | "csv" | "vcf";
  fileName: string;
  grid: string[][];
  hasHeader: boolean;
  columns: ColumnMap;
  /** Row numbers that are left out. */
  skip: number[];
};

export type Counts = { added: number; updated: number; same: number; bad: number };
export type PreviewRow = { line: number; status: "new" | "update" | "same" | "bad"; name: string; phone: string | null; duePaise: number; remark: string; problem: string | null };
export type Preview = { counts: Counts; rows: PreviewRow[] };
export type Saved = { batchId: string | null; counts: Counts; bad: PreviewRow[] };

/** As `GET /api/owner/import` answers. */
export type History = {
  batches: { id: string; at: number; source: Draft["source"]; fileName: string; counts: Counts; byName: string | null; isUndone: boolean; canUndo: boolean }[];
  notices: { id: string; name: string; phone: string; link: string }[];
  openedCount: number;
};

export const people = (n: number) => `${n.toLocaleString("en-IN")} client${n === 1 ? "" : "s"}`;
export const rowsText = (n: number) => `${n.toLocaleString("en-IN")} row${n === 1 ? "" : "s"}`;

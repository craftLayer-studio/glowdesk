import type { DayTotals, ExpenseType, MoneyOut, MoneyOutKind } from "@/domain";

/** The open day and the past closes, as `/api/staff/day` answers. */
export interface Day {
  from: number;
  /** Null: the first close. */
  openingFloat: number | null;
  /** Expected cash without the opening float. */
  cashChange: number;
  totals: DayTotals;
  moneyOut: {
    id: string;
    kind: MoneyOutKind;
    type: ExpenseType | null;
    amount: number;
    method: MoneyOut["method"];
    note: string;
    stylistName: string | null;
    byName: string | null;
    at: number;
    isCorrected: boolean;
    canCorrect: boolean;
  }[];
  tipsToHandOver: { stylistId: string; name: string; amountPaise: number }[];
  closes: PastClose[];
  isOwner: boolean;
}

export interface PastClose {
  id: string;
  at: number;
  expected: number;
  counted: number;
  difference: number;
  left: number;
  note: string;
  closedByName: string | null;
  reopenedAt: number | null;
  reopenReason: string;
  isLatest: boolean;
  shareLink: string | null;
}

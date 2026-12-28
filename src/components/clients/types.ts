import type { PaymentPart } from "@/domain";

/** One client, as `/api/staff/clients/[id]` answers. */
export type ClientDetail = {
  id: string;
  name: string;
  phone: string;
  notes: string;
  consent: { service_updates: boolean; marketing: boolean };
  favouriteStylist: string | null;
  /** Days as "YYYY-MM-DD", the birthday as "MM-DD". */
  fromOldList: { lastVisitOn: string | null; lastService: string | null; birthdayMd: string | null } | null;
  spend: number;
  visits: {
    id: string;
    billNo: number;
    at: number;
    total: number;
    stylistName: string;
    status: "awaiting_payment" | "paid" | "void";
    voidReason: string;
    payments: PaymentPart[];
    duePaise: number;
    services: string[];
  }[];
  dues: {
    /** Below zero: the shop owes the client. */
    owes: number;
    open: { id: string; at: number; billNo: number | null; amount: number; left: number }[];
    payments: { id: string; at: number; amount: number; method: PaymentPart["method"] }[];
    reminderLink: string | null;
  };
  packages: { id: string; name: string; sessionsLeft: number; sessions: number; expiresAt: number; isImported: boolean }[];
  memberships: { id: string; name: string; walletBalance: number; discountPercent: number; expiresAt: number }[];
  consentLog: { purpose: string; granted: boolean; channel: string; noticeVersion: string; at: number }[];
};

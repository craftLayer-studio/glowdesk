/** Ready menus and defaults for a new shop. Prices and times come from docs/08-build-spec.md, "First-hour setup". */

export const SHOP_TYPES = ["barbershop", "unisex", "ladies", "spa"] as const;
export type ShopType = (typeof SHOP_TYPES)[number];
export const SHOP_TYPE_LABEL: Record<ShopType, string> = { barbershop: "Barbershop", unisex: "Unisex salon", ladies: "Ladies' parlour", spa: "Spa" };

export interface MenuItem {
  name: string;
  /** Shown next to the name, so a barber who reads Hindi finds the row. */
  hindi?: string;
  category: string;
  gender: "women" | "men" | "unisex";
  /** Null: no fair price to suggest. The owner has to type one. */
  rupees: number | null;
  durationMin: number;
  /** Days until the client usually comes again. 0: no reminder. */
  cycleDays: number;
}

const BARBER_MENU: readonly MenuItem[] = [
  { name: "Haircut", hindi: "बाल कटाई", category: "Hair", gender: "men", rupees: 180, durationMin: 25, cycleDays: 28 },
  { name: "Shave", hindi: "शेव", category: "Grooming", gender: "men", rupees: 120, durationMin: 15, cycleDays: 7 },
  { name: "Beard trim", hindi: "दाढ़ी सेट", category: "Grooming", gender: "men", rupees: 150, durationMin: 15, cycleDays: 14 },
  { name: "Haircut and beard", hindi: "बाल और दाढ़ी", category: "Hair", gender: "men", rupees: 300, durationMin: 40, cycleDays: 28 },
  { name: "Head massage", hindi: "सिर की मालिश", category: "Wellness", gender: "men", rupees: 180, durationMin: 15, cycleDays: 0 },
  { name: "Hair wash", hindi: "बाल धुलाई", category: "Hair", gender: "men", rupees: 120, durationMin: 10, cycleDays: 0 },
  { name: "Facial", hindi: "फेशियल", category: "Skin", gender: "men", rupees: 700, durationMin: 45, cycleDays: 30 },
  { name: "Hair spa", hindi: "हेयर स्पा", category: "Hair", gender: "men", rupees: 600, durationMin: 45, cycleDays: 30 },
];

const SALON_MENU: readonly MenuItem[] = [
  { name: "Men's haircut", category: "Hair", gender: "men", rupees: 300, durationMin: 30, cycleDays: 28 },
  { name: "Women's haircut", category: "Hair", gender: "women", rupees: 700, durationMin: 45, cycleDays: 45 },
  { name: "Root touch-up", category: "Colour", gender: "unisex", rupees: 1200, durationMin: 60, cycleDays: 42 },
  { name: "Global colour", category: "Colour", gender: "unisex", rupees: 2500, durationMin: 120, cycleDays: 50 },
  { name: "Hair spa", category: "Hair", gender: "unisex", rupees: 1500, durationMin: 60, cycleDays: 30 },
  { name: "Facial", category: "Skin", gender: "unisex", rupees: 1200, durationMin: 60, cycleDays: 30 },
  { name: "Waxing", category: "Skin", gender: "women", rupees: 500, durationMin: 30, cycleDays: 21 },
  { name: "Manicure", category: "Nails", gender: "unisex", rupees: 600, durationMin: 40, cycleDays: 21 },
];

const SPA_MENU: readonly MenuItem[] = [
  ...SALON_MENU.filter((m) => m.name === "Hair spa" || m.name === "Facial"),
  { name: "Body massage", category: "Wellness", gender: "unisex", rupees: null, durationMin: 60, cycleDays: 0 },
];

export const READY_MENU: Record<ShopType, readonly MenuItem[]> = {
  barbershop: BARBER_MENU,
  unisex: SALON_MENU,
  ladies: SALON_MENU.filter((m) => m.gender !== "men"),
  spa: SPA_MENU,
};

export interface ShopDefaults {
  openMinute: number;
  closeMinute: number;
  /** A barber's share of the work he does. */
  sharePercent: number;
  duesLimitPaise: number;
}

const SALON_DEFAULTS: ShopDefaults = { openMinute: 600, closeMinute: 1200, sharePercent: 30, duesLimitPaise: 200_000 };
export const SHOP_DEFAULTS: Record<ShopType, ShopDefaults> = {
  barbershop: { openMinute: 480, closeMinute: 1260, sharePercent: 50, duesLimitPaise: 50_000 },
  unisex: SALON_DEFAULTS,
  ladies: SALON_DEFAULTS,
  spa: SALON_DEFAULTS,
};

/** 0 is Sunday, as in Date.getUTCDay(). */
export const WEEK_DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;
/** The usual day off in many Indian shops (estimate). The owner is asked. */
export const USUAL_DAY_OFF = 2;

/** Is the shop shut on this IST calendar date ("YYYY-MM-DD")? */
export function isDayOff(date: string, weeklyOffDay: number | null): boolean {
  return weeklyOffDay !== null && new Date(`${date}T00:00:00Z`).getUTCDay() === weeklyOffDay;
}

export interface ReadyPlan {
  kind: "package" | "membership";
  name: string;
  /** The service of a package. */
  serviceName?: string;
  sessions?: number;
  /** A package costs this many times the price of one service. */
  timesPrice?: number;
  pricePaise?: number;
  creditPaise?: number;
  validityDays: number;
}

const GOLD: ReadyPlan = { kind: "membership", name: "₹5,500 wallet for ₹5,000", pricePaise: 500_000, creditPaise: 550_000, validityDays: 365 };
const HAIR_SPA_PACK: ReadyPlan = { kind: "package", name: "Hair spa: pay for 5, get 6", serviceName: "Hair spa", sessions: 6, timesPrice: 5, validityDays: 180 };

/** Prepaid plans the owner may switch on. Off unless ticked. */
export const READY_PLANS: Record<ShopType, readonly ReadyPlan[]> = {
  barbershop: [{ kind: "package", name: "Barbershop pass: 4 haircuts", serviceName: "Haircut", sessions: 4, timesPrice: 3.5, validityDays: 150 }],
  unisex: [HAIR_SPA_PACK, GOLD],
  ladies: [HAIR_SPA_PACK, GOLD],
  spa: [HAIR_SPA_PACK, GOLD],
};

import { READY_MENU, type MenuItem, type ShopType } from "@/domain";

/** As `/api/owner/setup` answers. */
export type SetupState = {
  name: string;
  city: string;
  shopType: ShopType | null;
  openMinute: number;
  closeMinute: number;
  weeklyOffDay: number | null;
  isDone: boolean;
  menu: { name: string; pricePaise: number; active: boolean }[];
  team: string[];
};

export type MenuRow = Omit<MenuItem, "rupees"> & { pricePaise: number; isOn: boolean };

export type SetupDraft = {
  name: string;
  city: string;
  shopType: ShopType;
  openMinute: number;
  closeMinute: number;
  weeklyOffDay: number | null;
  menu: MenuRow[];
  barbers: { name: string; sharePercent: number }[];
  withPlans: boolean;
};

export type StepProps = { draft: SetupDraft; onChange: (patch: Partial<SetupDraft>) => void };

/** The ready menu of a shop type. The shop's own price wins. A running shop gets nothing new, and no service it removed, unless the owner ticks it. */
export function menuRows(shopType: ShopType, state: SetupState): MenuRow[] {
  return READY_MENU[shopType].map(({ rupees, ...item }) => {
    const own = state.menu.find((m) => m.name.toLowerCase() === item.name.toLowerCase());
    return { ...item, pricePaise: own?.pricePaise ?? (rupees ?? 0) * 100, isOn: own?.active ?? (!state.isDone && rupees !== null) };
  });
}

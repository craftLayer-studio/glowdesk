"use client";

import { HStack, VStack } from "@astryxdesign/core/Layout";
import { Selector } from "@astryxdesign/core/Selector";
import { TextInput } from "@astryxdesign/core/TextInput";
import { formatMinuteOfDay, SHOP_TYPE_LABEL, SHOP_TYPES, USUAL_DAY_OFF, WEEK_DAYS, type ShopType } from "@/domain";
import type { StepProps } from "./types";

const HOURS = Array.from({ length: 48 }, (_, i) => ({ value: String(i * 30), label: formatMinuteOfDay(i * 30) }));
export const OPEN_EVERY_DAY = "none";
export const DAY_OFF_OPTIONS = [{ value: OPEN_EVERY_DAY, label: "Open every day" }, ...WEEK_DAYS.map((label, i) => ({ value: String(i), label }))];

/** Only the name and the type are needed. The rest has a usual value. */
export function ShopStep({ draft, onChange, onType }: StepProps & { onType: (t: ShopType) => void }) {
  return (
    <VStack gap={4}>
      <TextInput label="Shop name" value={draft.name} onChange={(name) => onChange({ name })} isRequired />
      <Selector label="What kind of shop?" options={SHOP_TYPES.map((t) => ({ value: t, label: SHOP_TYPE_LABEL[t] }))} value={draft.shopType} onChange={(v) => v && onType(v as ShopType)} />
      <TextInput label="City or town" value={draft.city} onChange={(city) => onChange({ city })} isOptional />
      <HStack gap={3} wrap="wrap">
        <Selector label="Opens" options={HOURS} value={String(draft.openMinute)} onChange={(v) => v && onChange({ openMinute: Number(v) })} width={140} />
        <Selector label="Closes" options={HOURS} value={String(draft.closeMinute)} onChange={(v) => v && onChange({ closeMinute: Number(v) })} width={140} />
      </HStack>
      <Selector
        label="Weekly day off"
        description={`Many shops close on ${WEEK_DAYS[USUAL_DAY_OFF]}. Clients cannot book on this day.`}
        options={DAY_OFF_OPTIONS}
        value={draft.weeklyOffDay === null ? OPEN_EVERY_DAY : String(draft.weeklyOffDay)}
        onChange={(v) => v && onChange({ weeklyOffDay: v === OPEN_EVERY_DAY ? null : Number(v) })}
      />
    </VStack>
  );
}

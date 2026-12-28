"use client";

import { Collapsible } from "@astryxdesign/core/Collapsible";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Selector } from "@astryxdesign/core/Selector";
import { Text } from "@astryxdesign/core/Text";
import type { ManualDiscount } from "@/domain";

export interface Extras {
  discountKind: "amount" | "percent";
  /** Rupees or percent, as typed. */
  discount: number;
  tipRupees: number;
  tipMethod: "cash" | "upi" | "card";
  /** Null: the main barber. */
  tipStylistId: string | null;
}
export const NO_EXTRAS: Extras = { discountKind: "amount", discount: 0, tipRupees: 0, tipMethod: "cash", tipStylistId: null };

export function discountOf(e: Extras): ManualDiscount | undefined {
  if (e.discount <= 0) return undefined;
  return e.discountKind === "percent" ? { kind: "percent", percent: Math.round(e.discount) } : { kind: "amount", paise: Math.round(e.discount * 100) };
}

export function tipOf(e: Extras) {
  return e.tipRupees > 0 ? { paise: Math.round(e.tipRupees * 100), method: e.tipMethod, stylistId: e.tipStylistId ?? undefined } : undefined;
}

/** Discount, tip and "somebody else did this one". Closed at first: most bills need none of it. */
export function BillExtras(props: {
  extras: Extras;
  onChange: (e: Extras) => void;
  lines: { name: string; stylistId: string | null }[];
  onLineStylist: (index: number, stylistId: string | null) => void;
  stylists: { id: string; name: string }[];
  staffLimitPercent: number | null;
}) {
  const { extras: e, onChange } = props;
  const team = props.stylists.map((s) => ({ value: s.id, label: s.name }));
  const number = (v: number) => (Number.isFinite(v) ? v : 0);
  return (
    <Collapsible trigger={<Text type="label">Discount, tip or another barber</Text>} defaultIsOpen={false}>
      <VStack gap={3} paddingBlock={2}>
        <HStack gap={2} vAlign="end">
          <NumberInput label="Discount" value={e.discount || null} min={0} max={e.discountKind === "percent" ? 100 : null} isIntegerOnly={e.discountKind === "percent"} onChange={(v) => onChange({ ...e, discount: number(v) })} width="100%" />
          <SegmentedControl label="Discount in" value={e.discountKind} onChange={(v) => onChange({ ...e, discountKind: v as Extras["discountKind"], discount: 0 })}>
            <SegmentedControlItem value="amount" label="₹" />
            <SegmentedControlItem value="percent" label="%" />
          </SegmentedControl>
        </HStack>
        {props.staffLimitPercent !== null && <Text type="supporting" color="secondary">You can give up to {props.staffLimitPercent}%. The owner can give more.</Text>}
        <NumberInput label="Tip (₹)" description="Not part of the bill. It belongs to the barber." value={e.tipRupees || null} min={0} onChange={(v) => onChange({ ...e, tipRupees: number(v) })} />
        {e.tipRupees > 0 && (
          <>
            <SegmentedControl label="How was the tip given?" value={e.tipMethod} onChange={(v) => onChange({ ...e, tipMethod: v as Extras["tipMethod"] })} layout="fill">
              <SegmentedControlItem value="cash" label="Cash to barber" />
              <SegmentedControlItem value="upi" label="UPI" />
              <SegmentedControlItem value="card" label="Card" />
            </SegmentedControl>
            <Selector label="Tip for" options={team} value={e.tipStylistId} hasClear placeholder="Same barber as the bill" onChange={(tipStylistId) => onChange({ ...e, tipStylistId })} />
          </>
        )}
        {props.lines.length > 1 &&
          props.lines.map((l, i) => (
            <Selector key={`${l.name}-${i}`} label={`Who did ${l.name}?`} options={team} value={l.stylistId} hasClear placeholder="Same barber as the bill" onChange={(id) => props.onLineStylist(i, id)} />
          ))}
      </VStack>
    </Collapsible>
  );
}

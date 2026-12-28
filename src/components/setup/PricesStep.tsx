"use client";

import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { Text } from "@astryxdesign/core/Text";
import { formatINR, READY_PLANS, type ReadyPlan } from "@/domain";
import type { MenuRow, StepProps } from "./types";

/** The whole menu on one screen. Untick what the shop does not do. */
export function PricesStep({ draft, onChange, hasOther }: StepProps & { hasOther: boolean }) {
  const set = (name: string, patch: Partial<MenuRow>) => onChange({ menu: draft.menu.map((m) => (m.name === name ? { ...m, ...patch } : m)) });
  const planText = (p: ReadyPlan) => {
    if (p.kind === "membership") return `${p.name}, valid ${p.validityDays} days`;
    const service = draft.menu.find((m) => m.name === p.serviceName);
    return service?.isOn && service.pricePaise > 0 ? `${p.name} for ${formatINR(Math.round(service.pricePaise * p.timesPrice!))}, valid ${p.validityDays} days` : null;
  };
  const plans = READY_PLANS[draft.shopType].map(planText).filter((t): t is string => t !== null);
  return (
    <VStack gap={3}>
      <Text color="secondary">These are common prices. Put in your own. Minutes and reminders are set for you, and you can change them later in Service menu.</Text>
      {draft.menu.map((m) => (
        <HStack key={m.name} hAlign="between" vAlign="center" gap={2}>
          <CheckboxInput label={m.hindi ? `${m.name} · ${m.hindi}` : m.name} description={`${m.durationMin} min`} value={m.isOn} onChange={(isOn) => set(m.name, { isOn })} />
          <NumberInput label={`Price of ${m.name} (₹)`} isLabelHidden width={120} value={m.pricePaise === 0 ? null : m.pricePaise / 100} min={1} max={100_000} isDisabled={!m.isOn} onChange={(v) => set(m.name, { pricePaise: Number.isFinite(v) ? Math.round(v * 100) : 0 })} />
        </HStack>
      ))}
      {hasOther && <Text type="supporting" color="secondary">Your other services stay as they are. Change them in Service menu.</Text>}
      {plans.length > 0 && <CheckboxInput label="Also sell prepaid plans" description={`${plans.join(". ")}. If your shop is registered for GST, ask your accountant: GST may be due when you take the money.`} value={draft.withPlans} onChange={(withPlans) => onChange({ withPlans })} />}
    </VStack>
  );
}

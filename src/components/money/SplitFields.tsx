"use client";

import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { Text } from "@astryxdesign/core/Text";
import { formatINR, PAYMENT_METHODS, type PaymentPart } from "@/domain";

/** Paise per way to pay. `due` goes on the client's dues. */
export type Split = Record<"cash" | "upi" | "card" | "wallet" | "due", number>;
export const EMPTY_SPLIT: Split = { cash: 0, upi: 0, card: 0, wallet: 0, due: 0 };

const LABELS: Record<keyof Split, string> = { cash: "Cash (₹)", upi: "UPI (₹)", card: "Card (₹)", wallet: "Wallet (₹)", due: "Pay later, on dues (₹)" };

export const splitSum = (s: Split) => s.cash + s.upi + s.card + s.wallet + s.due;
export const splitPayments = (s: Split): PaymentPart[] => PAYMENT_METHODS.filter((m) => s[m] > 0).map((method) => ({ method, amountPaise: s[method] }));

export interface DuesInfo {
  canOwe: boolean;
  owesPaise: number;
  limitPaise: number;
}

/** One bill, up to four ways to pay, plus an amount for later. "Rest" fills in what is missing. */
export function SplitFields(props: {
  total: number;
  split: Split;
  onChange: (s: Split) => void;
  wallet: { name: string; balancePaise: number } | null;
  dues: DuesInfo;
  isOwner: boolean;
  allowOverLimit: boolean;
  onAllowOverLimit: (v: boolean) => void;
}) {
  const { split, total, dues, wallet } = props;
  const missing = total - splitSum(split);
  const fields: (keyof Split)[] = ["cash", "upi", "card", ...(wallet ? (["wallet"] as const) : []), ...(dues.canOwe ? (["due"] as const) : [])];
  const owesAfter = dues.owesPaise + split.due;
  const isOverLimit = split.due > 0 && owesAfter > dues.limitPaise;
  return (
    <VStack gap={3}>
      {fields.map((f) => (
        <HStack key={f} gap={2} vAlign="end">
          <NumberInput
            label={LABELS[f]}
            description={f === "wallet" ? `${wallet!.name}: ${formatINR(wallet!.balancePaise)} left` : f === "due" && dues.owesPaise > 0 ? `Already owes ${formatINR(dues.owesPaise)}` : undefined}
            value={split[f] === 0 ? null : split[f] / 100}
            min={0}
            onChange={(v) => props.onChange({ ...split, [f]: Number.isFinite(v) ? Math.round(v * 100) : 0 })}
            width="100%"
          />
          <Button
            label={`Put the rest in ${LABELS[f].replace(" (₹)", "")}`}
            isDisabled={missing <= 0}
            onClick={() => props.onChange({ ...split, [f]: split[f] + (f === "wallet" ? Math.min(missing, wallet!.balancePaise - split.wallet) : missing) })}
          >
            Rest
          </Button>
        </HStack>
      ))}
      {!dues.canOwe && <Text type="supporting" color="secondary">This client has no phone number, so nothing can go on dues.</Text>}
      {missing !== 0 && <Text weight="bold">{missing > 0 ? `${formatINR(missing)} still to enter` : `${formatINR(-missing)} too much`}</Text>}
      {isOverLimit && props.isOwner && <CheckboxInput label="Allow more than the limit" description={`This client would owe ${formatINR(owesAfter)}. Your limit is ${formatINR(dues.limitPaise)}.`} value={props.allowOverLimit} onChange={props.onAllowOverLimit} />}
      {isOverLimit && !props.isOwner && <Banner status="warning" title={`Over the dues limit of ${formatINR(dues.limitPaise)}`} description={`This client would owe ${formatINR(owesAfter)}. Take more now, or ask the owner.`} />}
    </VStack>
  );
}

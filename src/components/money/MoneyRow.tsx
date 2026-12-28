"use client";

import { HStack } from "@astryxdesign/core/Layout";
import { Text } from "@astryxdesign/core/Text";
import { formatINR } from "@/domain";

/** One line of a cash slip: what it is on the left, the amount on the right. */
export function MoneyRow({ label, amount, isTotal = false }: { label: string; amount: number; isTotal?: boolean }) {
  return (
    <HStack hAlign="between" gap={2}>
      <Text weight={isTotal ? "bold" : undefined} color={isTotal ? undefined : "secondary"}>{label}</Text>
      <Text weight={isTotal ? "bold" : undefined} hasTabularNumbers>{formatINR(amount)}</Text>
    </HStack>
  );
}

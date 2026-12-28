"use client";

import { Divider } from "@astryxdesign/core/Divider";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { Text } from "@astryxdesign/core/Text";
import { formatINR, SALON_SERVICE_GST_PERCENT, type Bill, type BillHeading } from "@/domain";

/** A priced bill. `gstin` is null when the salon is not registered, and then nothing about tax is shown. */
export interface Priced {
  heading: BillHeading;
  gstin: string | null;
  bill: Bill;
  /** Packages this bill uses. */
  sessions: { customerPackageId: string; name: string; sessions: number; leftBefore: number; leftAfter: number }[];
}

export function BillTotals({ bill, gstin }: Pick<Priced, "bill" | "gstin">) {
  const planned = bill.discount - bill.manualDiscount;
  return (
    <VStack gap={1}>
      <HStack hAlign="between"><Text color="secondary">Subtotal</Text><Text hasTabularNumbers>{formatINR(bill.subtotal)}</Text></HStack>
      {planned > 0 && <HStack hAlign="between"><Text color="secondary">Packages and membership</Text><Text hasTabularNumbers>-{formatINR(planned)}</Text></HStack>}
      {bill.manualDiscount > 0 && <HStack hAlign="between"><Text color="secondary">Discount</Text><Text hasTabularNumbers>-{formatINR(bill.manualDiscount)}</Text></HStack>}
      {gstin && <HStack hAlign="between"><Text color="secondary">GST ({SALON_SERVICE_GST_PERCENT}%)</Text><Text hasTabularNumbers>{formatINR(bill.gst)}</Text></HStack>}
      <Divider />
      <HStack hAlign="between"><Text weight="bold">Total</Text><Text weight="bold" hasTabularNumbers>{formatINR(bill.total)}</Text></HStack>
    </VStack>
  );
}

/** "6 facials pack: 4 of 6 left", so the client knows what is left before and after the visit. */
export function SessionsLeft({ sessions, isSaved }: { sessions: Priced["sessions"]; isSaved: boolean }) {
  return sessions.map((s) => (
    <Text key={s.customerPackageId} type="supporting" color="accent">
      {s.name}: {isSaved ? `${s.leftAfter} of ${s.sessions} left` : `${s.leftBefore} of ${s.sessions} left, ${s.leftAfter} after this visit`}
    </Text>
  ));
}

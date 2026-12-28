"use client";

import { useState } from "react";
import { Banner } from "@astryxdesign/core/Banner";
import { Heading, Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/Layout";
import { formatINR } from "@/domain";
import { useLive } from "@/lib/live";
import { MoneyRow } from "../money/MoneyRow";
import { CountCash } from "./CountCash";
import { MoneyOut } from "./MoneyOut";
import { PastCloses } from "./PastCloses";
import type { Day } from "./types";

/** Day close: the drawer, the other money, what was paid out, and the days before. Same screen for owner and staff. */
export function DayPanel() {
  const { data: day, error, refresh } = useLive<Day>("/api/staff/day", 10_000);
  const [msg, setMsg] = useState<string>();
  if (!day) return error ? <Banner status="error" title={error} /> : <Text>Loading…</Text>;
  const saved = (text: string) => {
    setMsg(text);
    refresh();
  };
  return (
    <VStack gap={5} maxWidth={640}>
      {msg && <Banner status="success" title={msg} isDismissable onDismiss={() => setMsg(undefined)} />}
      <CountCash key={day.from} day={day} onClosed={saved} onStale={refresh} />
      <OtherMoney totals={day.totals} />
      <MoneyOut day={day} onSaved={saved} />
      <PastCloses closes={day.closes} isOwner={day.isOwner} onSaved={saved} />
    </VStack>
  );
}

function OtherMoney({ totals: t }: { totals: Day["totals"] }) {
  const upi = t.received.upi + t.tips.upi;
  return (
    <VStack gap={3}>
      <Heading level={2}>{t.bills.count} bill{t.bills.count === 1 ? "" : "s"}, {formatINR(t.bills.totalPaise)}</Heading>
      <VStack gap={1}>
        <MoneyRow label={t.tips.upi > 0 ? `UPI, with ${formatINR(t.tips.upi)} of tips` : "UPI"} amount={upi} />
        <Text type="supporting" color="secondary">Check this against your UPI app. GlowDesk cannot see your bank.</Text>
        {t.givenBack.upi > 0 && <MoneyRow label="Given back by UPI" amount={-t.givenBack.upi} />}
        {t.received.card + t.tips.card > 0 && <MoneyRow label="Card" amount={t.received.card + t.tips.card} />}
        {t.received.wallet > 0 && <MoneyRow label="From client wallets (paid earlier)" amount={t.received.wallet} />}
        {t.dues.given !== 0 && <MoneyRow label="New dues" amount={t.dues.given} />}
        {t.dues.collected !== 0 && <MoneyRow label="Old dues collected" amount={t.dues.collected} />}
        {t.dues.writtenOff !== 0 && <MoneyRow label="Dues written off" amount={t.dues.writtenOff} />}
        {t.discountPaise > 0 && <MoneyRow label="Discounts given at the counter" amount={t.discountPaise} />}
        {t.cancelled.count > 0 && <MoneyRow label={`Cancelled bills: ${t.cancelled.count}`} amount={t.cancelled.totalPaise} />}
      </VStack>
      {t.barbers.length > 0 && (
        <VStack gap={1}>
          <Heading level={3}>By barber</Heading>
          {t.barbers.map((b) => <MoneyRow key={b.stylistId} label={`${b.name}, ${b.bills} bill${b.bills === 1 ? "" : "s"}`} amount={b.totalPaise} />)}
        </VStack>
      )}
    </VStack>
  );
}

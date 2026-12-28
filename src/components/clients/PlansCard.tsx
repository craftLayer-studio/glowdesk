"use client";

import { useState } from "react";
import { Button } from "@astryxdesign/core/Button";
import { Heading, Text } from "@astryxdesign/core/Text";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Selector } from "@astryxdesign/core/Selector";
import { formatINR, formatIST } from "@/domain";
import { postJson, useLive } from "@/lib/live";
import type { ReasonAsk } from "../money/ReasonDialog";
import type { MoneyAsk } from "../money/TakeMoneyDialog";
import type { ClientDetail } from "./types";

type Plans = {
  packages: { id: string; name: string; pricePaise: number; sessions: number; serviceName: string; active: boolean }[];
  memberships: { id: string; name: string; pricePaise: number; walletCreditPaise: number; discountPercent: number; active: boolean }[];
};

/** What the client has paid for in advance, and the form to sell more. */
export function PlansCard(props: { client: ClientDetail; stylists: { id: string; name: string }[]; isOwner: boolean; onMoney: (ask: MoneyAsk) => void; onReason: (ask: ReasonAsk) => void; onSaved: (text: string) => void }) {
  const { client, isOwner, onSaved } = props;
  const { data: plans } = useLive<Plans>("/api/staff/plans", 600_000);
  const [planKey, setPlanKey] = useState<string | null>(null);
  const [seller, setSeller] = useState<string | null>(null);
  const [method, setMethod] = useState<MoneyAsk["method"]>("upi");
  const forSale = [
    ...(plans?.packages ?? []).filter((p) => p.active).map((p) => ({ kind: "package", id: p.id, name: p.name, pricePaise: p.pricePaise, gives: `${p.sessions} × ${p.serviceName}` })),
    ...(plans?.memberships ?? []).filter((m) => m.active).map((m) => ({ kind: "membership", id: m.id, name: m.name, pricePaise: m.pricePaise, gives: `${formatINR(m.walletCreditPaise)} wallet + ${m.discountPercent}% off` })),
  ];
  const chosen = forSale.find((p) => `${p.kind}:${p.id}` === planKey);

  const sell = () =>
    chosen &&
    props.onMoney({
      title: `${chosen.name} for ${client.name}`,
      amountPaise: chosen.pricePaise,
      method,
      save: async (extra) => {
        await postJson("/api/staff/sell", { customerId: client.id, kind: chosen.kind, planId: chosen.id, stylistId: seller ?? undefined, method, ...extra });
        setPlanKey(null);
        onSaved("Sold. Sessions and wallet are ready to use at checkout.");
      },
    });

  const cancel = (kind: "package" | "membership", id: string, name: string, isImported = false) =>
    props.onReason({
      title: `Cancel ${name}`,
      text: isImported ? "This package came with your old list, so no money goes back. After this you can bring the right row again in Import clients." : "Only for a sale made by mistake, before anything of it is used. Give the money back to the client yourself.",
      actionLabel: isImported ? "Cancel this package" : "Cancel this sale",
      save: async (reason) => {
        const r = await postJson<{ giveBackPaise: number }>(`/api/owner/sales/${id}/cancel`, { kind, reason });
        onSaved(r.giveBackPaise > 0 ? `Sale cancelled. Give ${formatINR(r.giveBackPaise)} back to the client.` : "Cancelled. No money goes back.");
      },
    });

  return (
    <VStack gap={3}>
      <Heading level={3}>Packages and membership</Heading>
      {client.packages.length === 0 && client.memberships.length === 0 && <Text color="secondary">None active.</Text>}
      {client.packages.map((p) => (
        <HStack key={p.id} hAlign="between" vAlign="center" gap={2}>
          <Text>{p.name}: {p.sessionsLeft} of {p.sessions} sessions left, valid till {formatIST(p.expiresAt)}</Text>
          {isOwner && (p.isImported || p.sessionsLeft === p.sessions) && <Button label={`Cancel ${p.name}`} size="sm" variant="ghost" onClick={() => cancel("package", p.id, p.name, p.isImported)}>Cancel</Button>}
        </HStack>
      ))}
      {client.memberships.map((m) => (
        <HStack key={m.id} hAlign="between" vAlign="center" gap={2}>
          <Text>{m.name}: wallet {formatINR(m.walletBalance)}, {m.discountPercent}% off, valid till {formatIST(m.expiresAt)}</Text>
          {isOwner && <Button label={`Cancel ${m.name}`} size="sm" variant="ghost" onClick={() => cancel("membership", m.id, m.name)}>Cancel</Button>}
        </HStack>
      ))}
      {plans && forSale.length === 0 ? (
        <Text color="secondary">Nothing to sell yet. The owner adds packages and memberships in Owner, Packages.</Text>
      ) : (
        <>
          <Selector label="Sell a package or membership" options={forSale.map((p) => ({ value: `${p.kind}:${p.id}`, label: p.name, description: `${formatINR(p.pricePaise)} · ${p.gives}` }))} value={planKey} hasClear onChange={setPlanKey} />
          {chosen && (
            <>
              <Selector label="Sold by" options={props.stylists.map((s) => ({ value: s.id, label: s.name }))} value={seller} hasClear onChange={setSeller} isOptional />
              <SegmentedControl label="Paid by" value={method} onChange={(v) => setMethod(v as MoneyAsk["method"])} layout="fill">
                <SegmentedControlItem value="cash" label="Cash" />
                <SegmentedControlItem value="upi" label="UPI" />
                <SegmentedControlItem value="card" label="Card" />
              </SegmentedControl>
              <Button label={`Sell for ${formatINR(chosen.pricePaise)}`} variant="primary" onClick={sell} />
            </>
          )}
        </>
      )}
    </VStack>
  );
}

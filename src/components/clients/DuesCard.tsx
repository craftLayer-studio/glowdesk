"use client";

import { useState } from "react";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Heading, Text } from "@astryxdesign/core/Text";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { formatINR, formatIST, METHOD_LABEL } from "@/domain";
import { newRequestKey, postJson } from "@/lib/live";
import type { MoneyAsk } from "../money/TakeMoneyDialog";
import type { ReasonAsk } from "../money/ReasonDialog";
import type { ClientDetail } from "./types";

type Method = MoneyAsk["method"];

/** What this client owes, oldest bill first, and the ways to clear it. Nothing to show: no card. */
export function DuesCard(props: { client: ClientDetail; isOwner: boolean; onMoney: (ask: MoneyAsk) => void; onReason: (ask: ReasonAsk) => void; onSaved: (text: string) => void }) {
  const { client, isOwner, onSaved } = props;
  const { owes, open, payments, reminderLink } = client.dues;
  const [method, setMethod] = useState<Method>("cash");
  const [amount, setAmount] = useState(Math.max(0, owes));
  if (owes === 0 && payments.length === 0) return null;
  const staffUrl = `/api/staff/clients/${client.id}/dues`;
  const ownerUrl = `/api/owner/clients/${client.id}/dues`;

  const takePayment = () =>
    props.onMoney({
      title: `Old dues from ${client.name}`,
      amountPaise: amount,
      method,
      save: async (extra) => {
        await postJson(staffUrl, { amountPaise: amount, method, ...extra });
        onSaved(`${formatINR(amount)} received. ${amount === owes ? "Nothing is pending now." : `${formatINR(owes - amount)} is still pending.`}`);
      },
    });

  const writeOff = () => {
    const requestKey = newRequestKey();
    props.onReason({
      title: "Give up on this money",
      text: `${client.name} will owe ${formatINR(owes - amount)} instead of ${formatINR(owes)}. No money is taken. The entry stays in the book with your reason.`,
      actionLabel: `Write off ${formatINR(amount)}`,
      save: async (reason) => {
        await postJson(ownerUrl, { action: "write_off", amountPaise: amount, reason, requestKey });
        onSaved(`${formatINR(amount)} written off`);
      },
    });
  };

  const cancelPayment = (p: ClientDetail["dues"]["payments"][number]) =>
    props.onReason({
      title: "Cancel this payment",
      text: `${formatINR(p.amount)} by ${METHOD_LABEL[p.method]} on ${formatIST(p.at)}. ${client.name} will owe it again. If you took the money, give it back yourself.`,
      actionLabel: `Cancel ${formatINR(p.amount)}`,
      save: async (reason) => {
        await postJson(`/api/owner/payments/${p.id}/cancel`, { reason });
        onSaved(`Payment cancelled. ${formatINR(p.amount)} is pending again.`);
      },
    });

  return (
    <Card>
      <VStack gap={3}>
        <Heading level={3}>{owes > 0 ? `Owes ${formatINR(owes)}` : owes < 0 ? `The shop owes ${formatINR(-owes)}` : "Owes nothing"}</Heading>
        {open.map((d) => (
          <HStack key={d.id} hAlign="between" gap={2}>
            <Text color="secondary">{formatIST(d.at)}{d.billNo ? ` · bill #${d.billNo}` : " · from before GlowDesk"}</Text>
            <Text hasTabularNumbers>{d.left === d.amount ? formatINR(d.left) : `${formatINR(d.left)} of ${formatINR(d.amount)}`}</Text>
          </HStack>
        ))}
        {owes > 0 && (
          <>
            <NumberInput label="Client pays now (₹)" value={amount === 0 ? null : amount / 100} min={0} max={owes / 100} onChange={(v) => setAmount(Number.isFinite(v) ? Math.round(v * 100) : 0)} />
            <SegmentedControl label="Paid by" value={method} onChange={(v) => setMethod(v as Method)} layout="fill">
              <SegmentedControlItem value="cash" label="Cash" />
              <SegmentedControlItem value="upi" label="UPI" />
              <SegmentedControlItem value="card" label="Card" />
            </SegmentedControl>
            <HStack gap={2} wrap="wrap">
              <Button label={`Take ${formatINR(amount)}`} variant="primary" isDisabled={amount <= 0 || amount > owes} onClick={takePayment} />
              {reminderLink && <Button label="Remind on WhatsApp" href={reminderLink} target="_blank" />}
              {isOwner && <Button label={`Write off ${formatINR(amount)}`} variant="ghost" isDisabled={amount <= 0 || amount > owes} onClick={writeOff} />}
            </HStack>
            {reminderLink && <Text type="supporting" color="secondary">This opens your own WhatsApp with the text ready. You press send.</Text>}
          </>
        )}
        {owes < 0 && <Text color="secondary">This client paid for a bill that was cancelled later. {isOwner ? "Hand the money back, then save it here. If you wait, it comes off the next due." : "It comes off the next due, or the owner hands it back."}</Text>}
        {owes < 0 && isOwner && <GiveBack owes={-owes} url={ownerUrl} onSaved={onSaved} />}
        {payments.slice(0, 5).map((p) => (
          <HStack key={p.id} hAlign="between" vAlign="center" gap={2}>
            <Text type="supporting" color="secondary">{p.amount > 0 ? "Paid" : "Given back"} {formatINR(Math.abs(p.amount))} by {METHOD_LABEL[p.method]} · {formatIST(p.at)}</Text>
            {isOwner && p.amount > 0 && <Button label="Cancel" size="sm" variant="ghost" onClick={() => cancelPayment(p)} />}
          </HStack>
        ))}
      </VStack>
    </Card>
  );
}

function GiveBack({ owes, url, onSaved }: { owes: number; url: string; onSaved: (text: string) => void }) {
  const [requestKey] = useState(newRequestKey);
  const [error, setError] = useState<string>();
  const give = async (method: Method) => {
    try {
      await postJson(url, { action: "give_back", method, requestKey });
      onSaved(`${formatINR(owes)} given back by ${METHOD_LABEL[method]}`);
    } catch (e) {
      setError((e as Error).message);
    }
  };
  return (
    <VStack gap={2}>
      {error && <Banner status="error" title={error} />}
      <HStack gap={2} wrap="wrap">
        <Button label={`Gave ${formatINR(owes)} in cash`} clickAction={() => give("cash")} />
        <Button label={`Gave ${formatINR(owes)} by UPI`} clickAction={() => give("upi")} />
      </HStack>
    </VStack>
  );
}

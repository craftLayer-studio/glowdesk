"use client";

import { useState } from "react";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Heading, Text } from "@astryxdesign/core/Text";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Selector } from "@astryxdesign/core/Selector";
import { TextInput } from "@astryxdesign/core/TextInput";
import { EXPENSE_TYPE_LABEL, EXPENSE_TYPES, formatINR, formatTimeIST, METHOD_LABEL, MONEY_OUT_LABEL, type ExpenseType, type MoneyOut as Entry } from "@/domain";
import { newRequestKey, postJson, useLive } from "@/lib/live";
import { ReasonDialog, type ReasonAsk } from "../money/ReasonDialog";
import type { Day } from "./types";

type Kind = "expense" | "advance" | "pay";

/** Money that leaves the shop: expenses, advances, pay, and tips that came by UPI. */
export function MoneyOut({ day, onSaved }: { day: Day; onSaved: (text: string) => void }) {
  const [reason, setReason] = useState<ReasonAsk | null>(null);
  const [formNo, setFormNo] = useState(0);
  const saved = (text: string) => {
    setFormNo((n) => n + 1);
    onSaved(text);
  };
  const correct = (m: Day["moneyOut"][number]) =>
    setReason({
      title: "Correct this entry",
      text: `${MONEY_OUT_LABEL[m.kind]} of ${formatINR(m.amount)}: ${m.stylistName ?? m.note}. A second entry takes it back. Then add the right one.`,
      actionLabel: `Take back ${formatINR(m.amount)}`,
      save: async (text) => {
        await postJson(`/api/staff/expenses/${m.id}/cancel`, { reason: text });
        onSaved(`${formatINR(m.amount)} taken back`);
      },
    });
  return (
    <VStack gap={3}>
      <Heading level={2}>Money paid out</Heading>
      <MoneyOutForm key={formNo} onSaved={saved} />
      {day.tipsToHandOver.map((t) => <HandOverTip key={`${t.stylistId}-${t.amountPaise}`} tip={t} onSaved={onSaved} />)}
      {day.moneyOut.length === 0 && <Text color="secondary">Nothing paid out since the last close.</Text>}
      {day.moneyOut.map((m) => (
        <HStack key={m.id} hAlign="between" vAlign="center" gap={2}>
          <VStack gap={0}>
            <Text>{m.amount < 0 ? "Taken back" : MONEY_OUT_LABEL[m.kind]}{m.stylistName ? `: ${m.stylistName}` : m.type ? `: ${EXPENSE_TYPE_LABEL[m.type]}` : ""}</Text>
            <Text type="supporting" color="secondary">{[m.note, METHOD_LABEL[m.method], formatTimeIST(m.at), m.byName].filter(Boolean).join(" · ")}</Text>
          </VStack>
          <HStack gap={2} vAlign="center">
            <Text hasTabularNumbers>{formatINR(m.amount)}</Text>
            {m.canCorrect && <Button label={`Correct ${formatINR(m.amount)}`} size="sm" variant="ghost" onClick={() => correct(m)}>Correct</Button>}
          </HStack>
        </HStack>
      ))}
      {reason && <ReasonDialog ask={reason} onClose={() => setReason(null)} />}
    </VStack>
  );
}

function MoneyOutForm({ onSaved }: { onSaved: (text: string) => void }) {
  const { data: floor } = useLive<{ stylists: { id: string; name: string }[] }>("/api/staff/floor", 600_000);
  const [kind, setKind] = useState<Kind>("expense");
  const [amount, setAmount] = useState(0);
  const [type, setType] = useState<ExpenseType | null>(null);
  const [stylistId, setStylistId] = useState<string | null>(null);
  const [method, setMethod] = useState<Entry["method"]>("cash");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string>();
  const isExpense = kind === "expense";
  // A retry of the same form keeps its key. A changed form is a new entry.
  const form = JSON.stringify([kind, amount, type, stylistId, method, note]);
  const [request, setRequest] = useState({ form, key: newRequestKey() });

  async function save() {
    if (amount <= 0) return setError("Type the amount");
    if (isExpense && !type) return setError("Choose what the money was for");
    if (isExpense && note.trim().length < 3) return setError("Write a short note: what did you buy?");
    if (!isExpense && !stylistId) return setError("Choose who got the money");
    const { key: requestKey } = request.form === form ? request : { key: newRequestKey() };
    setRequest({ form, key: requestKey });
    try {
      await postJson("/api/staff/expenses", { kind, type: type ?? undefined, amountPaise: amount, method, note, stylistId: stylistId ?? undefined, requestKey });
      onSaved(`${formatINR(amount)} by ${METHOD_LABEL[method]} saved`);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <VStack gap={3}>
      <SegmentedControl label="What is it?" value={kind} onChange={(v) => setKind(v as Kind)} layout="fill">
        <SegmentedControlItem value="expense" label="Expense" />
        <SegmentedControlItem value="advance" label="Advance" />
        <SegmentedControlItem value="pay" label="Pay" />
      </SegmentedControl>
      <NumberInput label="Amount (₹)" value={amount === 0 ? null : amount / 100} min={0} onChange={(v) => setAmount(Number.isFinite(v) ? Math.round(v * 100) : 0)} />
      {isExpense ? (
        <Selector label="For what?" options={EXPENSE_TYPES.map((t) => ({ value: t, label: EXPENSE_TYPE_LABEL[t] }))} value={type} hasClear onChange={(v) => setType(v as ExpenseType | null)} />
      ) : (
        <Selector label="To whom?" options={(floor?.stylists ?? []).map((s) => ({ value: s.id, label: s.name }))} value={stylistId} hasClear onChange={setStylistId} />
      )}
      <TextInput label="Note" value={note} onChange={setNote} placeholder={isExpense ? "2 packs of blades" : "For the festival"} isOptional={!isExpense} />
      <SegmentedControl label="Paid by" value={method} onChange={(v) => setMethod(v as Entry["method"])} layout="fill">
        <SegmentedControlItem value="cash" label="Cash from drawer" />
        <SegmentedControlItem value="upi" label="UPI" />
        <SegmentedControlItem value="card" label="Card" />
      </SegmentedControl>
      {error && <Banner status="error" title={error} />}
      <Button label={amount > 0 ? `Save ${formatINR(amount)} paid out` : "Save money paid out"} clickAction={save} />
    </VStack>
  );
}

function HandOverTip({ tip, onSaved }: { tip: Day["tipsToHandOver"][number]; onSaved: (text: string) => void }) {
  const [error, setError] = useState<string>();
  const [requestKey] = useState(newRequestKey);
  async function give() {
    try {
      await postJson("/api/staff/expenses", { kind: "tip", stylistId: tip.stylistId, amountPaise: tip.amountPaise, method: "cash", note: "", requestKey });
      onSaved(`${formatINR(tip.amountPaise)} of tips handed to ${tip.name}`);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  return (
    <VStack gap={1}>
      <Text>{tip.name} has {formatINR(tip.amountPaise)} of tips that came by UPI or card.</Text>
      <HStack><Button label={`Gave ${formatINR(tip.amountPaise)} in cash to ${tip.name}`} size="sm" clickAction={give} /></HStack>
      {error && <Banner status="error" title={error} />}
    </VStack>
  );
}

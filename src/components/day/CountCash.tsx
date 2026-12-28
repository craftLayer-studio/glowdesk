"use client";

import { useState } from "react";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";
import { Divider } from "@astryxdesign/core/Divider";
import { Heading, Text } from "@astryxdesign/core/Text";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { TextInput } from "@astryxdesign/core/TextInput";
import { DIFFERENCE_NEEDS_NOTE_PAISE, differenceText, formatINR, formatIST, needsNote } from "@/domain";
import { ApiError, newRequestKey, NO_CONNECTION, postJson } from "@/lib/live";
import { MoneyRow } from "../money/MoneyRow";
import type { Day } from "./types";

/** What most small shops keep as change (estimate). */
const USUAL_FLOAT_PAISE = 50_000;

const toPaise = (rupees: number) => (Number.isFinite(rupees) ? Math.round(rupees * 100) : 0);

/** The drawer: what must be in it, what somebody counted, and the button that closes the day. */
export function CountCash({ day, onClosed, onStale }: { day: Day; onClosed: (text: string) => void; onStale: () => void }) {
  const [typedFloat, setTypedFloat] = useState(USUAL_FLOAT_PAISE);
  const [counted, setCounted] = useState<number | null>(null);
  const [left, setLeft] = useState<number | null>(null);
  const [note, setNote] = useState("");
  const [isAsking, setIsAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [requestKey] = useState(newRequestKey);

  const float = day.openingFloat ?? typedFloat;
  const expected = float + day.cashChange;
  const leftPaise = left ?? Math.min(USUAL_FLOAT_PAISE, counted ?? 0);
  const difference = (counted ?? 0) - expected;
  const { cash, waiting } = day.totals;

  function ask() {
    if (counted === null) return setError("Count the cash in the drawer and type the amount");
    if (leftPaise > counted) return setError(`You counted ${formatINR(counted)}. You cannot leave more than that in the drawer`);
    if (needsNote(difference) && note.trim().length < 3) return setError(`${differenceText(difference)}. Write why, because it is more than ${formatINR(DIFFERENCE_NEEDS_NOTE_PAISE)}`);
    setError(undefined);
    setIsAsking(true);
  }

  async function close() {
    setBusy(true);
    try {
      await postJson("/api/staff/day", { from: day.from, openingFloat: float, expectedPaise: expected, countedPaise: counted, leftPaise, note, requestKey });
      onClosed(`Day closed. ${differenceText(difference)}. ${formatINR(leftPaise)} stays in the drawer.`);
    } catch (e) {
      setError((e as Error).message);
      // No answer: the figures stay, so a second tap is safe. Any other answer: load the new figures first.
      if (!(e instanceof ApiError && e.status === NO_CONNECTION)) onStale();
    } finally {
      setIsAsking(false);
      setBusy(false);
    }
  }

  return (
    <Card>
      <VStack gap={4}>
        <VStack gap={1}>
          <Heading level={2}>{formatINR(expected)} must be in the drawer</Heading>
          <Text type="supporting" color="secondary">Everything since {formatIST(day.from)}</Text>
        </VStack>
        {day.openingFloat === null && <NumberInput label="Cash in the drawer this morning (₹)" description="Only asked the first time." value={typedFloat / 100} min={0} onChange={(v) => setTypedFloat(toPaise(v))} />}
        <VStack gap={1}>
          {day.openingFloat !== null && <MoneyRow label="Left from last time" amount={float} />}
          <MoneyRow label="Bills in cash" amount={cash.bills} />
          {cash.planSales !== 0 && <MoneyRow label="Packages and memberships in cash" amount={cash.planSales} />}
          {cash.dues !== 0 && <MoneyRow label="Old dues in cash" amount={cash.dues} />}
          {cash.givenBack !== 0 && <MoneyRow label="Given back to clients" amount={-cash.givenBack} />}
          {cash.expenses !== 0 && <MoneyRow label="Expenses" amount={-cash.expenses} />}
          {cash.staff !== 0 && <MoneyRow label="Advances and pay" amount={-cash.staff} />}
          {cash.tips !== 0 && <MoneyRow label="Tips handed over" amount={-cash.tips} />}
          <Divider />
          <MoneyRow label="Must be in the drawer" amount={expected} isTotal />
        </VStack>
        {waiting.count > 0 && <Banner status="warning" title={`${waiting.count} bill${waiting.count > 1 ? "s wait" : " waits"} for ${formatINR(waiting.totalPaise)} by UPI`} description="Finish them on the desk screen first. They are not in this total." />}
        <NumberInput label="Cash you counted (₹)" value={counted === null ? null : counted / 100} min={0} onChange={(v) => setCounted(Number.isFinite(v) ? toPaise(v) : null)} />
        {counted !== null && <Text weight="bold">{differenceText(difference)}</Text>}
        <NumberInput label="Leave in the drawer for tomorrow (₹)" description="You take the rest home or to the bank." value={leftPaise / 100} min={0} onChange={(v) => setLeft(toPaise(v))} />
        <TextInput label="Note" value={note} onChange={setNote} placeholder="Gave wrong change once" isOptional={counted === null || !needsNote(difference)} isRequired={counted !== null && needsNote(difference)} />
        {error && <Banner status="error" title={error} />}
        <Button label="Close the day" variant="primary" size="lg" onClick={ask} />
      </VStack>
      {isAsking && counted !== null && (
        <Dialog isOpen onOpenChange={(o) => !o && setIsAsking(false)} width={420} purpose="form">
          <DialogHeader title="Close the day?" onOpenChange={(o) => !o && setIsAsking(false)} />
          <VStack gap={4} padding={4}>
            <VStack gap={1}>
              <MoneyRow label="Must be in the drawer" amount={expected} />
              <MoneyRow label="You counted" amount={counted} />
              <MoneyRow label="Stays in the drawer" amount={leftPaise} />
              <MoneyRow label="You take out" amount={counted - leftPaise} />
            </VStack>
            <Text weight="bold">{differenceText(difference)}</Text>
            <Text color="secondary">Bills after this go into the next close. Only the owner can open a closed day again.</Text>
            <HStack gap={2} wrap="wrap">
              <Button label="Go back" size="lg" isDisabled={busy} onClick={() => setIsAsking(false)} />
              <Button label={`Close with ${formatINR(counted)}`} variant="primary" size="lg" isLoading={busy} onClick={close} />
            </HStack>
          </VStack>
        </Dialog>
      )}
    </Card>
  );
}

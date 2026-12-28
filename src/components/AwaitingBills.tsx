"use client";

import { useState } from "react";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";
import { Heading, Text } from "@astryxdesign/core/Text";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { formatINR, formatTimeIST } from "@/domain";
import { newRequestKey, postJson } from "@/lib/live";
import { CollectUpi, useUpiQr } from "./money/CollectUpi";

export interface AwaitingBill {
  id: string;
  billNo: number;
  customerName: string;
  total: number;
  upiPaise: number;
  /** The part of `upiPaise` that is for the barber. */
  tipPaise: number;
  at: number;
}

/** Bills whose UPI money nobody has confirmed. They stay on the desk screen until somebody closes them. */
export function AwaitingBills({ bills, isDemo, isOwner, onChanged }: { bills: AwaitingBill[]; isDemo: boolean; isOwner: boolean; onChanged: () => void }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const open = bills.find((b) => b.id === openId);
  if (bills.length === 0) return null;
  return (
    <Card>
      <VStack gap={2}>
        <Heading level={2}>Waiting for UPI ({bills.length})</Heading>
        {bills.map((b) => (
          <HStack key={b.id} hAlign="between" vAlign="center" gap={2}>
            <Text>#{b.billNo} {b.customerName} · {formatINR(b.upiPaise)} · since {formatTimeIST(b.at)}</Text>
            <Button label={`Finish bill ${b.billNo}`} variant="primary" onClick={() => setOpenId(b.id)}>Finish</Button>
          </HStack>
        ))}
      </VStack>
      {open && <FinishDialog key={open.id} bill={open} isDemo={isDemo} isOwner={isOwner} onClose={() => setOpenId(null)} onDone={() => { setOpenId(null); onChanged(); }} />}
    </Card>
  );
}

function FinishDialog({ bill, isDemo, isOwner, onClose, onDone }: { bill: AwaitingBill; isDemo: boolean; isOwner: boolean; onClose: () => void; onDone: () => void }) {
  const { qr, error: qrError } = useUpiQr(bill.upiPaise);
  const [error, setError] = useState<string>();
  /** Dues were refused once. The owner may go over the limit, staff may not. */
  const [isDueRefused, setIsDueRefused] = useState(false);
  const [busy, setBusy] = useState(false);
  const [requestKey] = useState(newRequestKey);

  async function finish(body: { how: "upi" | "cash" | "card" | "due"; receivedPaise?: number; upiRefLast4?: string }) {
    setBusy(true);
    setError(undefined);
    try {
      await postJson(`/api/staff/bills/${bill.id}`, { ...body, allowOverLimit: isOwner && isDueRefused, requestKey });
      onDone();
    } catch (e) {
      setError((e as Error).message);
      if (body.how === "due") setIsDueRefused(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog isOpen onOpenChange={(o) => !o && onClose()} width={420} purpose="form">
      <DialogHeader title={`Bill #${bill.billNo}: ${bill.customerName}`} onOpenChange={(o) => !o && onClose()} />
      <VStack gap={4} padding={4}>
        {(error ?? qrError) && <Banner status="error" title={error ?? qrError} />}
        {qr ? (
          <CollectUpi amountPaise={bill.upiPaise} qr={qr} isDemo={isDemo} isBusy={busy} onBack={onClose} onReceived={(last4) => finish({ how: "upi", receivedPaise: bill.upiPaise, upiRefLast4: last4 || undefined })} />
        ) : (
          <Text>Loading the QR…</Text>
        )}
        <VStack gap={2}>
          <Text type="label">The UPI payment did not come? The client paid another way:</Text>
          <HStack gap={2} wrap="wrap">
            <Button label={bill.tipPaise > 0 ? `Took ${formatINR(bill.upiPaise - bill.tipPaise)} in cash, and the barber got the ${formatINR(bill.tipPaise)} tip` : `Took ${formatINR(bill.upiPaise)} in cash`} isDisabled={busy} onClick={() => finish({ how: "cash" })} />
            <Button label={`Took ${formatINR(bill.upiPaise)} by card`} isDisabled={busy} onClick={() => finish({ how: "card" })} />
            <Button label={isOwner && isDueRefused ? "Put it on dues anyway" : "Put it on dues"} variant="ghost" isDisabled={busy} onClick={() => finish({ how: "due" })} />
          </HStack>
        </VStack>
      </VStack>
    </Dialog>
  );
}

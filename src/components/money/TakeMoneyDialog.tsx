"use client";

import { useState } from "react";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";
import { Heading, Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/Layout";
import { formatINR, METHOD_LABEL } from "@/domain";
import { newRequestKey } from "@/lib/live";
import { CollectUpi, useUpiQr } from "./CollectUpi";

export interface MoneyAsk {
  /** What the money is for: "6 facials pack for Neha Sharma". */
  title: string;
  amountPaise: number;
  method: "cash" | "upi" | "card";
  /** Saves it. The extra fields go into the request body. */
  save: (extra: { requestKey: string; receivedPaise?: number; upiRefLast4?: string }) => Promise<void>;
}

/** Shows the amount and asks once before money is saved. By UPI it shows the QR first. */
export function TakeMoneyDialog({ ask, isDemo, onClose }: { ask: MoneyAsk; isDemo: boolean; onClose: () => void }) {
  const { qr, error: qrError } = useUpiQr(ask.method === "upi" ? ask.amountPaise : null);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [requestKey] = useState(newRequestKey);

  async function save(extra: { receivedPaise?: number; upiRefLast4?: string } = {}) {
    setBusy(true);
    setError(undefined);
    try {
      await ask.save({ requestKey, ...extra });
      onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog isOpen onOpenChange={(o) => !o && onClose()} width={420} purpose="form">
      <DialogHeader title={ask.title} onOpenChange={(o) => !o && onClose()} />
      <VStack gap={4} padding={4}>
        {(error ?? qrError) && <Banner status="error" title={error ?? qrError} />}
        {ask.method === "upi" ? (
          qr ? (
            <CollectUpi amountPaise={ask.amountPaise} qr={qr} isDemo={isDemo} isBusy={busy} onBack={onClose} onReceived={(upiRefLast4) => save({ receivedPaise: ask.amountPaise, upiRefLast4: upiRefLast4 || undefined })} />
          ) : (
            <Text>Loading the QR…</Text>
          )
        ) : (
          <VStack gap={3}>
            <Heading level={2}>{formatINR(ask.amountPaise)}</Heading>
            <Text>Take this by {METHOD_LABEL[ask.method]} now, then save.</Text>
            <Button label={`Took ${formatINR(ask.amountPaise)} by ${METHOD_LABEL[ask.method]}`} variant="primary" size="lg" isLoading={busy} onClick={() => save()} />
          </VStack>
        )}
      </VStack>
    </Dialog>
  );
}

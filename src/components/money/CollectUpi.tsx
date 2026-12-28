"use client";

import { useEffect, useState } from "react";
import { AspectRatio } from "@astryxdesign/core/AspectRatio";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Heading, Text } from "@astryxdesign/core/Text";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { Link } from "@astryxdesign/core/Link";
import { TextInput } from "@astryxdesign/core/TextInput";
import { formatINR } from "@/domain";
import { postJson } from "@/lib/live";

export interface UpiQr {
  upiLink: string | null;
  upiQr: string | null;
}

/** The QR for an exact amount. Null: no QR is needed. */
export function useUpiQr(amountPaise: number | null) {
  const [qr, setQr] = useState<UpiQr | null>(null);
  const [error, setError] = useState<string>();
  useEffect(() => {
    if (amountPaise === null) return;
    let alive = true;
    postJson<UpiQr>("/api/staff/upi-qr", { amountPaise })
      .then((r) => alive && setQr(r))
      .catch((e: Error) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [amountPaise]);
  return { qr, error };
}

/** The client pays first. Nothing counts as paid until somebody taps "Received". */
export function CollectUpi(props: {
  amountPaise: number;
  qr: UpiQr;
  isDemo: boolean;
  isBusy: boolean;
  onReceived: (upiRefLast4: string) => void;
  onBack: () => void;
  /** Save the bill and wait for the money. Missing: this money cannot wait. */
  onLater?: () => void;
}) {
  const [last4, setLast4] = useState("");
  const amount = formatINR(props.amountPaise);
  return (
    <VStack gap={3} hAlign="center">
      <Heading level={2}>{amount} by UPI</Heading>
      {props.qr.upiQr && props.qr.upiLink ? (
        <>
          <VStack width="100%" maxWidth={240}>
            <AspectRatio ratio={1} fit="contain">
              {/* eslint-disable-next-line @next/next/no-img-element -- inline SVG data URI, nothing to optimise */}
              <img src={props.qr.upiQr} alt={`UPI QR code to pay ${amount}`} />
            </AspectRatio>
          </VStack>
          <Text>Ask the client to scan and pay. <Link href={props.qr.upiLink}>Open UPI app</Link></Text>
          {props.isDemo && <Banner status="warning" title="Demo: do not pay" description="This UPI ID is made up." />}
        </>
      ) : (
        <Text justify="center">No UPI ID is saved in Settings. Ask the client to pay {amount} on your own QR.</Text>
      )}
      <TextInput label="Last 4 digits of the UPI reference" value={last4} onChange={(v) => setLast4(v.replace(/\D/g, "").slice(0, 4))} inputMode="numeric" isOptional />
      <Text type="supporting" color="secondary" justify="center">Check that the money is in your UPI app. It does not count as paid until you tap Received.</Text>
      <HStack gap={2} wrap="wrap" hAlign="center">
        <Button label="Back" variant="secondary" size="lg" isDisabled={props.isBusy} onClick={props.onBack} />
        <Button label={`Received ${amount}`} variant="primary" size="lg" isLoading={props.isBusy} onClick={() => props.onReceived(last4)} />
      </HStack>
      {props.onLater && <Button label="Not paid yet: save and wait" variant="ghost" isDisabled={props.isBusy} onClick={props.onLater} />}
    </VStack>
  );
}

"use client";

import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Heading, Text } from "@astryxdesign/core/Text";
import { Link } from "@astryxdesign/core/Link";
import { VStack } from "@astryxdesign/core/Layout";
import { formatINR, tenderText, type PaymentPart } from "@/domain";
import { BillTotals, SessionsLeft, type Priced } from "./BillTotals";

export interface SavedBillData extends Priced {
  billNo: number;
  status: "paid" | "awaiting_payment";
  payments: PaymentPart[];
  duePaise: number;
  upiPaise: number;
  tipPaise: number;
  recoveredPaise: number;
  reviewUrl: string;
}

/** What was saved, as the server answered. */
export function SavedBill({ result, onDone }: { result: SavedBillData; onDone: () => void }) {
  const isPaid = result.status === "paid";
  return (
    <VStack gap={3}>
      <Heading level={2}>{isPaid ? `${formatINR(result.bill.total)} saved` : `Waiting for ${formatINR(result.upiPaise)} by UPI`}</Heading>
      <Text>{isPaid ? tenderText(result.payments, result.duePaise) : "The bill is saved but not paid. Finish it from the desk screen when the money arrives."}</Text>
      {result.gstin && <Text color="secondary">GSTIN {result.gstin}</Text>}
      <BillTotals bill={result.bill} gstin={result.gstin} />
      <SessionsLeft sessions={result.sessions} isSaved />
      {result.tipPaise > 0 && <Text>Tip for the barber: {formatINR(result.tipPaise)}. It is not part of the bill.</Text>}
      <Text color="secondary">
        Stylist commission on this bill: {formatINR(result.bill.commission)}. WhatsApp is not connected yet, so nothing was sent to the client.
      </Text>
      {result.recoveredPaise > 0 && <Banner status="success" title={`Recovered revenue (demo data): ${formatINR(result.recoveredPaise)}`} description="This client came back within 14 days of a simulated nudge. No real message was sent." />}
      <Text type="supporting" color="secondary">
        Share the client&apos;s <Link href={result.reviewUrl} target="_blank">review link</Link> yourself.
      </Text>
      <Button label="Done" variant="primary" size="lg" onClick={onDone} />
    </VStack>
  );
}

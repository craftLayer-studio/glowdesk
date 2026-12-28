"use client";

import { useEffect, useState } from "react";
import { XMarkIcon } from "@heroicons/react/20/solid";
import { AspectRatio } from "@astryxdesign/core/AspectRatio";
import { Banner } from "@astryxdesign/core/Banner";
import { Icon } from "@astryxdesign/core/Icon";
import { Button } from "@astryxdesign/core/Button";
import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";
import { Divider } from "@astryxdesign/core/Divider";
import { Heading, Text } from "@astryxdesign/core/Text";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { Link } from "@astryxdesign/core/Link";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Selector } from "@astryxdesign/core/Selector";
import { Table } from "@astryxdesign/core/Table";
import { formatINR, SALON_SERVICE_GST_PERCENT, type Bill, type BillHeading, type PaymentMethod } from "@/domain";
import { postJson } from "@/lib/live";

export interface CheckoutTarget {
  customerId: string;
  customerName: string;
  stylistId: string | null;
  serviceIds: string[];
  appointmentId?: string;
  queueEntryId?: string;
}

/** A priced bill. `gstin` is null when the salon is not registered, and then nothing about tax is shown. */
interface Priced {
  heading: BillHeading;
  gstin: string | null;
  bill: Bill;
}

interface Preview extends Priced {
  /** The stylist, services and method it was priced for. */
  key: string;
  upiLink: string | null;
  upiQr: string | null;
}

interface Result extends Priced {
  billNo: number;
  recoveredPaise: number;
  reviewUrl: string;
}

function BillTotals({ bill, gstin }: Pick<Priced, "bill" | "gstin">) {
  return (
    <VStack gap={1}>
      <HStack hAlign="between"><Text color="secondary">Subtotal</Text><Text hasTabularNumbers>{formatINR(bill.subtotal)}</Text></HStack>
      {bill.discount > 0 && <HStack hAlign="between"><Text color="secondary">Discounts and packages</Text><Text hasTabularNumbers>-{formatINR(bill.discount)}</Text></HStack>}
      {gstin && <HStack hAlign="between"><Text color="secondary">GST ({SALON_SERVICE_GST_PERCENT}%)</Text><Text hasTabularNumbers>{formatINR(bill.gst)}</Text></HStack>}
      <Divider />
      <HStack hAlign="between"><Text weight="bold">Total</Text><Text weight="bold" hasTabularNumbers>{formatINR(bill.total)}</Text></HStack>
    </VStack>
  );
}

/** The client pays first. Nothing is saved until staff tap "Received". */
function UpiStep(props: { preview: Preview; isDemo: boolean; isBusy: boolean; onReceived: () => void; onBack: () => void }) {
  const total = formatINR(props.preview.bill.total);
  return (
    <VStack gap={3} hAlign="center">
      <Heading level={2}>{total} by UPI</Heading>
      {props.preview.upiQr && props.preview.upiLink ? (
        <>
          <VStack width="100%" maxWidth={240}>
            <AspectRatio ratio={1} fit="contain">
              {/* eslint-disable-next-line @next/next/no-img-element -- inline SVG data URI, nothing to optimise */}
              <img src={props.preview.upiQr} alt={`UPI QR code to pay ${total}`} />
            </AspectRatio>
          </VStack>
          <Text>Ask the client to scan and pay. <Link href={props.preview.upiLink}>Open UPI app</Link></Text>
          {props.isDemo && <Banner status="warning" title="Demo: do not pay" description="This UPI ID is made up." />}
        </>
      ) : (
        <Text justify="center">No UPI ID is saved in Settings. Ask the client to pay {total} on your own QR.</Text>
      )}
      <Text type="supporting" color="secondary" justify="center">Check that the money is in your UPI app. The bill is not saved until you tap Received.</Text>
      <HStack gap={2} wrap="wrap" hAlign="center">
        <Button label="Back" variant="secondary" size="lg" isDisabled={props.isBusy} onClick={props.onBack} />
        <Button label={`Received ${total}`} variant="primary" size="lg" isLoading={props.isBusy} onClick={props.onReceived} />
      </HStack>
    </VStack>
  );
}

export function CheckoutDialog(props: {
  target: CheckoutTarget | null;
  onClose: (changed: boolean) => void;
  services: { id: string; name: string; pricePaise: number }[];
  stylists: { id: string; name: string }[];
  isDemo: boolean;
}) {
  const { target } = props;
  const [serviceIds, setServiceIds] = useState<string[]>(target?.serviceIds ?? []);
  const [stylistId, setStylistId] = useState<string | null>(target?.stylistId ?? null);
  const [method, setMethod] = useState<PaymentMethod>("upi");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [isCollecting, setCollecting] = useState(false);
  const [previewRound, setPreviewRound] = useState(0);
  const [error, setError] = useState<string>();
  const [saveError, setSaveError] = useState<string>();
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);

  const key = [stylistId, method, ...serviceIds].join("|");
  const canPreview = Boolean(target && stylistId && serviceIds.length > 0 && !result);
  useEffect(() => {
    if (!target || !stylistId || serviceIds.length === 0 || result) return;
    let alive = true;
    postJson<Omit<Preview, "key">>("/api/staff/checkout", { preview: true, customerId: target.customerId, stylistId, serviceIds, method })
      .then((r) => {
        if (alive) {
          setPreview({ ...r, key });
          setError(undefined);
        }
      })
      .catch((e: Error) => {
        if (alive) {
          setPreview(null);
          setError(e.message);
        }
      });
    return () => {
      alive = false;
    };
  }, [target, stylistId, serviceIds, method, key, result, previewRound]);

  const shown = canPreview ? preview : null;
  const isPriced = shown?.key === key;
  const needsQr = method === "upi" && shown !== null && shown.bill.total > 0;

  async function confirm() {
    if (!target || !stylistId || !shown) return;
    setBusy(true);
    setSaveError(undefined);
    try {
      const r = await postJson<Result>("/api/staff/checkout", {
        customerId: target.customerId,
        stylistId,
        serviceIds,
        method,
        appointmentId: target.appointmentId,
        queueEntryId: target.queueEntryId,
        receivedPaise: method === "upi" ? shown.bill.total : undefined,
      });
      setResult(r);
    } catch (e) {
      setSaveError((e as Error).message);
      // The price may have changed since the QR was shown: go back and price it again.
      setCollecting(false);
      setPreviewRound((n) => n + 1);
    } finally {
      setBusy(false);
    }
  }

  const lines = (shown?.bill.lines ?? []).map((l, i) => ({ ...l, id: `${l.serviceId}-${i}` }));

  return (
    <Dialog isOpen={target !== null} onOpenChange={(o) => !o && props.onClose(result !== null)} width={560} purpose="form">
      <DialogHeader title={result ? `${result.heading} #${result.billNo}` : `Checkout: ${target?.customerName ?? ""}`} onOpenChange={(o) => !o && props.onClose(result !== null)} />
      <VStack gap={4} padding={4}>
        {(saveError ?? error) && <Banner status="error" title={saveError ?? error} />}
        {result ? (
          <VStack gap={3}>
            <Heading level={2}>{formatINR(result.bill.total)} paid by {method.toUpperCase()}</Heading>
            {result.gstin && <Text color="secondary">GSTIN {result.gstin}</Text>}
            <BillTotals bill={result.bill} gstin={result.gstin} />
            <Text color="secondary">
              Stylist commission on this bill: {formatINR(result.bill.commission)}. WhatsApp is not connected yet, so nothing was sent to the client.
            </Text>
            {result.recoveredPaise > 0 && <Banner status="success" title={`Recovered revenue (demo data): ${formatINR(result.recoveredPaise)}`} description="This client came back within 14 days of a simulated nudge. No real message was sent." />}
            <Text type="supporting" color="secondary">
              Share the client&apos;s <Link href={result.reviewUrl} target="_blank">review link</Link> yourself.
            </Text>
            <Button label="Done" variant="primary" onClick={() => props.onClose(true)} />
          </VStack>
        ) : isCollecting && shown ? (
          <UpiStep preview={shown} isDemo={props.isDemo} isBusy={busy} onReceived={confirm} onBack={() => setCollecting(false)} />
        ) : (
          <>
            <Selector label="Stylist" options={props.stylists.map((s) => ({ value: s.id, label: s.name }))} value={stylistId ?? undefined} onChange={setStylistId} placeholder="Who did the work?" />
            <Selector
              label="Add a service"
              options={props.services.map((s) => ({ value: s.id, label: s.name, description: formatINR(s.pricePaise) }))}
              value={null}
              hasClear
              onChange={(v) => v && setServiceIds((ids) => [...ids, v].slice(0, 10))}
              placeholder="Add another service"
              hasSearch
            />
            <Table
              data={lines}
              idKey="id"
              density="compact"
              emptyState={<Text color="secondary">Add a service</Text>}
              columns={[
                {
                  key: "name",
                  header: "Service",
                  renderCell: (l) => (
                    <VStack gap={0}>
                      <Text>{l.name}</Text>
                      {l.customerPackageId && <Text type="supporting" color="accent">Package session used</Text>}
                      {!l.customerPackageId && l.discount > 0 && <Text type="supporting" color="accent">Member discount {formatINR(l.discount)}</Text>}
                    </VStack>
                  ),
                },
                { key: "net", header: "Amount", align: "end", renderCell: (l) => <Text hasTabularNumbers>{formatINR(l.net)}</Text> },
                {
                  key: "remove",
                  header: "",
                  align: "end",
                  renderCell: (l) => (
                    <Button
                      label={`Remove ${l.name}`}
                      isIconOnly
                      icon={<Icon icon={XMarkIcon} size="sm" />}
                      size="sm"
                      variant="ghost"
                      onClick={() => setServiceIds((ids) => ids.filter((_, i) => `${ids[i]}-${i}` !== l.id))}
                    />
                  ),
                },
              ]}
            />
            <SegmentedControl label="Payment method" value={method} onChange={(v) => setMethod(v as PaymentMethod)} layout="fill">
              <SegmentedControlItem value="cash" label="Cash" />
              <SegmentedControlItem value="upi" label="UPI" />
              <SegmentedControlItem value="card" label="Card" />
              <SegmentedControlItem value="wallet" label="Wallet" />
            </SegmentedControl>
            {shown && (
              <VStack gap={1}>
                <Text type="label">{shown.heading}</Text>
                <BillTotals bill={shown.bill} gstin={shown.gstin} />
                <HStack hAlign="between"><Text type="supporting" color="secondary">Stylist commission</Text><Text type="supporting" hasTabularNumbers>{formatINR(shown.bill.commission)}</Text></HStack>
              </VStack>
            )}
            {needsQr ? (
              <Button
                label={`Show UPI QR for ${formatINR(shown.bill.total)}`}
                variant="primary"
                size="lg"
                isDisabled={!isPriced}
                onClick={() => {
                  setSaveError(undefined);
                  setCollecting(true);
                }}
              />
            ) : (
              <Button label={shown ? `Take ${formatINR(shown.bill.total)}` : "Take payment"} variant="primary" size="lg" isDisabled={!isPriced} isLoading={busy} onClick={confirm} />
            )}
          </>
        )}
      </VStack>
    </Dialog>
  );
}

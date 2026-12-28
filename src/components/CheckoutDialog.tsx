"use client";

import { useEffect, useState } from "react";
import { XMarkIcon } from "@heroicons/react/20/solid";
import { Banner } from "@astryxdesign/core/Banner";
import { Icon } from "@astryxdesign/core/Icon";
import { Button } from "@astryxdesign/core/Button";
import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";
import { Text } from "@astryxdesign/core/Text";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Selector } from "@astryxdesign/core/Selector";
import { Table } from "@astryxdesign/core/Table";
import { formatINR, METHOD_LABEL, singlePayment, type PaymentMethod } from "@/domain";
import { ApiError, newRequestKey, NO_CONNECTION, postJson } from "@/lib/live";
import { BillExtras, discountOf, NO_EXTRAS, tipOf, type Extras } from "./money/BillExtras";
import { BillTotals, SessionsLeft, type Priced } from "./money/BillTotals";
import { CollectUpi, type UpiQr } from "./money/CollectUpi";
import { SavedBill, type SavedBillData } from "./money/SavedBill";
import { EMPTY_SPLIT, SplitFields, splitPayments, splitSum, type DuesInfo, type Split } from "./money/SplitFields";

export interface CheckoutTarget {
  customerId: string;
  customerName: string;
  stylistId: string | null;
  serviceIds: string[];
  appointmentId?: string;
  queueEntryId?: string;
}

interface Preview extends Priced {
  /** What it was priced for. */
  key: string;
  wallet: { name: string; balancePaise: number } | null;
  dues: DuesInfo;
  staffDiscountLimitPercent: number;
}

interface Line {
  serviceId: string;
  /** Null: the barber of the bill. */
  stylistId: string | null;
}

type Way = PaymentMethod | "split";

export function CheckoutDialog(props: {
  target: CheckoutTarget | null;
  onClose: (changed: boolean) => void;
  services: { id: string; name: string; pricePaise: number }[];
  stylists: { id: string; name: string }[];
  isDemo: boolean;
  isOwner: boolean;
}) {
  const { target } = props;
  const [items, setItems] = useState<Line[]>((target?.serviceIds ?? []).map((serviceId) => ({ serviceId, stylistId: null })));
  const [stylistId, setStylistId] = useState<string | null>(target?.stylistId ?? null);
  const [way, setWay] = useState<Way>("upi");
  const [split, setSplit] = useState<Split>(EMPTY_SPLIT);
  const [extras, setExtras] = useState<Extras>(NO_EXTRAS);
  const [allowOverLimit, setAllowOverLimit] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [collect, setCollect] = useState<(UpiQr & { upiPaise: number }) | null>(null);
  const [previewRound, setPreviewRound] = useState(0);
  const [error, setError] = useState<string>();
  const [saveError, setSaveError] = useState<string>();
  const [result, setResult] = useState<SavedBillData | null>(null);
  const [busy, setBusy] = useState(false);
  const [requestKey] = useState(newRequestKey);

  const priceInput = JSON.stringify({ stylistId, serviceIds: items.map((i) => i.serviceId), lineStylistIds: items.map((i) => i.stylistId), discount: discountOf(extras) });
  const canPrice = Boolean(target && stylistId && items.length > 0 && !result);
  const customerId = target?.customerId;
  useEffect(() => {
    if (!customerId || !canPrice) return;
    let alive = true;
    postJson<Omit<Preview, "key">>("/api/staff/checkout", { preview: true, customerId, method: "cash", ...JSON.parse(priceInput) })
      .then((r) => {
        if (alive) {
          setPreview({ ...r, key: priceInput });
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
  }, [customerId, canPrice, priceInput, previewRound]);

  const shown = canPrice ? preview : null;
  const isPriced = shown?.key === priceInput;
  const total = shown?.bill.total ?? 0;
  const tip = tipOf(extras);
  const payments = way === "split" ? splitPayments(split) : singlePayment(way, total);
  const needsQr = payments.some((p) => p.method === "upi") || tip?.method === "upi";

  function body() {
    return {
      customerId: target!.customerId,
      method: way === "split" ? "cash" : way,
      payments,
      duePaise: way === "split" ? split.due : 0,
      allowOverLimit,
      tip,
      ...JSON.parse(priceInput),
    };
  }

  /** What still stops the bill, in words. */
  function problem(): string | undefined {
    if (way === "split" && splitSum(split) !== total) return `The parts add up to ${formatINR(splitSum(split))}, but the bill is ${formatINR(total)}. Fill in the rest.`;
    return undefined;
  }

  async function run(action: () => Promise<void>) {
    const stop = problem();
    setSaveError(stop);
    if (stop) return;
    setBusy(true);
    try {
      await action();
    } catch (e) {
      setSaveError((e as Error).message);
      // No answer: the same QR and the same key stay, so a second tap is safe.
      if (e instanceof ApiError && e.status === NO_CONNECTION) return;
      // The price may have changed since the QR was shown: go back and price it again.
      setCollect(null);
      setPreviewRound((n) => n + 1);
    } finally {
      setBusy(false);
    }
  }

  const showQr = () => run(async () => setCollect(await postJson<UpiQr & { upiPaise: number }>("/api/staff/checkout", { preview: true, ...body() })));

  const save = (extra: { receivedPaise?: number; awaitUpi?: boolean } = {}, upiRefLast4 = "") =>
    run(async () => {
      const parts = payments.map((p) => (p.method === "upi" && upiRefLast4 ? { ...p, upiRefLast4 } : p));
      const saved = await postJson<SavedBillData>("/api/staff/checkout", {
        ...body(),
        payments: parts,
        ...extra,
        expectedTotalPaise: total,
        appointmentId: target!.appointmentId,
        queueEntryId: target!.queueEntryId,
        requestKey,
      });
      setResult(saved);
    });

  const lines = (shown?.bill.lines ?? []).map((l, i) => ({ ...l, id: `${l.serviceId}-${i}` }));
  const payLabel = total === 0 ? "Save, nothing to pay" : way === "split" ? `Save ${formatINR(total)}` : `Take ${formatINR(total)} by ${METHOD_LABEL[way]}`;
  const close = () => props.onClose(result !== null);

  return (
    <Dialog isOpen={target !== null} onOpenChange={(o) => !o && close()} width={560} purpose="form">
      <DialogHeader title={result ? `${result.heading} #${result.billNo}` : `Checkout: ${target?.customerName ?? ""}`} onOpenChange={(o) => !o && close()} />
      <VStack gap={4} padding={4}>
        {(saveError ?? error) && <Banner status="error" title={saveError ?? error} />}
        {result ? (
          <SavedBill result={result} onDone={() => props.onClose(true)} />
        ) : collect ? (
          <CollectUpi
            amountPaise={collect.upiPaise}
            qr={collect}
            isDemo={props.isDemo}
            isBusy={busy}
            onReceived={(last4) => save({ receivedPaise: collect.upiPaise }, last4)}
            onBack={() => setCollect(null)}
            onLater={() => save({ awaitUpi: true })}
          />
        ) : (
          <>
            <Selector label="Stylist" options={props.stylists.map((s) => ({ value: s.id, label: s.name }))} value={stylistId ?? undefined} onChange={setStylistId} placeholder="Who did the work?" />
            <Selector
              label="Add a service"
              options={props.services.map((s) => ({ value: s.id, label: s.name, description: formatINR(s.pricePaise) }))}
              value={null}
              hasClear
              onChange={(v) => v && setItems((all) => [...all, { serviceId: v, stylistId: null }].slice(0, 10))}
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
                      {!l.customerPackageId && l.discount > 0 && <Text type="supporting" color="accent">{formatINR(l.discount)} off</Text>}
                      {l.stylistId && <Text type="supporting" color="secondary">by {props.stylists.find((s) => s.id === l.stylistId)?.name}</Text>}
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
                      onClick={() => setItems((all) => all.filter((_, i) => `${all[i].serviceId}-${i}` !== l.id))}
                    />
                  ),
                },
              ]}
            />
            <BillExtras
              extras={extras}
              onChange={setExtras}
              lines={items.map((i) => ({ name: props.services.find((s) => s.id === i.serviceId)?.name ?? "this service", stylistId: i.stylistId }))}
              onLineStylist={(index, id) => setItems((all) => all.map((item, i) => (i === index ? { ...item, stylistId: id } : item)))}
              stylists={props.stylists}
              staffLimitPercent={props.isOwner || !shown ? null : shown.staffDiscountLimitPercent}
            />
            {shown && (
              <VStack gap={1}>
                <Text type="label">{shown.heading}</Text>
                <SessionsLeft sessions={shown.sessions} isSaved={false} />
                <BillTotals bill={shown.bill} gstin={shown.gstin} />
                {tip && <HStack hAlign="between"><Text color="secondary">Tip, on top</Text><Text hasTabularNumbers>{formatINR(tip.paise)}</Text></HStack>}
                <HStack hAlign="between"><Text type="supporting" color="secondary">Stylist commission</Text><Text type="supporting" hasTabularNumbers>{formatINR(shown.bill.commission)}</Text></HStack>
              </VStack>
            )}
            <SegmentedControl label="Payment method" value={way} onChange={(v) => setWay(v as Way)} layout="fill">
              <SegmentedControlItem value="cash" label="Cash" />
              <SegmentedControlItem value="upi" label="UPI" />
              <SegmentedControlItem value="card" label="Card" />
              {shown?.wallet && <SegmentedControlItem value="wallet" label="Wallet" />}
              <SegmentedControlItem value="split" label="Split" />
            </SegmentedControl>
            {way !== "split" && shown?.dues.canOwe && total > 0 && (
              <Button label="Pay later: put it on dues" variant="ghost" onClick={() => { setSplit({ ...EMPTY_SPLIT, due: total }); setWay("split"); }} />
            )}
            {way === "split" && shown && (
              <SplitFields total={total} split={split} onChange={setSplit} wallet={shown.wallet} dues={shown.dues} isOwner={props.isOwner} allowOverLimit={allowOverLimit} onAllowOverLimit={setAllowOverLimit} />
            )}
            {needsQr ? (
              <Button label="Show UPI QR" variant="primary" size="lg" isDisabled={!isPriced} isLoading={busy} onClick={showQr} />
            ) : (
              <Button label={shown ? payLabel : "Take payment"} variant="primary" size="lg" isDisabled={!isPriced} isLoading={busy} onClick={() => save()} />
            )}
          </>
        )}
      </VStack>
    </Dialog>
  );
}

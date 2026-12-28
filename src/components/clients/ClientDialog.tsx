"use client";

import { useState } from "react";
import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";
import { Heading, Text } from "@astryxdesign/core/Text";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { Table } from "@astryxdesign/core/Table";
import { TextArea } from "@astryxdesign/core/TextArea";
import { formatDayIST, formatINR, formatIST, formatPhone, hasPhone, istDateTime } from "@/domain";
import { postJson, useLive } from "@/lib/live";
import type { CheckoutTarget } from "../CheckoutDialog";
import { ReasonDialog, type ReasonAsk } from "../money/ReasonDialog";
import { TakeMoneyDialog, type MoneyAsk } from "../money/TakeMoneyDialog";
import type { Floor } from "../StaffApp";
import { DuesCard } from "./DuesCard";
import { PlansCard } from "./PlansCard";
import type { ClientDetail } from "./types";
import { VisitHistory } from "./VisitHistory";

export function ClientDialog({ id, floor, onClose, onCheckout }: { id: string | null; floor: Floor; onClose: () => void; onCheckout: (t: CheckoutTarget) => void }) {
  const { data, error, refresh } = useLive<ClientDetail>(id ? `/api/staff/clients/${id}` : null, 60_000);
  const [msg, setMsg] = useState<{ ok: boolean; text: string }>();
  const [money, setMoney] = useState<MoneyAsk | null>(null);
  const [reason, setReason] = useState<ReasonAsk | null>(null);
  const isOwner = floor.role === "owner";

  function saved(text: string) {
    setMsg({ ok: true, text });
    refresh();
  }

  async function call(url: string, body: unknown, ok: string) {
    try {
      await postJson(url, body);
      saved(ok);
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    }
  }

  return (
    <Dialog isOpen={id !== null} onOpenChange={(o) => !o && onClose()} width={720}>
      <DialogHeader title={data?.name ?? "Client"} subtitle={data ? `${formatPhone(data.phone)} · lifetime ${formatINR(data.spend)}${data.favouriteStylist ? ` · usually with ${data.favouriteStylist}` : ""}` : undefined} onOpenChange={(o) => !o && onClose()} />
      {!data && <VStack padding={4}>{error ? <Banner status="error" title={error} /> : <Text>Loading…</Text>}</VStack>}
      {data && (
        <VStack gap={4} padding={4}>
          {msg && <Banner status={msg.ok ? "success" : "error"} title={msg.text} />}
          <HStack gap={2} wrap="wrap">
            <Badge variant={data.consent.service_updates ? "success" : "neutral"} label={data.consent.service_updates ? "Visit updates: yes" : "Visit updates: no"} />
            <Badge variant={data.consent.marketing ? "success" : "neutral"} label={data.consent.marketing ? "Offers: yes" : "Offers: no"} />
            {hasPhone(data.phone) && <Button
              label={data.consent.marketing ? "Record opt-out of offers" : "Record opt-in to offers (client asked)"}
              size="sm"
              variant="ghost"
              onClick={() => call(`/api/staff/clients/${data.id}/consent`, { purpose: "marketing", granted: !data.consent.marketing }, "Consent updated")}
            />}
            <Button label="New bill" size="sm" variant="primary" onClick={() => onCheckout({ customerId: data.id, customerName: data.name, stylistId: null, serviceIds: [] })} />
          </HStack>
          {data.fromOldList && <Text color="secondary">{oldListText(data.fromOldList)}</Text>}
          <DuesCard key={`dues-${data.dues.owes}`} client={data} isOwner={isOwner} onMoney={setMoney} onReason={setReason} onSaved={saved} />
          <NotesEditor key={data.notes} initial={data.notes} onSave={(notes) => call(`/api/staff/clients/${data.id}`, { notes }, "Notes saved")} />
          <PlansCard client={data} stylists={floor.stylists} isOwner={isOwner} onMoney={setMoney} onReason={setReason} onSaved={saved} />
          <VisitHistory client={data} isOwner={isOwner} onReason={setReason} onSaved={saved} />
          <Heading level={3}>Consent log</Heading>
          <Table
            data={data.consentLog.map((c, i) => ({ ...c, id: String(i) }))}
            idKey="id"
            density="compact"
            columns={[
              { key: "at", header: "When", renderCell: (c) => <Text>{formatIST(c.at)}</Text> },
              { key: "purpose", header: "Purpose", renderCell: (c) => <Text>{c.purpose === "marketing" ? "Offers and reminders" : "Visit updates"}</Text> },
              { key: "granted", header: "Choice", renderCell: (c) => <Text>{c.granted ? "Yes" : "No"}</Text> },
              { key: "channel", header: "Channel" },
              { key: "noticeVersion", header: "Notice" },
            ]}
          />
        </VStack>
      )}
      {money && <TakeMoneyDialog ask={money} isDemo={floor.salon.isDemo} onClose={() => setMoney(null)} />}
      {reason && <ReasonDialog ask={reason} onClose={() => setReason(null)} />}
    </Dialog>
  );
}

/** A leap year, so 29 February is a real day. The year is not shown. */
const BIRTHDAY_YEAR = 2024;

function oldListText(old: NonNullable<ClientDetail["fromOldList"]>): string {
  const visit = old.lastVisitOn && `Last visit in your old list: ${formatDayIST(istDateTime(old.lastVisitOn, 0))}${old.lastService ? ` for ${old.lastService}` : ""}`;
  const birthday = old.birthdayMd && `Birthday: ${formatDayIST(istDateTime(`${BIRTHDAY_YEAR}-${old.birthdayMd}`, 0)).replace(` ${BIRTHDAY_YEAR}`, "")}`;
  return [visit, birthday].filter(Boolean).join(". ");
}

function NotesEditor({ initial, onSave }: { initial: string; onSave: (notes: string) => void }) {
  const [notes, setNotes] = useState(initial);
  return (
    <VStack gap={2}>
      <TextArea label="Notes (allergies, colour formula, preferences)" value={notes} onChange={setNotes} rows={3} maxLength={2000} />
      <HStack>
        <Button label="Save notes" size="sm" onClick={() => onSave(notes)} />
      </HStack>
    </VStack>
  );
}

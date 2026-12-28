"use client";

import { useMemo, useState } from "react";
import { Badge } from "@astryxdesign/core/Badge";
import { Button } from "@astryxdesign/core/Button";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/Layout";
import { Table } from "@astryxdesign/core/Table";
import { TextInput } from "@astryxdesign/core/TextInput";
import { formatDayIST, formatINR, formatIST, formatPhone, istDateTime } from "@/domain";
import { useLive } from "@/lib/live";
import type { CheckoutTarget } from "./CheckoutDialog";
import { ClientDialog } from "./clients/ClientDialog";
import type { Floor } from "./StaffApp";

type ClientRow = {
  id: string;
  name: string;
  phone: string;
  visits: number;
  spend: number;
  owes: number;
  lastVisit: number | null;
  /** From the old list, for a client without a bill here. */
  lastVisitOn: string | null;
  serviceUpdates: boolean;
  marketing: boolean;
};

export function ClientsPanel({ floor, onCheckout }: { floor: Floor; onCheckout: (t: CheckoutTarget) => void }) {
  const { data, refresh } = useLive<{ clients: ClientRow[] }>("/api/staff/clients", 30_000);
  const [q, setQ] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [onlyOwing, setOnlyOwing] = useState(false);
  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const list = (data?.clients ?? []).filter((c) => !onlyOwing || c.owes > 0);
    return (needle ? list.filter((c) => c.name.toLowerCase().includes(needle) || c.phone.includes(needle.replace(/\s/g, ""))) : list).slice(0, 200);
  }, [data, q, onlyOwing]);
  const owing = (data?.clients ?? []).filter((c) => c.owes > 0);
  return (
    <VStack gap={3}>
      <TextInput label="Search clients" isLabelHidden placeholder="Search by name or phone" value={q} onChange={setQ} startIcon="search" hasClear />
      <Text type="supporting" color="secondary">{data?.clients.length ?? 0} clients in the CRM</Text>
      {owing.length > 0 && (
        <Button
          label={onlyOwing ? "Show all clients" : `${owing.length} client${owing.length > 1 ? "s owe" : " owes"} ${formatINR(owing.reduce((s, c) => s + c.owes, 0))}. Show them`}
          variant="ghost"
          onClick={() => setOnlyOwing(!onlyOwing)}
        />
      )}
      <Table
        data={rows}
        idKey="id"
        hasHover
        density="compact"
        columns={[
          { key: "name", header: "Client", renderCell: (c) => <Button label={c.name} variant="ghost" size="sm" onClick={() => setOpenId(c.id)} /> },
          { key: "owes", header: "Owes", align: "end", renderCell: (c) => (c.owes > 0 ? <Text weight="bold" hasTabularNumbers>{formatINR(c.owes)}</Text> : null) },
          { key: "phone", header: "Phone", renderCell: (c) => <Text hasTabularNumbers>{formatPhone(c.phone)}</Text> },
          { key: "visits", header: "Visits", align: "end" },
          { key: "spend", header: "Spend", align: "end", renderCell: (c) => <Text hasTabularNumbers>{formatINR(c.spend)}</Text> },
          { key: "lastVisit", header: "Last visit", renderCell: (c) => <Text>{c.lastVisit ? formatIST(c.lastVisit) : c.lastVisitOn ? formatDayIST(istDateTime(c.lastVisitOn, 0)) : "Never"}</Text> },
          { key: "marketing", header: "Offers", renderCell: (c) => (c.marketing ? <Badge variant="success" label="Opted in" /> : <Badge label="No" />) },
        ]}
      />
      <ClientDialog key={openId ?? "closed"} id={openId} floor={floor} onClose={() => { setOpenId(null); refresh(); }} onCheckout={(t) => { setOpenId(null); onCheckout(t); }} />
    </VStack>
  );
}

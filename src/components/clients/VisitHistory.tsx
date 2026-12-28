"use client";

import { Badge } from "@astryxdesign/core/Badge";
import { Button } from "@astryxdesign/core/Button";
import { Heading, Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/Layout";
import { Table } from "@astryxdesign/core/Table";
import { formatINR, formatIST, METHOD_LABEL, tenderText } from "@/domain";
import { postJson } from "@/lib/live";
import type { ReasonAsk } from "../money/ReasonDialog";
import type { ClientDetail } from "./types";

type Visit = ClientDetail["visits"][number];
interface Cancelled {
  giveBack: Record<"cash" | "upi" | "card", number>;
  sessionsReturned: number;
}

/** "Give back ₹300 by cash", because the app itself moves no money. */
function giveBackText(r: Cancelled): string {
  const parts = (["cash", "upi", "card"] as const).filter((m) => r.giveBack[m] > 0).map((m) => `${formatINR(r.giveBack[m])} by ${METHOD_LABEL[m]}`);
  return [parts.length > 0 ? `Give back ${parts.join(" and ")} yourself.` : "No money to give back.", r.sessionsReturned > 0 ? `${r.sessionsReturned} package session${r.sessionsReturned > 1 ? "s" : ""} returned.` : ""].join(" ").trim();
}

export function VisitHistory({ client, isOwner, onReason, onSaved }: { client: ClientDetail; isOwner: boolean; onReason: (ask: ReasonAsk) => void; onSaved: (text: string) => void }) {
  const cancel = (v: Visit) =>
    onReason({
      title: `Cancel bill #${v.billNo}`,
      text: `${formatINR(v.total)} for ${v.services.join(", ")}. The number stays in the book, marked as cancelled. Package sessions, wallet money, dues and commission go back.`,
      actionLabel: `Cancel ${formatINR(v.total)}`,
      save: async (reason) => {
        const r = await postJson<Cancelled>(`/api/owner/bills/${v.id}/cancel`, { reason });
        onSaved(`Bill #${v.billNo} cancelled. ${giveBackText(r)}`);
      },
    });
  return (
    <VStack gap={2}>
      <Heading level={3}>Visit history</Heading>
      <Table
        data={client.visits}
        idKey="id"
        density="compact"
        emptyState={<Text color="secondary">No visits yet.</Text>}
        columns={[
          {
            key: "at",
            header: "Visit",
            renderCell: (v) => (
              <VStack gap={0}>
                <Text>{formatIST(v.at)} · #{v.billNo}</Text>
                <Text type="supporting" color="secondary">{v.services.join(", ")} · {v.stylistName}</Text>
                {v.status === "void" && <Text type="supporting" color="secondary">Cancelled: {v.voidReason}</Text>}
              </VStack>
            ),
          },
          {
            key: "total",
            header: "Bill",
            align: "end",
            renderCell: (v) => (
              <VStack gap={0} hAlign="end">
                <Text hasTabularNumbers>{formatINR(v.total)}</Text>
                {v.status === "void" && <Badge label="Cancelled" />}
                {v.status === "awaiting_payment" && <Badge variant="warning" label="Waiting for UPI" />}
                {v.status === "paid" && <Text type="supporting" color="secondary">{tenderText(v.payments, v.duePaise)}</Text>}
              </VStack>
            ),
          },
          ...(isOwner
            ? [{ key: "cancel", header: "", align: "end" as const, renderCell: (v: Visit) => (v.status === "void" ? null : <Button label={`Cancel bill ${v.billNo}`} size="sm" variant="ghost" onClick={() => cancel(v)}>Cancel</Button>) }]
            : []),
        ]}
      />
    </VStack>
  );
}

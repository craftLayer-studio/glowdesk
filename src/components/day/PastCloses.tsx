"use client";

import { useState } from "react";
import { Badge } from "@astryxdesign/core/Badge";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Heading, Text } from "@astryxdesign/core/Text";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { differenceText, formatDayIST, formatINR, formatTimeIST } from "@/domain";
import { postJson } from "@/lib/live";
import { ReasonDialog, type ReasonAsk } from "../money/ReasonDialog";
import type { PastClose } from "./types";

/** Closed days, newest first. The owner can open the latest one again. */
export function PastCloses({ closes, isOwner, onSaved }: { closes: PastClose[]; isOwner: boolean; onSaved: (text: string) => void }) {
  const [reason, setReason] = useState<ReasonAsk | null>(null);
  const reopen = (c: PastClose) =>
    setReason({
      title: "Open this day again",
      text: `The close of ${formatDayIST(c.at)} with ${formatINR(c.counted)} counted stays in the list, marked. Then count the cash and close again.`,
      actionLabel: "Open the day again",
      save: async (text) => {
        await postJson(`/api/owner/closes/${c.id}/reopen`, { reason: text });
        onSaved("The day is open again. Count the cash and close it.");
      },
    });
  return (
    <VStack gap={3}>
      <HStack hAlign="between" vAlign="center" gap={2} wrap="wrap">
        <Heading level={2}>{isOwner ? "Closed days" : "Last close"}</Heading>
        {isOwner && closes.length > 0 && <Button label="Download as CSV" size="sm" href="/api/owner/closes" />}
      </HStack>
      {closes.length === 0 && <Text color="secondary">No day is closed yet. Count the cash tonight and tap Close the day.</Text>}
      {closes.map((c) => (
        <Card key={c.id} variant={c.reopenedAt ? "muted" : undefined}>
          <VStack gap={2}>
            <HStack hAlign="between" vAlign="center" gap={2}>
              <Text weight="bold">{formatDayIST(c.at)}, {formatTimeIST(c.at)}</Text>
              {c.reopenedAt ? <Badge label="Opened again" /> : <Badge variant={c.difference === 0 ? "success" : "warning"} label={differenceText(c.difference)} />}
            </HStack>
            <Text color="secondary">Expected {formatINR(c.expected)}, counted {formatINR(c.counted)}, left {formatINR(c.left)}{c.closedByName ? ` · by ${c.closedByName}` : ""}</Text>
            {c.note && <Text type="supporting">Note: {c.note}</Text>}
            {c.reopenedAt && <Text type="supporting">Opened again: {c.reopenReason}</Text>}
            {(c.shareLink || (isOwner && c.isLatest)) && (
              <HStack gap={2} wrap="wrap">
                {c.shareLink && <Button label="Share on WhatsApp" size="sm" href={c.shareLink} target="_blank" />}
                {isOwner && c.isLatest && <Button label="Open again" size="sm" variant="ghost" onClick={() => reopen(c)} />}
              </HStack>
            )}
          </VStack>
        </Card>
      ))}
      {reason && <ReasonDialog ask={reason} onClose={() => setReason(null)} />}
    </VStack>
  );
}

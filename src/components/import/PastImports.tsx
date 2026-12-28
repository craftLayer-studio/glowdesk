"use client";

import { useState } from "react";
import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";
import { Heading, Text } from "@astryxdesign/core/Text";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { formatDayIST } from "@/domain";
import { postJson } from "@/lib/live";
import { people, type History } from "./types";

type Batch = History["batches"][number];
const SOURCE_LABEL: Record<Batch["source"], string> = { paste: "Pasted list", csv: "File", vcf: "Phone contacts" };

export function PastImports({ batches, onUndone }: { batches: Batch[]; onUndone: (text: string) => void }) {
  const [asked, setAsked] = useState<Batch | null>(null);
  const [error, setError] = useState<string>();
  const close = () => {
    setAsked(null);
    setError(undefined);
  };
  async function undo(b: Batch) {
    try {
      const r = await postJson<{ removed: number; kept: number }>(`/api/owner/import/${b.id}/undo`);
      close();
      onUndone(`Import undone. ${people(r.removed)} removed${r.kept > 0 ? `, ${people(r.kept)} kept because something happened since` : ""}.`);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  return (
    <VStack gap={3}>
      <Heading level={3}>Lists you brought in</Heading>
      {batches.length === 0 && <Text color="secondary">None yet. Paste a list above to start.</Text>}
      {batches.map((b) => (
        <HStack key={b.id} hAlign="between" vAlign="center" gap={2}>
          <VStack gap={0}>
            <Text>{formatDayIST(b.at)}: {people(b.counts.added)} added{b.counts.updated > 0 ? `, ${b.counts.updated.toLocaleString("en-IN")} updated` : ""}</Text>
            <Text type="supporting" color="secondary">{[b.fileName || SOURCE_LABEL[b.source], b.byName].filter(Boolean).join(" · ")}</Text>
          </VStack>
          {b.isUndone && <Badge label="Undone" />}
          {b.canUndo && <Button label={`Undo the list of ${formatDayIST(b.at)}`} size="sm" variant="ghost" onClick={() => setAsked(b)}>Undo</Button>}
        </HStack>
      ))}
      {asked && (
        <Dialog isOpen onOpenChange={(o) => !o && close()} width={420}>
          <DialogHeader title="Undo this list?" onOpenChange={(o) => !o && close()} />
          <VStack gap={4} padding={4}>
            {error && <Banner status="error" title={error} />}
            <Text>Clients who came with this list are removed, with their old dues and packages. A client who has a bill, a booking or an answer since then stays.</Text>
            <HStack gap={2} wrap="wrap">
              <Button label="Keep the list" size="lg" onClick={close} />
              <Button label="Undo the list" variant="destructive" size="lg" clickAction={() => undo(asked)} />
            </HStack>
          </VStack>
        </Dialog>
      )}
    </VStack>
  );
}

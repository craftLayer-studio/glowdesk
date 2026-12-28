"use client";

import { useState } from "react";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";
import { Text } from "@astryxdesign/core/Text";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { TextInput } from "@astryxdesign/core/TextInput";

export interface ReasonAsk {
  title: string;
  /** What will change, with the amount. */
  text: string;
  actionLabel: string;
  save: (reason: string) => Promise<void>;
}

/** Corrections stay in the book, so each one needs a reason. */
export function ReasonDialog({ ask, onClose }: { ask: ReasonAsk; onClose: () => void }) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true);
    setError(undefined);
    try {
      await ask.save(reason);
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
        {error && <Banner status="error" title={error} />}
        <Text>{ask.text}</Text>
        <TextInput label="Why?" value={reason} onChange={setReason} placeholder="Billed the wrong client" isRequired />
        <HStack gap={2} wrap="wrap">
          <Button label="Go back" variant="secondary" size="lg" isDisabled={busy} onClick={onClose} />
          <Button label={ask.actionLabel} variant="destructive" size="lg" isLoading={busy} isDisabled={reason.trim().length < 3} onClick={save} />
        </HStack>
      </VStack>
    </Dialog>
  );
}

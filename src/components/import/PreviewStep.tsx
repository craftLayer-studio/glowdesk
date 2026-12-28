"use client";

import { useEffect, useState } from "react";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Heading, Text } from "@astryxdesign/core/Text";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { formatINR, formatPhone } from "@/domain";
import { newRequestKey, postJson } from "@/lib/live";
import { people, rowsText, type Draft, type Preview, type PreviewRow, type Saved } from "./types";

const SHOWN = 30;

/** Every row before it is saved: what is wrong, who is new, who is already here. */
export function PreviewStep({ draft, onBack, onSaved }: { draft: Draft; onBack: () => void; onSaved: (result: Saved) => void }) {
  const [preview, setPreview] = useState<Preview>();
  const [error, setError] = useState<string>();
  const [requestKey] = useState(newRequestKey);

  useEffect(() => {
    let alive = true;
    postJson<Preview>("/api/owner/import", { ...draft, preview: true }).then(
      (p) => alive && setPreview(p),
      (e: Error) => alive && setError(e.message),
    );
    return () => {
      alive = false;
    };
  }, [draft]);

  async function save() {
    try {
      onSaved(await postJson<Saved>("/api/owner/import", { ...draft, requestKey }));
    } catch (e) {
      setError((e as Error).message);
    }
  }

  const of = (status: PreviewRow["status"]) => (preview?.rows ?? []).filter((r) => r.status === status);
  const good = preview ? preview.counts.added + preview.counts.updated : 0;
  const dues = (preview?.rows ?? []).reduce((s, r) => s + r.duePaise, 0);
  return (
    <VStack gap={4}>
      <Heading level={3}>Check before you save</Heading>
      {error && <Banner status="error" title={error} />}
      {!preview && !error && <Text>Checking your list…</Text>}
      {preview && (
        <>
          <Group title={`${rowsText(preview.counts.bad)} with a problem`} hint="These are not saved. You can download them after saving the good ones." rows={of("bad")} />
          <Group title={`${people(preview.counts.added)} new`} rows={of("new")} />
          <Group title={`${people(preview.counts.updated)} already here, with something new`} hint="Only empty fields are filled. Saved names stay." rows={of("update")} />
          <Group title={`${rowsText(preview.counts.same)} already here`} rows={of("same")} />
          {dues > 0 && <Banner status="info" title={`${formatINR(dues)} of old dues will be added`} description="Each client owes the amount in your list. It does not count as money of today." />}
          <Text type="supporting" color="secondary">These clients have not agreed to messages yet, so they get none. After saving, you can ask them one by one.</Text>
        </>
      )}
      <HStack gap={2} wrap="wrap">
        <Button label="Back" size="lg" onClick={onBack} />
        {preview && <Button label={good > 0 ? `Save ${people(good)}` : "Nothing new to save"} variant="primary" size="lg" isDisabled={good === 0} clickAction={save} />}
      </HStack>
    </VStack>
  );
}

function Group({ title, hint, rows }: { title: string; hint?: string; rows: PreviewRow[] }) {
  if (rows.length === 0) return null;
  return (
    <VStack gap={2}>
      <Heading level={4}>{title}</Heading>
      {hint && <Text type="supporting" color="secondary">{hint}</Text>}
      {rows.slice(0, SHOWN).map((r) => (
        <VStack key={r.line} gap={0}>
          <Text>Row {r.line}: {[r.name || "No name", r.phone ? formatPhone(r.phone) : r.problem ? "" : "no phone", r.duePaise > 0 ? `owes ${formatINR(r.duePaise)}` : ""].filter(Boolean).join(" · ")}</Text>
          {(r.problem || r.remark) && <Text type="supporting" color="secondary">{r.problem ?? r.remark}</Text>}
        </VStack>
      ))}
      {rows.length > SHOWN && <Text type="supporting" color="secondary">And {(rows.length - SHOWN).toLocaleString("en-IN")} more.</Text>}
    </VStack>
  );
}

"use client";

import { useState } from "react";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Heading, Text } from "@astryxdesign/core/Text";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { badRows, toCsv } from "@/domain";
import { useLive } from "@/lib/live";
import { ColumnsStep } from "./ColumnsStep";
import { NoticeList } from "./NoticeList";
import { PastImports } from "./PastImports";
import { PickContacts } from "./PickContacts";
import { PreviewStep } from "./PreviewStep";
import { SourceStep } from "./SourceStep";
import { people, rowsText, type Draft, type History, type Saved } from "./types";

type Step = "source" | "pick" | "columns" | "preview";

/** Bring clients from a sheet, a file or the phone's contacts: read, check, save. Nothing is saved before the last tap. */
export function ImportPanel() {
  const { data: history, error, refresh } = useLive<History>("/api/owner/import", 600_000);
  const [step, setStep] = useState<Step>("source");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saved, setSaved] = useState<{ draft: Draft; result: Saved } | null>(null);
  const [message, setMessage] = useState<string>();

  const start = (d: Draft) => {
    setSaved(null);
    setMessage(undefined);
    setDraft(d);
    setStep(d.source === "vcf" ? "pick" : "columns");
  };
  const finish = (result: Saved) => {
    if (draft) setSaved({ draft, result });
    setDraft(null);
    setStep("source");
    refresh();
  };

  return (
    <VStack gap={5} maxWidth={720}>
      <VStack gap={0.5}>
        <Heading level={2}>Bring your old clients</Heading>
        <Text color="secondary">You see everything before it is saved. Saved the wrong list? You can undo it for 7 days.</Text>
      </VStack>
      {error && <Banner status="error" title={error} />}
      {message && <Banner status="success" title={message} />}
      {saved && <Result draft={saved.draft} result={saved.result} />}
      {step === "source" && <SourceStep key={saved?.result.batchId ?? "new"} onRead={start} />}
      {draft && step === "pick" && <PickContacts draft={draft} onBack={() => setStep("source")} onNext={(skip) => { setDraft({ ...draft, skip }); setStep("preview"); }} />}
      {draft && step === "columns" && <ColumnsStep draft={draft} onBack={() => setStep("source")} onNext={(d) => { setDraft(d); setStep("preview"); }} />}
      {draft && step === "preview" && <PreviewStep draft={draft} onBack={() => setStep(draft.source === "vcf" ? "pick" : "columns")} onSaved={finish} />}
      {step === "source" && history && <NoticeList history={history} onOpened={refresh} />}
      {step === "source" && history && <PastImports batches={history.batches} onUndone={(text) => { setSaved(null); setMessage(text); refresh(); }} />}
    </VStack>
  );
}

function Result({ draft, result }: { draft: Draft; result: Saved }) {
  const { counts, bad } = result;
  const parts = [counts.added > 0 && `${people(counts.added)} added`, counts.updated > 0 && `${people(counts.updated)} updated`, counts.same > 0 && `${rowsText(counts.same)} already here`].filter(Boolean);
  const download = () => {
    const url = URL.createObjectURL(new Blob([toCsv(badRows(draft.grid, draft.hasHeader, bad))], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "rows-to-correct.csv";
    link.click();
    URL.revokeObjectURL(url);
  };
  return (
    <VStack gap={3}>
      <Banner status={counts.added + counts.updated > 0 ? "success" : "info"} title={parts.join(", ") || "Nothing was added"} description="Find them on the front desk, under Clients." />
      {bad.length > 0 && (
        <>
          <Banner status="warning" title={`${rowsText(bad.length)} not saved`} description="Download them. The last column says what is wrong. Correct them and bring the file here again." />
          <HStack><Button label={`Download ${rowsText(bad.length)} to correct`} onClick={download} /></HStack>
        </>
      )}
    </VStack>
  );
}

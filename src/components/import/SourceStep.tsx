"use client";

import { useState } from "react";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { FileInput } from "@astryxdesign/core/FileInput";
import { Heading, Text } from "@astryxdesign/core/Text";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { TextArea } from "@astryxdesign/core/TextArea";
import { guessColumns, MAX_IMPORT_ROWS, parseTable, parseVcf } from "@/domain";
import type { Draft } from "./types";

const MAX_FILE_BYTES = 2_000_000;
/** What a browser shows for a byte that is not UTF-8, for example from an old Excel export. */
const BROKEN_LETTER = "\uFFFD";

/** Read text to a table. Returns why it cannot be used, or the list. */
function readList(text: string, source: Draft["source"], fileName: string): { problem: string } | { draft: Draft } {
  if (text.includes(BROKEN_LETTER)) return { problem: 'Some letters in this file are broken. In Excel choose Save as, then "CSV UTF-8", and try again' };
  const grid = source === "vcf" ? parseVcf(text) : parseTable(text);
  const guess = guessColumns(grid);
  const rows = grid.length - (guess.hasHeader ? 1 : 0);
  if (rows <= 0) return { problem: source === "vcf" ? "There are no contacts in this file" : "There are no clients in this list" };
  if (source !== "vcf" && rows > MAX_IMPORT_ROWS) return { problem: `This list has ${rows.toLocaleString("en-IN")} rows. Bring at most ${MAX_IMPORT_ROWS.toLocaleString("en-IN")} at a time` };
  return { draft: { source, fileName, grid, ...guess, skip: [] } };
}

export function SourceStep({ onRead }: { onRead: (draft: Draft) => void }) {
  const [pasted, setPasted] = useState("");
  const [error, setError] = useState<string>();

  const read = (text: string, source: Draft["source"], fileName: string) => {
    const result = readList(text, source, fileName);
    if ("problem" in result) return setError(result.problem);
    setError(undefined);
    onRead(result.draft);
  };

  async function readFile(file: File | File[] | null) {
    const chosen = Array.isArray(file) ? file[0] : file;
    if (!chosen) return;
    const name = chosen.name.toLowerCase();
    if (/\.xlsx?$/.test(name)) return setError("This is an Excel file. Open it, select the cells, copy them and paste them above");
    if (chosen.size > MAX_FILE_BYTES) return setError("This file is bigger than 2 MB. Split it into two");
    try {
      read(await chosen.text(), name.endsWith(".vcf") ? "vcf" : "csv", chosen.name);
    } catch {
      setError("This file could not be read. Choose it again");
    }
  }

  return (
    <VStack gap={4}>
      {error && <Banner status="error" title={error} />}
      <Card>
        <VStack gap={3}>
          <Heading level={3}>Paste from Excel, Google Sheets or a chat</Heading>
          <Text color="secondary">Open your sheet. Press on the first cell, drag to the last one, and tap Copy. Then press here and tap Paste. With a keyboard: Ctrl+C, then Ctrl+V.</Text>
          <TextArea label="Your list" value={pasted} onChange={setPasted} rows={6} placeholder={"Name\tPhone\tDue\nNeha Sharma\t98765 43210\t500"} />
          <HStack><Button label="Check this list" variant="primary" size="lg" isDisabled={pasted.trim() === ""} onClick={() => read(pasted, "paste", "")} /></HStack>
        </VStack>
      </Card>
      <Card>
        <VStack gap={3}>
          <Heading level={3}>Or choose a file</Heading>
          <FileInput label="CSV file, or contacts from your phone (.vcf)" description="In the Contacts app of your phone, look for Export or Share. It makes a .vcf file." value={null} onChange={readFile} accept=".csv,.txt,.vcf,text/csv,text/vcard,text/x-vcard" />
        </VStack>
      </Card>
      <Text type="supporting" color="secondary">Name or phone is enough. Last visit, last service, birthday, dues, packages and notes can come too. Dates with the day first: 5/1/2027 is 5 Jan 2027.</Text>
    </VStack>
  );
}

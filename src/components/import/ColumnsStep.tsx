"use client";

import { useState } from "react";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { Heading, Text } from "@astryxdesign/core/Text";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { Selector } from "@astryxdesign/core/Selector";
import { IMPORT_FIELD_LABEL, IMPORT_FIELDS, type ColumnMap, type ImportField } from "@/domain";
import type { Draft } from "./types";

const SAMPLES = 3;
const NOT_USED = "none";

/** What each column holds. Guessed from the first row; the owner corrects it. */
export function ColumnsStep({ draft, onBack, onNext }: { draft: Draft; onBack: () => void; onNext: (draft: Draft) => void }) {
  const [hasHeader, setHasHeader] = useState(draft.hasHeader);
  const [columns, setColumns] = useState<ColumnMap>(draft.columns);
  const width = Math.max(...draft.grid.map((r) => r.length));
  const body = draft.grid.slice(hasHeader ? 1 : 0);
  const fieldOf = (col: number) => IMPORT_FIELDS.find((f) => columns[f] === col) ?? null;
  const title = (col: number) => (hasHeader && draft.grid[0][col]) || `Column ${col + 1}`;
  const sample = (col: number) => body.map((r) => r[col] ?? "").filter(Boolean).slice(0, SAMPLES).join(", ") || "Empty";

  /** One field per column and one column per field: the last choice wins. */
  const choose = (col: number, field: ImportField | null) =>
    setColumns(Object.fromEntries([...Object.entries(columns).filter(([f, c]) => c !== col && f !== field), ...(field ? [[field, col]] : [])]));

  const isUsable = columns.name !== undefined || columns.phone !== undefined;
  return (
    <VStack gap={4}>
      <VStack gap={0.5}>
        <Heading level={3}>What is in each column?</Heading>
        <Text color="secondary">We guessed. Correct what is wrong.</Text>
      </VStack>
      <CheckboxInput label="The first row is a heading" value={hasHeader} onChange={setHasHeader} />
      {Array.from({ length: width }, (_, col) => (
        <Selector
          key={col}
          label={title(col)}
          description={sample(col)}
          options={[{ value: NOT_USED, label: "Do not use" }, ...IMPORT_FIELDS.map((f) => ({ value: f, label: IMPORT_FIELD_LABEL[f] }))]}
          value={fieldOf(col) ?? NOT_USED}
          onChange={(v) => choose(col, v === NOT_USED || !v ? null : (v as ImportField))}
        />
      ))}
      {!isUsable && <Banner status="warning" title="Choose the column with the name or the phone number" />}
      <HStack gap={2} wrap="wrap">
        <Button label="Back" size="lg" onClick={onBack} />
        <Button label="Next: check the rows" variant="primary" size="lg" isDisabled={!isUsable} onClick={() => onNext({ ...draft, hasHeader, columns })} />
      </HStack>
    </VStack>
  );
}

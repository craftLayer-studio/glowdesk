"use client";

import { useMemo, useState } from "react";
import { Button } from "@astryxdesign/core/Button";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { Heading, Text } from "@astryxdesign/core/Text";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { TextInput } from "@astryxdesign/core/TextInput";
import { people, type Draft } from "./types";

const SHOWN = 100;

/** A phone holds family and suppliers too, so nobody is ticked at first. */
export function PickContacts({ draft, onBack, onNext }: { draft: Draft; onBack: () => void; onNext: (skip: number[]) => void }) {
  // The first row is the heading, so contact 1 stands on line 2.
  const contacts = useMemo(() => draft.grid.slice(1).map(([name, phone], i) => ({ line: i + 2, name: name || phone, phone })), [draft.grid]);
  const [ticked, setTicked] = useState<ReadonlySet<number>>(() => new Set(draft.skip.length > 0 ? contacts.map((c) => c.line).filter((l) => !draft.skip.includes(l)) : []));
  const [q, setQ] = useState("");
  const needle = q.trim().toLowerCase();
  const found = needle ? contacts.filter((c) => c.name.toLowerCase().includes(needle) || c.phone.replace(/\s/g, "").includes(needle.replace(/\s/g, ""))) : contacts;
  const shown = found.slice(0, SHOWN);
  const set = (lines: number[], isOn: boolean) => setTicked(new Set([...[...ticked].filter((l) => !lines.includes(l)), ...(isOn ? lines : [])]));
  return (
    <VStack gap={4}>
      <VStack gap={0.5}>
        <Heading level={3}>Who is a client?</Heading>
        <Text color="secondary">Your phone also has family and suppliers. Tick only your clients. {contacts.length.toLocaleString("en-IN")} contacts, {ticked.size.toLocaleString("en-IN")} ticked.</Text>
      </VStack>
      <TextInput label="Search contacts" isLabelHidden placeholder="Search by name or phone" value={q} onChange={setQ} startIcon="search" hasClear />
      {needle !== "" && found.length > 0 && (
        <HStack><Button label={`Tick all ${found.length} found`} size="sm" onClick={() => set(found.map((c) => c.line), true)} /></HStack>
      )}
      {shown.map((c) => <CheckboxInput key={c.line} label={c.name} description={c.phone || "No phone number"} value={ticked.has(c.line)} onChange={(isOn) => set([c.line], isOn)} />)}
      {found.length === 0 && <Text color="secondary">Nobody found. Try another name.</Text>}
      {found.length > SHOWN && <Text type="supporting" color="secondary">Showing {SHOWN} of {found.length.toLocaleString("en-IN")}. Search to find the rest.</Text>}
      <HStack gap={2} wrap="wrap">
        <Button label="Back" size="lg" onClick={onBack} />
        <Button label={ticked.size === 0 ? "Tick your clients first" : `Next: check ${people(ticked.size)}`} variant="primary" size="lg" isDisabled={ticked.size === 0} onClick={() => onNext(contacts.map((c) => c.line).filter((l) => !ticked.has(l)))} />
      </HStack>
    </VStack>
  );
}

"use client";

import { Button } from "@astryxdesign/core/Button";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { SHOP_DEFAULTS } from "@/domain";
import type { SetupDraft, StepProps } from "./types";

type Barber = SetupDraft["barbers"][number];

/** Names and shares. The owner is often the first barber. */
export function TeamStep({ draft, team, onChange }: StepProps & { team: string[] }) {
  const share = SHOP_DEFAULTS[draft.shopType].sharePercent;
  const set = (index: number, patch: Partial<Barber>) => onChange({ barbers: draft.barbers.map((b, i) => (i === index ? { ...b, ...patch } : b)) });
  return (
    <VStack gap={4}>
      <Text color="secondary">Who cuts hair in your shop? Add yourself too if you do. The share is the part of each service that goes to the barber.</Text>
      {team.length > 0 && <Text>Already here: {team.join(", ")}. Change their share in Stylists.</Text>}
      {draft.barbers.map((b, i) => (
        <HStack key={i} gap={2} vAlign="end" wrap="wrap">
          <TextInput label={`Name of barber ${team.length + i + 1}`} value={b.name} onChange={(name) => set(i, { name })} width={200} />
          <NumberInput label="Share (%)" value={b.sharePercent} isIntegerOnly min={0} max={100} width={110} onChange={(v) => set(i, { sharePercent: Number.isFinite(v) ? v : 0 })} />
        </HStack>
      ))}
      <HStack>
        <Button label="Add another barber" size="sm" onClick={() => onChange({ barbers: [...draft.barbers, { name: "", sharePercent: share }] })} />
      </HStack>
    </VStack>
  );
}

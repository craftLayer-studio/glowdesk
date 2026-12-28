"use client";

import { useState } from "react";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Heading, Text } from "@astryxdesign/core/Text";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { SHOP_DEFAULTS, type ShopType } from "@/domain";
import { newRequestKey, postJson, useLive } from "@/lib/live";
import { PricesStep } from "./PricesStep";
import { ShopStep } from "./ShopStep";
import { TeamStep } from "./TeamStep";
import { menuRows, type SetupDraft, type SetupState } from "./types";

const STEPS = ["Your shop", "Your prices", "Your team"] as const;

/** Three short screens from an empty app to the first bill. Running it again adds only what is missing. */
export function SetupPanel({ onImport }: { onImport: () => void }) {
  const { data, error, refresh } = useLive<SetupState>("/api/owner/setup", 600_000);
  const [done, setDone] = useState(false);
  if (!data) return error ? <Banner status="error" title={error} /> : <Text>Loading…</Text>;
  if (done) {
    return (
      <VStack gap={4} maxWidth={640}>
        <Banner status="success" title="Your shop is ready" description="Make your first bill now: add a walk-in, start the service, then tap Checkout." />
        <HStack gap={2} wrap="wrap">
          <Button label="Go to the front desk" variant="primary" size="lg" href="/staff" />
          <Button label="Bring my old clients" size="lg" onClick={onImport} />
          <Button label="Change something" variant="ghost" size="lg" onClick={() => setDone(false)} />
        </HStack>
      </VStack>
    );
  }
  return <SetupForm key={`${data.isDone}-${data.menu.length}-${data.team.length}`} state={data} onDone={() => { setDone(true); refresh(); }} />;
}

function startOf(state: SetupState): SetupDraft {
  const shopType: ShopType = state.shopType ?? "barbershop";
  const hours = state.isDone ? state : SHOP_DEFAULTS[shopType];
  return {
    name: state.name,
    city: state.city,
    shopType,
    openMinute: hours.openMinute,
    closeMinute: hours.closeMinute,
    weeklyOffDay: state.weeklyOffDay,
    menu: menuRows(shopType, state),
    barbers: state.team.length > 0 ? [] : [{ name: "", sharePercent: SHOP_DEFAULTS[shopType].sharePercent }],
    withPlans: false,
  };
}

function SetupForm({ state, onDone }: { state: SetupState; onDone: () => void }) {
  const [step, setStep] = useState(0);
  const [draft, setDraft] = useState(() => startOf(state));
  const [error, setError] = useState<string>();
  const [requestKey, setRequestKey] = useState(newRequestKey);
  // A retry of the same form keeps its key. A changed form is a new request.
  const change = (patch: Partial<SetupDraft>) => {
    setDraft((d) => ({ ...d, ...patch }));
    setRequestKey(newRequestKey());
  };
  const chosen = draft.menu.filter((m) => m.isOn);

  function problem(): string | null {
    if (step === 0) return draft.name.trim().length < 2 ? "Type the name of your shop" : null;
    if (step === 1) {
      const free = chosen.find((m) => m.pricePaise <= 0);
      if (free) return `Type a price for ${free.name}, or untick it`;
      return chosen.length === 0 && state.menu.length === 0 ? "Keep at least one service" : null;
    }
    return draft.barbers.every((b) => b.name.trim().length < 2) && state.team.length === 0 ? "Type the name of at least one barber. It can be you" : null;
  }

  async function next() {
    const text = problem();
    setError(text ?? undefined);
    if (text) return;
    if (step < STEPS.length - 1) return setStep(step + 1);
    try {
      const { name, city, shopType, openMinute, closeMinute, weeklyOffDay, withPlans, barbers } = draft;
      await postJson("/api/owner/setup", {
        ...{ name, city, shopType, openMinute, closeMinute, weeklyOffDay, withPlans },
        menu: chosen.map(({ name, category, gender, durationMin, cycleDays, pricePaise }) => ({ name, category, gender, durationMin, cycleDays, pricePaise })),
        barbers: barbers.filter((b) => b.name.trim() !== ""),
        requestKey,
      });
      onDone();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <VStack gap={4} maxWidth={640}>
      <VStack gap={0.5}>
        <Text type="supporting" color="secondary">Step {step + 1} of {STEPS.length}</Text>
        <Heading level={2}>{STEPS[step]}</Heading>
      </VStack>
      {state.isDone && step === 0 && <Banner status="info" title="Your shop is already set up" description="You can go through this again. New prices are saved, missing services and barbers are added, and nothing is removed." />}
      {step === 0 && <ShopStep draft={draft} onChange={change} onType={(shopType) => change({ shopType, menu: menuRows(shopType, state), ...(state.isDone ? {} : { openMinute: SHOP_DEFAULTS[shopType].openMinute, closeMinute: SHOP_DEFAULTS[shopType].closeMinute, barbers: draft.barbers.map((b) => ({ ...b, sharePercent: SHOP_DEFAULTS[shopType].sharePercent })) }) })} />}
      {step === 1 && <PricesStep draft={draft} onChange={change} hasOther={state.menu.some((h) => !draft.menu.some((m) => m.name.toLowerCase() === h.name.toLowerCase()))} />}
      {step === 2 && <TeamStep draft={draft} team={state.team} onChange={change} />}
      {error && <Banner status="error" title={error} />}
      <HStack gap={2} wrap="wrap">
        {step > 0 && <Button label="Back" size="lg" onClick={() => { setError(undefined); setStep(step - 1); }} />}
        <Button label={step < STEPS.length - 1 ? `Next: ${STEPS[step + 1].toLowerCase()}` : "Save and open my shop"} variant="primary" size="lg" clickAction={next} />
      </HStack>
    </VStack>
  );
}

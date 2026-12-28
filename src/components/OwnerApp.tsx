"use client";

import { useState } from "react";
import { Heading, Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/Layout";
import { Tab, TabList } from "@astryxdesign/core/TabList";
import { useLive } from "@/lib/live";
import { DayPanel } from "./day/DayPanel";
import { ImportPanel } from "./import/ImportPanel";
import { DashboardPanel } from "./owner/DashboardPanel";
import { MenuPanel } from "./owner/MenuPanel";
import { MessagesPanel } from "./owner/MessagesPanel";
import { NudgesPanel } from "./owner/NudgesPanel";
import { PlansPanel } from "./owner/PlansPanel";
import { SettingsPanel } from "./owner/SettingsPanel";
import { TeamPanel } from "./owner/TeamPanel";
import { SetupPanel } from "./setup/SetupPanel";

export function OwnerApp() {
  const { data: setup } = useLive<{ isDone: boolean }>("/api/owner/setup", 600_000);
  const [chosen, setTab] = useState<string | null>(null);
  // An empty shop has no numbers to show. It starts with the setup.
  const tab = chosen ?? (setup && !setup.isDone ? "setup" : "dashboard");
  return (
    <VStack gap={5}>
      <VStack gap={0.5}>
        <Heading level={1}>Owner</Heading>
        <Text color="secondary">Chairs, money, and the clients who came back.</Text>
      </VStack>
      <TabList value={tab} onChange={setTab} hasDivider overflow="scroll">
        <Tab value="dashboard" label="Dashboard" />
        <Tab value="day" label="Close day" />
        <Tab value="nudges" label="Rebooking" />
        <Tab value="menu" label="Service menu" />
        <Tab value="team" label="Stylists" />
        <Tab value="plans" label="Packages" />
        <Tab value="messages" label="WhatsApp outbox" />
        <Tab value="import" label="Import clients" />
        <Tab value="setup" label="Shop setup" />
        <Tab value="settings" label="Settings" />
      </TabList>
      {tab === "dashboard" && <DashboardPanel />}
      {tab === "day" && <DayPanel />}
      {tab === "nudges" && <NudgesPanel />}
      {tab === "menu" && <MenuPanel />}
      {tab === "team" && <TeamPanel />}
      {tab === "plans" && <PlansPanel />}
      {tab === "messages" && <MessagesPanel />}
      {tab === "import" && <ImportPanel />}
      {tab === "setup" && <SetupPanel onImport={() => setTab("import")} />}
      {tab === "settings" && <SettingsPanel />}
    </VStack>
  );
}

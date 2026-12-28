"use client";

import { useState } from "react";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { Heading, Text } from "@astryxdesign/core/Text";
import { Layout, LayoutContent, VStack } from "@astryxdesign/core/Layout";
import { NOTICE_TEXT, NOTICE_VERSION } from "@/domain";
import { postJson, useLive } from "@/lib/live";
import { SalonTitle } from "./Brand";

interface Preferences {
  salonName: string;
  isDemo: boolean;
  hasAnswered: boolean;
  serviceUpdates: boolean;
  marketing: boolean;
  isMarketingLocked: boolean;
}

/** The page behind the notice for imported clients. Nothing is ticked for them. */
export function PreferencesView({ token }: { token: string }) {
  const { data, error, refresh } = useLive<Preferences>(`/api/preferences/${token}`, 600_000);
  return (
    <Layout
      height="auto"
      contentWidth={480}
      content={
        <LayoutContent role="main" padding={4}>
          <VStack gap={5}>
            {data && <SalonTitle name={data.salonName} isDemo={data.isDemo} />}
            {error && <Banner status="error" title={error} />}
            {data && <Choice key={`${data.hasAnswered}-${data.serviceUpdates}-${data.marketing}`} token={token} saved={data} onSaved={refresh} />}
          </VStack>
        </LayoutContent>
      }
    />
  );
}

function Choice({ token, saved, onSaved }: { token: string; saved: Preferences; onSaved: () => void }) {
  const [serviceUpdates, setServiceUpdates] = useState(saved.serviceUpdates);
  const [marketing, setMarketing] = useState(saved.marketing);
  const [error, setError] = useState<string>();
  const save = async (answer: { serviceUpdates: boolean; marketing: boolean }) => {
    try {
      await postJson(`/api/preferences/${token}`, answer);
      setError(undefined);
      onSaved();
    } catch (e) {
      setError((e as Error).message);
    }
  };
  return (
    <Card>
      <VStack gap={4}>
        <Heading level={1}>May we message you on WhatsApp?</Heading>
        {saved.hasAnswered && <Banner status="success" title="Your choice is saved" description={saved.serviceUpdates || saved.marketing ? "You can change it here at any time." : "We will not message you."} />}
        {error && <Banner status="error" title={error} />}
        <CheckboxInput label="Yes, about my visits" description="Your place in line, your booking, your bill." value={serviceUpdates} onChange={setServiceUpdates} />
        {saved.isMarketingLocked ? (
          <Text color="secondary">Offers are off. Tell the shop if you want them again.</Text>
        ) : (
          <CheckboxInput label="Yes, reminders and offers" description="At most 2 messages a month." value={marketing} onChange={setMarketing} />
        )}
        <Button label="Save my choice" variant="primary" size="lg" clickAction={() => save({ serviceUpdates, marketing })} />
        <Button label="No messages, please" variant="secondary" size="lg" clickAction={() => save({ serviceUpdates: false, marketing: false })} />
        <Text type="supporting" color="secondary">{NOTICE_TEXT} Notice {NOTICE_VERSION}.</Text>
      </VStack>
    </Card>
  );
}

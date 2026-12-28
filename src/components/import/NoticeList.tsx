"use client";

import { useState } from "react";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Heading, Text } from "@astryxdesign/core/Text";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { formatPhone } from "@/domain";
import { postJson } from "@/lib/live";
import { people, type History } from "./types";

const SHOWN = 10;

/** Ask imported clients whether they want messages. A person presses send in their own WhatsApp, one client at a time. */
export function NoticeList({ history, onOpened }: { history: History; onOpened: () => void }) {
  const [error, setError] = useState<string>();
  const { notices, openedCount } = history;
  if (notices.length === 0 && openedCount === 0) return null;
  const opened = (id: string) => postJson(`/api/owner/clients/${id}/notice`).then(onOpened, (e: Error) => setError(e.message));
  return (
    <VStack gap={3}>
      <Heading level={3}>Ask them if you may message</Heading>
      <Text color="secondary">Clients from an old list get no messages until they say yes. The button opens your own WhatsApp with the text and a link ready. You press send. We cannot see if you did.</Text>
      {error && <Banner status="error" title={error} />}
      {notices.slice(0, SHOWN).map((c) => (
        <HStack key={c.id} hAlign="between" vAlign="center" gap={2}>
          <VStack gap={0}>
            <Text>{c.name}</Text>
            <Text type="supporting" color="secondary">{formatPhone(c.phone)}</Text>
          </VStack>
          <Button label={`Ask ${c.name} on WhatsApp`} size="sm" href={c.link} target="_blank" rel="noopener noreferrer" onClick={() => void opened(c.id)}>Ask on WhatsApp</Button>
        </HStack>
      ))}
      {notices.length > SHOWN && <Text type="supporting" color="secondary">{people(notices.length - SHOWN)} more. They come up as you go.</Text>}
      {openedCount > 0 && <Text type="supporting" color="secondary">{people(openedCount)} opened in WhatsApp, no answer yet.</Text>}
    </VStack>
  );
}

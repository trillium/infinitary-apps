import type { ConnectorServiceView } from "@shared/connector";
import { Screens, type ScreensOptions } from "../devices/screens";
import type { CoreEventSink } from "../events";
import type { CardService } from "../orchestrator/cardService";
import type { ConnectorConsentHandler } from "../orchestrator/crewSupervisorOptions";
import type { CardStore } from "../storage/cardStore";
import { Connector, type ConnectorOptions } from "./connector";

/**
 * The services the captain connected through `infinitary-axi mcp`
 * (docs/connector.md), and the screens they read: which card each window and
 * phone shows in front (docs/screens.md). Settings lists the services, and
 * the connect card's Allow and Not now reach them.
 */
export function startHomeConnector(options: {
  dataDir: string;
  note: ConnectorOptions["host"]["note"];
  cards: Pick<CardService, "past" | "hostCards">;
  cardStore: Pick<CardStore, "closedIds">;
  integrations: { connectorsThrough(read: () => ConnectorServiceView[]): void; changed(): void };
  consent: { setConnectorConsent(handler: ConnectorConsentHandler): void };
  emit: CoreEventSink;
  screens: Omit<ScreensOptions, "send">;
}): { connector: Connector; screens: Screens } {
  const screens = new Screens({
    ...options.screens,
    send: (show) => options.emit("inf:screens:show", show),
  });
  const connector = new Connector({
    dataDir: options.dataDir,
    host: {
      note: options.note,
      closedCards: (limit) =>
        options.cardStore.closedIds(limit).flatMap((id) => options.cards.past(id) ?? []),
      screens,
    },
    raiseCard: (card) => options.cards.hostCards.raiseHostCard(card),
    // i18n-exempt: the reason is kept on the record for the crew, in English
    withdrawCard: (id) => options.cards.hostCards.withdrawHostCard(id, "service removed"),
  });
  options.integrations.connectorsThrough(() => connector.store.views());
  connector.store.onChange(() => options.integrations.changed());
  options.consent.setConnectorConsent({
    allow: (service, answers) => connector.allow(service, answers),
    decline: (service) => connector.decline(service),
  });
  return { connector, screens };
}

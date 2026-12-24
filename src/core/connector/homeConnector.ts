import type { ConnectorServiceView } from "@shared/connector";
import { Screens, type ScreensOptions } from "../devices/screens";
import type { CoreEventSink } from "../events";
import type { CardService } from "../orchestrator/cardService";
import type { ConnectorConsentHandler } from "../orchestrator/crewSupervisorOptions";
import type { SettingsStore } from "../storage/settingsStore";
import { cardHolds, type GateRecord } from "./cardGate";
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
  /** The crew's core as the press's gate reads it, for the marks on a card's buttons. */
  record: GateRecord;
  /** Where the connect cards are drawn. */
  cards: Pick<CardService, "reviseBody"> & {
    hostCards: Pick<CardService["hostCards"], "raiseHostCard" | "withdrawHostCard">;
  };
  activity: NonNullable<ConnectorOptions["activity"]>;
  integrations: { connectorsThrough(read: () => ConnectorServiceView[]): void; changed(): void };
  consent: { setConnectorConsent(handler: ConnectorConsentHandler): void };
  /** Where the captain's switch for admin programs is kept. */
  settings: Pick<SettingsStore, "getAdminProgramsOn" | "setAdminProgramsOn">;
  emit: CoreEventSink;
  /** `ownName` is required here, so `zoom` always has a name for this computer when none was chosen. */
  screens: Omit<ScreensOptions, "send"> & { ownName: string };
  /** The app's own look, which a client's answer page is drawn in. */
  style: () => string;
}): { connector: Connector; screens: Screens } {
  const screens = new Screens({
    ...options.screens,
    send: (show) => options.emit("inf:screens:show", show),
  });
  const connector = new Connector({
    dataDir: options.dataDir,
    host: {
      note: options.note,
      holds: (card) => cardHolds(options.record, card),
      screens,
      home: () => ({
        name: options.screens.homeName?.() ?? options.screens.ownName,
        ownName: options.screens.ownName,
      }),
    },
    raiseCard: (card) => options.cards.hostCards.raiseHostCard(card),
    reviseCard: (id, body) => options.cards.reviseBody(id, body),
    withdrawCard: (id, why) => options.cards.hostCards.withdrawHostCard(id, why),
    activity: options.activity,
    admins: {
      on: () => options.settings.getAdminProgramsOn(),
      turn: (on) => options.settings.setAdminProgramsOn(on),
    },
    style: options.style,
  });
  options.integrations.connectorsThrough(() => connector.store.views());
  // A client's page listens only while a key could open it; a removed or unlimited client ends its key.
  connector.store.onChange(() => {
    options.integrations.changed();
    void connector.answers.sync();
  });
  // A kept key answers again after a restart.
  void connector.answers.sync();
  options.consent.setConnectorConsent({
    allow: (service, answers) => connector.allow(service, answers),
    decline: (service) => connector.decline(service),
  });
  return { connector, screens };
}

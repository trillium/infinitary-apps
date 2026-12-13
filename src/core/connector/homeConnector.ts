import type { ConnectorServiceView } from "@shared/connector";
import { Screens, type ScreensOptions } from "../devices/screens";
import type { CoreEventSink } from "../events";
import type { ConnectorConsentHandler } from "../orchestrator/crewSupervisorOptions";
import { Connector, type ConnectorOptions } from "./connector";
import { ConnectorAnswers } from "./homeAnswers";

/**
 * The services the captain connected through `infinitary-axi mcp`
 * (docs/connector.md), and the screens they read: which card each window and
 * phone shows in front (docs/screens.md). Settings lists the services, and
 * the connect card's Allow and Not now reach them.
 */
export function startHomeConnector(options: {
  dataDir: string;
  note: ConnectorOptions["host"]["note"];
  raiseCard: ConnectorOptions["raiseCard"];
  withdrawCard: ConnectorOptions["withdrawCard"];
  integrations: { connectorsThrough(read: () => ConnectorServiceView[]): void; changed(): void };
  consent: { setConnectorConsent(handler: ConnectorConsentHandler): void };
  emit: CoreEventSink;
  screens: Omit<ScreensOptions, "send">;
  /** The app's own look, which a client's answer page is drawn in. */
  style: () => string;
}): { connector: Connector; screens: Screens; answers: ConnectorAnswers } {
  const screens = new Screens({
    ...options.screens,
    send: (show) => options.emit("inf:screens:show", show),
  });
  const connector = new Connector({
    dataDir: options.dataDir,
    host: { note: options.note, screens },
    raiseCard: options.raiseCard,
    withdrawCard: options.withdrawCard,
  });
  options.integrations.connectorsThrough(() => connector.store.views());
  const answers = new ConnectorAnswers(connector.store, {
    tools: connector.tools,
    style: options.style,
  });
  // A client's page listens only while a key could open it; a removed or unlimited client ends its key.
  connector.store.onChange(() => {
    options.integrations.changed();
    void answers.sync();
  });
  // A kept key answers again after a restart.
  void answers.sync();
  options.consent.setConnectorConsent({
    allow: (service, answers) => connector.allow(service, answers),
    decline: (service) => connector.decline(service),
  });
  return { connector, screens, answers };
}

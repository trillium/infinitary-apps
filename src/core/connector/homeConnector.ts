import type { ConnectorNetworkView, ConnectorServiceView } from "@shared/connector";
import { Screens, type ScreensOptions } from "../devices/screens";
import type { CoreEventSink } from "../events";
import type { ConnectorConsentHandler } from "../orchestrator/crewSupervisorOptions";
import { Connector, type ConnectorOptions } from "./connector";
import { ConnectorNetwork, type ConnectorNetworkOptions } from "./network";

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
  integrations: {
    connectorsThrough(read: () => ConnectorServiceView[]): void;
    connectorNetworkRead: () => { connectorNetwork?: ConnectorNetworkView };
    changed(): void;
  };
  network: ConnectorNetworkOptions;
  consent: { setConnectorConsent(handler: ConnectorConsentHandler): void };
  emit: CoreEventSink;
  screens: Omit<ScreensOptions, "send">;
}): { connector: Connector; connectorNetwork: ConnectorNetwork; screens: Screens } {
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
  connector.store.onChange(() => options.integrations.changed());
  options.consent.setConnectorConsent({
    allow: (service, answers) => connector.allow(service, answers),
    decline: (service) => connector.decline(service),
  });
  const connectorNetwork = new ConnectorNetwork(connector, options.network);
  options.integrations.connectorNetworkRead = () => ({
    connectorNetwork: connectorNetwork.status(),
  });
  void connectorNetwork.apply().then(() => options.integrations.changed());
  return { connector, connectorNetwork, screens };
}

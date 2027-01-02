import type { ConnectorServiceView } from "@shared/connector";
import { Screens, type ScreensOptions } from "../devices/screens";
import type { CoreEventSink } from "../events";
import type { ConnectorConsentHandler } from "../orchestrator/crewSupervisorOptions";
import { cardHolds, type GateRecord } from "./cardGate";
import { Connector, type ConnectorOptions } from "./connector";
import { startToolLayerLoader } from "./fork_toolLayerLoader";
import { TOOL_LAYER_SHARES } from "./fork_toolLayerShares";

/**
 * The services the captain connected through `infinitary-axi mcp`
 * (docs/connector.md), and the screens they read: which card each window and
 * phone shows in front (docs/screens.md). Settings lists the services, and
 * the connect card's Allow and Not now reach them.
 */
export function startHomeConnector(options: {
  dataDir: string;
  note: ConnectorOptions["host"]["note"];
  startTask: NonNullable<ConnectorOptions["host"]["startTask"]>;
  /** Fork: `start_task`'s pin and start (`launchTaskOn`); absent, the tool is refused. */
  launchTask?: ConnectorOptions["host"]["launchTask"];
  /** Fork: `move_task`'s move of a started task (`moveStartedTaskOn`); absent, the tool is refused. */
  moveTask?: ConnectorOptions["host"]["moveTask"];
  /** Fork: `usage_lanes` and a pinned task's lane (`fork_lanes.ts`); absent, neither is answered. */
  lanes?: Pick<ConnectorOptions["host"], "lanes" | "laneOf" | "projectOfRepo">;
  /** The crew's core as the press's gate reads it, for the marks on a card's buttons. */
  record: GateRecord;
  /** Each waiting screen step with the card holding its screen; absent, the connector names none. */
  screenWaits?: ConnectorOptions["host"]["screenWaits"];
  raiseCard: ConnectorOptions["raiseCard"];
  withdrawCard: ConnectorOptions["withdrawCard"];
  activity: NonNullable<ConnectorOptions["activity"]>;
  integrations: { connectorsThrough(read: () => ConnectorServiceView[]): void; changed(): void };
  consent: { setConnectorConsent(handler: ConnectorConsentHandler): void };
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
      startTask: options.startTask,
      ...(options.launchTask ? { launchTask: options.launchTask } : {}),
      ...(options.moveTask ? { moveTask: options.moveTask } : {}),
      ...options.lanes,
      holds: (card) => cardHolds(options.record, card),
      ...(options.screenWaits ? { screenWaits: options.screenWaits } : {}),
      screens,
      home: () => ({
        name: options.screens.homeName?.() ?? options.screens.ownName,
        ownName: options.screens.ownName,
      }),
    },
    raiseCard: options.raiseCard,
    withdrawCard: options.withdrawCard,
    activity: options.activity,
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
  // Fork: a developer's rebuilt tools load into this run (docs/connector.md, "Reloading the tools").
  startToolLayerLoader({
    dataDir: options.dataDir,
    seat: {
      use: (layer) => connector.useToolLayer(layer),
      own: () => connector.useOwnTools(),
      names: () => connector.tools.tools.map((tool) => tool.name),
    },
    shares: TOOL_LAYER_SHARES,
  });
  options.consent.setConnectorConsent({
    allow: (service, answers) => connector.allow(service, answers),
    decline: (service) => connector.decline(service),
  });
  return { connector, screens };
}

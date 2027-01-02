import type { CoreInvokeChannel, InvokeRequest, InvokeResponse } from "@shared/ipc";
import type { CoreServices } from "../coreServices";

type ConnectorHandlers = {
  [C in Extract<CoreInvokeChannel, `inf:connector:${string}`>]: (
    ...args: InvokeRequest<C>
  ) => Promise<InvokeResponse<C>> | InvokeResponse<C>;
};

/**
 * The connector's rows in Settings, its zoom switch and its answer links (docs/connector.md): a
 * change to a connected service pushes the whole Integrations view, so every window draws it.
 */
export function connectorHandlers(services: CoreServices): ConnectorHandlers {
  return {
    "inf:connector:pause": (name, paused) => {
      services.connector.pause(name, paused);
      return services.integrations.changed();
    },
    "inf:connector:allowed": (name, tick) => {
      services.connector.tick(name, tick);
      return services.integrations.changed();
    },
    "inf:connector:remove": (name) => {
      services.connector.remove(name);
      return services.integrations.changed();
    },
    "inf:connector:zoom:get": () => ({ on: services.connector.store.zoomOn() }),
    "inf:connector:zoom:set": (on) => {
      services.connector.store.setZoomOn(on);
      return { on: services.connector.store.zoomOn() };
    },
    "inf:connector:moves:get": () => ({ on: services.connector.store.moveOn() }),
    "inf:connector:moves:set": (on) => {
      services.connector.store.setMoveOn(on);
      return { on: services.connector.store.moveOn() };
    },
    "inf:connector:batch:get": () => ({ on: services.connector.store.batchOn() }),
    "inf:connector:batch:set": (on) => {
      services.connector.store.setBatchOn(on);
      return { on: services.connector.store.batchOn() };
    },
    "inf:connector:usage:get": () => ({ on: services.connector.store.usageOn() }),
    "inf:connector:usage:set": (on) => {
      services.connector.store.setUsageOn(on);
      return { on: services.connector.store.usageOn() };
    },
    "inf:connector:status:get": () => ({ on: services.connector.store.statusOn() }),
    "inf:connector:status:set": (on) => {
      services.connector.store.setStatusOn(on);
      return { on: services.connector.store.statusOn() };
    },
    "inf:connector:account-setup": (op) => services.connector.accountsAsked(op),
    "inf:connector:account-setup:get": () => ({ on: services.connector.store.accountsOn() }),
    "inf:connector:account-setup:set": (on) => {
      services.connector.store.setAccountsOn(on);
      return { on: services.connector.store.accountsOn() };
    },
    "inf:connector:answer-link": async (name, how, base) => ({
      address: await services.connector.answers.link(name, how, base),
    }),
  };
}

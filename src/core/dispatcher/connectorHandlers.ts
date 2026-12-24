import type { CoreInvokeChannel, InvokeRequest, InvokeResponse } from "@shared/ipc";
import type { CoreServices } from "../coreServices";

type ConnectorHandlers = {
  [C in Extract<CoreInvokeChannel, `inf:connector:${string}`>]: (
    ...args: InvokeRequest<C>
  ) => Promise<InvokeResponse<C>> | InvokeResponse<C>;
};

/**
 * The connector's rows in Settings, its zoom and admin programs switches and its answer links
 * (docs/connector.md): a change to a connected service pushes the whole Integrations view, so
 * every window draws it.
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
    "inf:connector:admins:get": () => ({ on: services.connector.adminsOn }),
    "inf:connector:admins:set": (on) => {
      services.connector.turnAdmins(on);
      services.integrations.changed();
      return { on: services.connector.adminsOn };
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
    "inf:connector:batch:get": () => ({ on: services.connector.store.batchOn() }),
    "inf:connector:batch:set": (on) => {
      services.connector.store.setBatchOn(on);
      return { on: services.connector.store.batchOn() };
    },
    "inf:connector:answer-link": async (name, how, base) => ({
      address: await services.connector.answers.link(name, how, base),
    }),
  };
}

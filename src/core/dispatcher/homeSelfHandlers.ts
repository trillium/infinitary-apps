import { homedir } from "node:os";
import {
  type CoreInvokeChannel,
  HOME_CAPABILITIES,
  type InvokeRequest,
  type InvokeResponse,
  PROTOCOL_VERSION,
} from "@shared/ipc";
import { CONTRACT_CHANGES } from "../connection/contractChanges";
import type { HostCapabilities } from "../host";
import { readTrail, withoutHomeFolder } from "../interactionTrail/trailLog";
import type { AppPaths } from "../paths";

type HomeSelfHandlers = {
  [C in Extract<CoreInvokeChannel, "inf:app:healthcheck" | "inf:trail:records">]: (
    ...args: InvokeRequest<C>
  ) => InvokeResponse<C>;
};

/**
 * What a first mate's home says of itself: its version, contract and
 * changes, which a window's interaction trail stamps on each record, and its
 * own side of that trail for a window's export (docs/interaction-trail.md),
 * with this computer's home folder written as `~`.
 */
export function homeSelfHandlers(
  host: Pick<HostCapabilities, "app">,
  paths: Pick<AppPaths, "homeTrailLogPath">,
): HomeSelfHandlers {
  return {
    "inf:app:healthcheck": () => ({
      ok: true as const,
      version: host.app.version,
      platform: host.app.platform,
      protocolVersion: PROTOCOL_VERSION,
      capabilities: [...HOME_CAPABILITIES],
      changes: [...CONTRACT_CHANGES.names],
    }),
    "inf:trail:records": (since) => ({
      records: withoutHomeFolder(readTrail(paths.homeTrailLogPath, since), homedir()),
    }),
  };
}

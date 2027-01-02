import { keepSlowCalls } from "./fork_slowCallLog";
import { slowCallLimit } from "./storage/fork_slowCallLimit";
import type { SettingsStore } from "./storage/settingsStore";
import { startToolActivity } from "./toolActivity/toolActivity";

/**
 * The fork's records of what the app is doing, started with the core and
 * stopped with it: each tool call and command on the live feed while its
 * setting is on (docs/tool-activity.md), and each function that took long to
 * return in the log (docs/fork_slow-calls.md).
 */
export function startForkLogs(
  services: Parameters<typeof startToolActivity>[0] & { settings: Pick<SettingsStore, "prefixed"> },
  dataDir: string,
): () => Promise<void> {
  const stopToolActivity = startToolActivity(services);
  const stopSlowCalls = keepSlowCalls(dataDir, slowCallLimit(services.settings));
  return () => {
    stopToolActivity();
    return stopSlowCalls();
  };
}

import { type SlowCallLimit, setSlowCallLimit } from "@shared/fork_slowCalls";
import type { CoreServices } from "./coreServices";
import { saveSlowCallLimit, slowCallLimit } from "./storage/fork_slowCallLimit";
import { setUpdateKeepsCrew, updateKeepsCrew } from "./storage/fork_updateKeepsCrew";

/**
 * The handlers of the fork's own settings (`forkSettingsChannels`): each
 * reads and writes the settings table and answers a change with the value
 * read back. `plainSettingsChannels` spreads them into its table.
 */
export function forkSettingsHandlers(services: Pick<CoreServices, "settings">) {
  return {
    "inf:settings:saved-token-first:get": () => services.settings.getSavedTokenFirst(),
    "inf:settings:saved-token-first:set": (enabled: boolean) => {
      services.settings.setSavedTokenFirst(enabled);
      return services.settings.getSavedTokenFirst();
    },
    "inf:settings:update-keeps-crew:get": () => updateKeepsCrew(services.settings),
    "inf:settings:update-keeps-crew:set": (enabled: boolean) => {
      setUpdateKeepsCrew(services.settings, enabled);
      return updateKeepsCrew(services.settings);
    },
    "inf:settings:slow-calls:get": () => slowCallLimit(services.settings),
    "inf:settings:slow-calls:set": (limit: SlowCallLimit) => {
      saveSlowCallLimit(services.settings, limit);
      setSlowCallLimit(limit);
      return slowCallLimit(services.settings);
    },
  };
}

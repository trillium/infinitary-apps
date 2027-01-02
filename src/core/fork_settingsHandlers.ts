import type { CoreServices } from "./coreServices";
import { cardMermaid, setCardMermaid } from "./storage/fork_cardMermaid";
import { setUpdateKeepsCrew, updateKeepsCrew } from "./storage/fork_updateKeepsCrew";

/**
 * The handlers of the fork's on/off switches (`forkSettingsChannels`): each
 * reads and writes the settings table alone and answers a change with the
 * value read back. `plainSettingsChannels` spreads them into its table.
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
    "inf:settings:card-mermaid:get": () => cardMermaid(services.settings),
    "inf:settings:card-mermaid:set": (enabled: boolean) => {
      setCardMermaid(services.settings, enabled);
      return cardMermaid(services.settings);
    },
  };
}

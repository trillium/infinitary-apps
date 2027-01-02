import type { CoreServices } from "./coreServices";
import { pagePressesAskDevicesWhen } from "./fork_pagePress";
import { pageApprovals, setPageApprovals } from "./storage/fork_pageApprovals";
import { setUpdateKeepsCrew, updateKeepsCrew } from "./storage/fork_updateKeepsCrew";

/**
 * The handlers of the fork's on/off switches (`forkSettingsChannels`): each
 * reads and writes the settings table alone and answers a change with the
 * value read back. `plainSettingsChannels` spreads them into its table.
 * Building them names the reader a page's press asks (`pagePressAsksDevices`),
 * before the core answers any request, and each read is live.
 */
export function forkSettingsHandlers(services: Pick<CoreServices, "settings">) {
  pagePressesAskDevicesWhen(() => pageApprovals(services.settings));
  return {
    "inf:settings:unattended-page-press:get": () => pageApprovals(services.settings),
    "inf:settings:unattended-page-press:set": (enabled: boolean) => {
      setPageApprovals(services.settings, enabled);
      return pageApprovals(services.settings);
    },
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
  };
}

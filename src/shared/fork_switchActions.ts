import { aboutBuildVersionLines } from "./fork_aboutBuildVersionActions";
import { retiredDirectionWakesLines } from "./fork_retiredDirectionWakesActions";
import { updateKeepsCrewLines } from "./fork_updateKeepsCrewActions";

/**
 * The catalog lines of the fork's on/off switches in Settings → General, in
 * the order the catalog lists them; `ACTIONS` spreads them as one, so
 * upstream's table carries one line for all of them.
 */
export const forkSwitchLines = {
  ...retiredDirectionWakesLines,
  ...updateKeepsCrewLines,
  ...aboutBuildVersionLines,
} as const;

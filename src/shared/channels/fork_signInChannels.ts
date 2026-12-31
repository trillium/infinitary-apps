import { accountModelChannels } from "./fork_accountModels";
import { connectorSwitchChannels } from "./fork_connectorSwitches";

/**
 * Fork: the channels the fork adds beside the sign-in ones, which
 * `signInsChannels` spreads in one line so a new group adds none there: the
 * connector's switches and the account model rules.
 */
export const forkSignInChannels = {
  ...connectorSwitchChannels,
  ...accountModelChannels,
} as const;

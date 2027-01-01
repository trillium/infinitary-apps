import type { ActionException } from "./actionCoverage";
import { CONNECTOR_SWITCH_CHANGES, CONNECTOR_SWITCH_SETTINGS } from "./fork_connectorSwitchPanels";

/**
 * Fork: the fork's action names in the two tables every action name sits in
 * (`PANEL_CHANGES`, `PANEL_SETTINGS`), each spread there in one line so a new
 * name adds none: the connector's switches and the account model rules
 * (docs/fork_account-models.md).
 */

// i18n-exempt: coverage reasons, read by the coverage check and its tests, never shown
const THE_CAPTAINS_OWN: ActionException = [
  "consent",
  "A hard limit on which account runs which model is the captain's to set, by their words to the first mate; never a panel's",
];

export const FORK_PANEL_CHANGES = {
  ...CONNECTOR_SWITCH_CHANGES,
  "allowed-models": THE_CAPTAINS_OWN,
  "model-only-on": THE_CAPTAINS_OWN,
  "model-account-rules": THE_CAPTAINS_OWN,
} as const;

// The read names each account and its login, which a panel's code may not see.
const NAMES = { unreadable: "names" } as const;

export const FORK_PANEL_SETTINGS = {
  ...CONNECTOR_SWITCH_SETTINGS,
  "allowed-models": NAMES,
  "model-only-on": NAMES,
  "model-account-rules": NAMES,
} as const;

import type { ActionException } from "./actionCoverage";
import { CONNECTOR_SWITCH_CHANGES, CONNECTOR_SWITCH_SETTINGS } from "./fork_connectorSwitchPanels";

/**
 * Fork: the fork's action names in the two tables every action name sits in
 * (`PANEL_CHANGES`, `PANEL_SETTINGS`), each spread there in one line so a new
 * name adds none: the connector's switches, the account model rules
 * (docs/fork_account-models.md) and the switch that keeps a conversation
 * across an update (docs/claude-client.md, "A conversation kept across an update").
 */

// i18n-exempt: coverage reasons, read by the coverage check and its tests, never shown
const THE_CAPTAINS_OWN: ActionException = [
  "consent",
  "A hard limit on which account runs which model is the captain's to set, by their words to the first mate; never a panel's",
];

// i18n-exempt: a coverage reason, read by the coverage check and its tests, never shown
const THE_CAPTAINS_SWITCH: ActionException = [
  "ruling",
  "The Update without stopping the crew switch is the captain's own, in Settings → General",
];

// i18n-exempt: a coverage reason, read by the coverage check and its tests, never shown
const THE_CAPTAINS_PAGE_SWITCH: ActionException = [
  "consent",
  "Where the captain is confirmed for a web view page's press is the captain's to set, in Settings → General or by their words to the first mate; never a panel's",
];

export const FORK_PANEL_CHANGES = {
  ...CONNECTOR_SWITCH_CHANGES,
  "allowed-models": THE_CAPTAINS_OWN,
  "model-only-on": THE_CAPTAINS_OWN,
  "model-account-rules": THE_CAPTAINS_OWN,
  "update-keeps-crew": THE_CAPTAINS_SWITCH,
  "unattended-page-press": THE_CAPTAINS_PAGE_SWITCH,
} as const;

// The read names each account and its login, which a panel's code may not see.
const NAMES = { unreadable: "names" } as const;

export const FORK_PANEL_SETTINGS = {
  ...CONNECTOR_SWITCH_SETTINGS,
  "allowed-models": NAMES,
  "model-only-on": NAMES,
  "model-account-rules": NAMES,
  "update-keeps-crew": { unreadable: "home" },
  "unattended-page-press": { unreadable: "home" },
} as const;

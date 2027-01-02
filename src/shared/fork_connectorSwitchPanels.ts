import type { ActionException } from "./actionCoverage";

/**
 * Fork: the connector's switches in the two tables every action name sits in
 * (`PANEL_CHANGES`, `PANEL_SETTINGS`), each spread there in one line so a new
 * switch adds none: zoom, many cards at once, crew and account use, and
 * setting up accounts (docs/helper/fork_account-commands.md).
 */

// i18n-exempt: coverage reasons, read by the coverage check and its tests, never shown
const NEVER_A_PANELS: ActionException = [
  "consent",
  "Answers a consent or runs an act the captain's click or typed words give; never a panel's",
];

export const CONNECTOR_SWITCH_CHANGES = {
  "connector-zoom": NEVER_A_PANELS,
  "connector-moves": NEVER_A_PANELS,
  "connector-batch": NEVER_A_PANELS,
  "connector-usage": NEVER_A_PANELS,
  "connector-status": NEVER_A_PANELS,
  "connector-accounts": NEVER_A_PANELS,
} as const;

const UNREADABLE = { unreadable: "act" } as const;

export const CONNECTOR_SWITCH_SETTINGS = {
  "connector-zoom": UNREADABLE,
  "connector-moves": UNREADABLE,
  "connector-batch": UNREADABLE,
  "connector-usage": UNREADABLE,
  "connector-status": UNREADABLE,
  "connector-accounts": UNREADABLE,
} as const;

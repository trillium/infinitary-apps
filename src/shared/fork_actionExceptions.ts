import type { ActionException } from "./actionCoverage";
import type { CoreInvokeChannel } from "./ipc";

/**
 * Fork: the requests a program the captain runs sends through the command,
 * which stay outside the action catalog. `ACTION_EXCEPTIONS` spreads them in
 * one line, so another adds none there.
 */
// i18n-exempt: coverage reasons, read by the coverage check and its tests, never shown
export const COMMAND_ACTION_EXCEPTIONS = {
  "inf:window:run": [
    "window",
    "Runs one of a screen's window commands for a program the captain runs; a window's own act, never a setting",
  ],
  "inf:command:op": [
    "window",
    "A command a program the captain runs sends from the computer their window controls this one through; it asks the same requests the window does, never a setting of its own",
  ],
  "inf:connector:account-setup": [
    "credential",
    "One ask of an account's setup job, whose start carries a key and whose answer a sign-in's code; the captain's command and a connected program on its account consent ask it, never the first mate (docs/helper/fork_account-commands.md)",
  ],
} as const satisfies Partial<Record<CoreInvokeChannel, ActionException>>;

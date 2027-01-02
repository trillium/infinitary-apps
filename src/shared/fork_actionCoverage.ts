import type { ActionException } from "./actionCoverage";
import type { CoreInvokeChannel } from "./ipc";

/** Why the first mate does not run these requests of the fork's own itself (`ACTION_EXCEPTIONS`). */
export const FORK_ACTION_EXCEPTIONS: Partial<Record<CoreInvokeChannel, ActionException>> = {
  "inf:cards:snooze": [
    "window",
    // i18n-exempt: an inventory reason the channel parity test reads, never shown
    "Captain-only saved card presentation; an agent never snoozes, and the first mate brings a snoozed card back only when asked",
  ],
  "inf:accounts:use-anyway": [
    "consent",
    // i18n-exempt: an inventory reason the channel parity test reads, never shown
    "The captain's own Use anyway on a task record, which passes a rule they set; asked to, the first mate changes the rule itself with account-use-when",
  ],
  "inf:voice-service:set": [
    "consent",
    // i18n-exempt: an inventory reason the channel parity test reads, never shown
    "Sends a call's speech to an address of the person's own, which only they choose",
  ],
};

import type { ActionException } from "./actionCoverage";
import type { CoreInvokeChannel } from "./ipc";

/** Why the first mate does not run these requests of the fork's own itself (`ACTION_EXCEPTIONS`). */
export const FORK_ACTION_EXCEPTIONS: Partial<Record<CoreInvokeChannel, ActionException>> = {
  "inf:cards:snooze": [
    "window",
    // i18n-exempt: an inventory reason the channel parity test reads, never shown
    "Captain-only saved card presentation; an agent never snoozes, and the first mate brings a snoozed card back only when asked",
  ],
  "inf:whole-settings:change": [
    "not-a-setting",
    // i18n-exempt: an inventory reason the channel parity test reads, never shown
    "A paired phone's one row of the settings page: it sends the request of the catalog line or act the row names, which is the setting; the first mate changes that setting through its own line",
  ],
  "inf:voice-service:set": [
    "consent",
    // i18n-exempt: an inventory reason the channel parity test reads, never shown
    "Sends a call's speech to an address of the person's own, which only they choose",
  ],
};

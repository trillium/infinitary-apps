import type { ActionException } from "./actionCoverage";
import type { CoreInvokeChannel, InvokeChannel } from "./ipc";

/** Why the first mate does not run these requests of the fork's own itself (`ACTION_EXCEPTIONS`). */
export const FORK_ACTION_EXCEPTIONS: Partial<Record<CoreInvokeChannel, ActionException>> = {
  "inf:cards:snooze": [
    "window",
    // i18n-exempt: an inventory reason the channel parity test reads, never shown
    "Captain-only saved card presentation; an agent never snoozes, and the first mate brings a snoozed card back only when asked",
  ],
  "inf:voice-service:set": [
    "consent",
    // i18n-exempt: an inventory reason the channel parity test reads, never shown
    "Sends a call's speech to an address of the person's own, which only they choose",
  ],
};

/** Why the first mate does not run these requests, which a window asks its own app (`HOST_ACTION_EXCEPTIONS`). */
export const FORK_HOST_ACTION_EXCEPTIONS: Partial<
  Record<Exclude<InvokeChannel, CoreInvokeChannel>, ActionException>
> = {
  "inf:trail:note": [
    "window",
    // i18n-exempt: an inventory reason the channel parity test reads, never shown
    "A press in this window, or what it led to, written to this computer's interaction trail",
  ],
  "inf:trail:export": [
    "window",
    // i18n-exempt: an inventory reason the channel parity test reads, never shown
    "The interaction trail written to a file in Downloads on the computer the person is at",
  ],
  "inf:window:slow-calls": [
    "window",
    // i18n-exempt: an inventory reason the channel parity test reads, never shown
    "What this window's own functions took, written to its app's log",
  ],
};

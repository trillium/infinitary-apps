import type { PressClass } from "./changePresses";
import type { ViewInvokeChannel } from "./ipc";

/**
 * The fork's own change requests a window draws at the press, spread into
 * `CHANGE_PRESSES` (./changePresses.ts, primitives/predicted-changes.md).
 */
export const FORK_CHANGE_PRESSES = {
  // A snoozed card is put aside until its time (docs/card-threads.md, "Snooze").
  "inf:cards:snooze": { shows: "at-press", press: (card) => ({ kind: "putAside", card }) },
  // i18n-exempt: a closed name for what the press is drawn over, never shown to a person
  "inf:models:simple-only:set": { shows: "at-press", over: "saved view" },
  // i18n-exempt: a closed name for what the press is drawn over, never shown to a person
  "inf:settings:words-act:set": { shows: "at-press", over: "saved view" },
} satisfies { [C in ViewInvokeChannel]?: PressClass<C> };

/**
 * The fork's own change requests whose presses still wait for their answer,
 * read into `NOT_YET_MOVED` (./changePresses.ts,
 * primitives/predicted-changes.md). One leaves this list as it joins
 * `CHANGE_PRESSES`.
 */
export const FORK_NOT_YET_MOVED: readonly ViewInvokeChannel[] = [
  "inf:screens:shown",
  "inf:daily-lock:confirm",
  "inf:daily-lock:set",
  "inf:connector:usage:set",
  "inf:connector:account-setup",
  "inf:connector:account-setup:set",
  "inf:models:use-when",
  "inf:command:op",
  "inf:tool-activity:ran",
  "inf:project-stages:change",
  "inf:settings:project-map:set",
  "inf:secrets:keep-file",
  "inf:settings:hats:set",
  "inf:settings:type-at-cursor:set",
  "inf:settings:cursorless-cheatsheet:set",
  "inf:settings:cursorless-cheatsheet-page:set",
  "inf:settings:cursorless-engine:set",
  "inf:settings:card-button-words:set",
  "inf:settings:line-enders:set",
  "inf:settings:claude-tokens:change",
  "inf:settings:claude-tokens:mint",
  "inf:settings:early-reset:set",
  "inf:settings:retired-direction-wakes:set",
  "inf:settings:saved-token-first:set",
  "inf:settings:tool-activity:set",
  "inf:accounts:use-when",
  "inf:accounts:recommendation-tool",
  "inf:connector:pause",
  "inf:connector:allowed",
  "inf:connector:remove",
  "inf:connector:zoom:set",
  "inf:connector:batch:set",
  "inf:connector:answer-link",
  "inf:log-links:change",
  "inf:integrations:command-crew:set",
  "inf:task:fast-path",
  "inf:voice-service:set",
];

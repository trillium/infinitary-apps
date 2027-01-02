import { z } from "zod";
import type { InvokeChannel } from "./ipc";
import type { ReadEntry } from "./reads";

/**
 * The fork's own reads, spread into the read catalog (`readCatalog` in
 * `src/shared/reads.ts`) by one line, so upstream's file holds no entry of
 * the fork's.
 */

const noArgs = z.strictObject({});

function entry<C extends InvokeChannel, A extends z.ZodType>(
  definition: ReadEntry<C, A>,
): ReadEntry<C, A> {
  return definition;
}

export const forkReads = {
  // The person's own Talon words, from this window's own computer (docs/hats.md,
  // "The cheatsheet"): a host channel, so a window that shows another computer's
  // first mate still reads the file on the computer Talon presses keys on. The
  // window turns the answer into the page's data (`presentCheatsheet`).
  "cursorless.cheatsheet": entry({
    channel: "inf:cursorless:spoken-forms",
    args: noArgs,
    toRequest: () => [],
    // The file changes when Talon reloads its words, with no event the app hears.
    invalidate: {
      pollMs: 5_000,
      sameValue: (current, next) => JSON.stringify(current) === JSON.stringify(next),
    },
    // i18n-exempt: told to a panel's author and the crew, never shown in the window
    description:
      "The Cursorless cheatsheet's data: Cursorless's own spoken forms, or the person's own Talon words read on the window's computer.",
  }),
  // A panel's read of each Claude account's rules (docs/fork_account-models.md,
  // "What a panel reads"). Model rules and their switch announce a change with
  // `inf:models:changed`; a Use when save sends it too (`tellPanelsOfUseWhenSave`).
  "claude.rules": entry({
    channel: "inf:models:rules:panel",
    args: noArgs,
    toRequest: () => [],
    invalidate: {
      pushes: ["inf:models:changed"],
      sameValue: (current, next) => JSON.stringify(current) === JSON.stringify(next),
    },
    // i18n-exempt: told to a panel's author and the crew, never shown in the window
    description:
      "Each Claude account's Use when rule and, while Account model rules is on, its model rules, with the computer its sign-in is on. Read only: never a login email, an account id or a token.",
  }),
} as const;

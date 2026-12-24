import { z } from "zod";
import type { ActionLine } from "./actions";
import { enabledValue } from "./settingValues";

export const wordsActLines = {
  // The captain's words carry their click's authority (primitives/app-actions.md,
  // "Your words"); only their words or screen change it, never a program's.
  "words-act-like-clicks": {
    area: "general",
    tier: "own-words",
    change: "inf:settings:words-act:set",
    current: "inf:settings:words-act:get",
    value: z.strictObject({ enabled: z.boolean() }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "Turn on or off that the captain's own typed or dictated words run the Settings acts their click runs (your words act like your clicks), on the captain's own words only. On by default. Words that came through a connected program never turn it on or off.",
    toRequest: (v) => [v.enabled],
    reverse: (_v, before) =>
      typeof before.enabled === "boolean" ? { enabled: before.enabled } : null,
    readValue: enabledValue,
    // i18n-exempt: activity trail line, fork-only
    done: (v) => `your words ${v.enabled ? "act" : "no longer act"} like your clicks`,
  },
  // Whether each computer's github.com sign-in goes through its own GitHub CLI (`docs/forge.md`).
  "use-github-cli": {
    area: "integrations",
    tier: "own-words",
    change: "inf:settings:github-cli:set",
    current: "inf:settings:github-cli:get",
    value: z.strictObject({ enabled: z.boolean() }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "Turn on or off Use GitHub CLI for GitHub: with it on (the default), each computer's github.com sign-in is replaced, once its own GitHub CLI proves it can read and push, by one that asks that computer's GitHub CLI, so Infinitary makes no further GitHub tokens. Turning it off changes no sign-in.",
    toRequest: (v) => [v.enabled],
    reverse: (_v, before) =>
      typeof before.enabled === "boolean" ? { enabled: before.enabled } : null,
    readValue: enabledValue,
    // i18n-exempt: activity trail line, fork-only
    done: (v) => `GitHub CLI is ${v.enabled ? "used" : "no longer chosen"} for GitHub sign-ins`,
  },
} as const satisfies Record<string, ActionLine>;

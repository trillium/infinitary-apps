import { z } from "zod";
import type { ActionLine } from "./actions";
import { enabledValue } from "./settingValues";

/**
 * The catalog line for the switch in Settings → Intelligence (docs/use-when.md,
 * "Use anyway"). It turns the offer alone: using an account past its rule stays
 * the captain's own press, so no line sets a pass.
 */
export const useAnywayLines = {
  "use-anyway": {
    area: "intelligence",
    tier: "asked",
    change: "inf:accounts:use-anyway-offer:set",
    current: "inf:accounts:use-anyway-offer:get",
    value: z.strictObject({ enabled: z.boolean() }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "Turn on or off Offer Use anyway (Settings, Intelligence), when asked: whether your allowance card and a task that could not start offer the captain one click to use an account that has room but is held by its Use when rule, until its next reset. Off, they still name the rule. It never uses an account past its rule by itself: only the captain's click does. On by default.",
    toRequest: (v) => [v.enabled],
    readValue: enabledValue,
    // i18n-exempt: activity trail line, fork-only
    done: (v) => `${v.enabled ? "offer" : "do not offer"} Use anyway when a rule holds an account`,
  },
} as const satisfies Record<string, ActionLine>;

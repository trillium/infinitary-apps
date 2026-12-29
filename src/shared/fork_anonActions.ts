import { z } from "zod";
import type { ActionLine } from "./actions";
import type { Appearance } from "./preferences";
import { anonModeValue } from "./settingValues";

/** The catalog line for anon mode (docs/fork_anon-mode.md). */
export const anonLines = {
  "anon-mode": {
    fields: ["anonMode"],
    area: "appearance",
    tier: "asked",
    change: "inf:settings:appearance:set",
    current: "inf:settings:appearance:get",
    value: z.strictObject({ on: z.boolean() }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "Anon mode (Settings, Appearance), when asked: on (the default) shows account names, sign-in email addresses, project host logins, people's names and home folder names in this window, its cards and its panels as stand-ins such as Account 1 and •••, so a screenshot can be shared; off shows them as written. It changes only what this window draws, never what is saved, typed or sent.",
    toRequest: (v, current) => [{ ...(current as Appearance), anonMode: v.on }],
    readValue: anonModeValue,
    // i18n-exempt: served to the first mate, a model, never shown
    done: (v) => `anon mode ${v.on ? "on" : "off"}`,
  },
} as const satisfies Record<string, ActionLine>;

import { z } from "zod";
import type { ActionLine } from "./actions";
import type { ProjectCardsSettings } from "./fork_projectCards";

/** The catalog line for the Project cards switch (docs/fork_project-cards.md). */
export const projectCardsLines = {
  "project-cards": {
    area: "general",
    tier: "asked",
    change: "inf:settings:project-cards:set",
    current: "inf:settings:project-cards:get",
    value: z.strictObject({ enabled: z.boolean() }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "Turn the Projects panel and each project's card (Settings, General, Project cards) on or off.",
    toRequest: (v) => [{ enabled: v.enabled as boolean }],
    readValue: (c) => ({ enabled: (c as ProjectCardsSettings).enabled }),
    // i18n-exempt: served to the first mate, a model, never shown
    done: (v) => `Project cards ${v.enabled ? "on" : "off"}`,
  },
} as const satisfies Record<string, ActionLine>;

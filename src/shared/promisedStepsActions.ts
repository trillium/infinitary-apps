import { z } from "zod";
import type { ActionLine } from "./actions";

/** The catalog line for Keep promised steps open (docs/task-capture.md, "Promised steps stay open"). */
export const promisedStepsLines = {
  "keep-promised-steps": {
    area: "intelligence",
    tier: "asked",
    change: "inf:settings:keep-promised-steps:set",
    current: "inf:settings:keep-promised-steps:get",
    value: z.strictObject({ on: z.boolean() }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "Keep promised steps open, when asked: on (the default) files each step you list in owes on a note or thread reply to a captain message as a task assigned to you, which stays open until you close it with evidence or drop it with a reason, and refuses once a note for a message with no work started that leaves owes out; off files nothing and refuses nothing.",
    toRequest: (v) => [v.on],
    readValue: (c) => c as { on: boolean },
    // i18n-exempt: served to the first mate, a model, never shown
    done: (v) => `promised steps ${v.on ? "kept open" : "not filed"}`,
  },
} as const satisfies Record<string, ActionLine>;

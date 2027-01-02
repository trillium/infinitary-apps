import { z } from "zod";
import type { ActionLine } from "./actions";
import { slowCallLimitSchema } from "./fork_slowCallReports";

/** The catalog line for Log slow calls in Settings → General (docs/fork_slow-calls.md). */
export const slowCallLines = {
  "slow-calls": {
    area: "general",
    tier: "asked",
    change: "inf:settings:slow-calls:set",
    current: "inf:settings:slow-calls:get",
    value: z.strictObject({ ms: slowCallLimitSchema }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "Set from how many milliseconds a function's call is written to the log with its name, its file and how long it took to return, when asked: 16 (the default), 50, 100, 250 or 1000, or 0 to log none. The lines are in the Host log on the log page and in logs/slow-calls.log in the data folder.",
    toRequest: (v) => [v.ms],
    readValue: (current) => ({ ms: current as z.infer<typeof slowCallLimitSchema> }),
    // i18n-exempt: activity trail line, fork-only
    done: (v) => (v.ms === 0 ? "log no slow calls" : `log calls that take ${v.ms} ms or longer`),
  },
} as const satisfies Record<string, ActionLine>;

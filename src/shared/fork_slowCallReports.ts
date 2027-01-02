import { z } from "zod";
import { SLOW_CALL_LIMITS, SLOW_CALLS_PER_REPORT } from "./fork_slowCalls";

export const slowCallLimitSchema = z.literal(SLOW_CALL_LIMITS);

const slowCallSchema = z.strictObject({
  at: z.number(),
  name: z.string().max(300),
  file: z.string().max(300),
  kind: z.enum(["ran", "stretch", "waited"]),
  ms: z.number().nonnegative(),
  ownMs: z.number(),
});

/** What a window's page timed, and the limit it goes by (docs/fork_slow-calls.md, "The window"). */
export const slowCallReportSchema = z.strictObject({
  limitMs: slowCallLimitSchema,
  calls: z.array(slowCallSchema).max(SLOW_CALLS_PER_REPORT),
});
export type SlowCallReport = z.infer<typeof slowCallReportSchema>;

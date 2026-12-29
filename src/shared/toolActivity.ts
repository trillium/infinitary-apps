import { z } from "zod";

/**
 * The port the tool-call feed listens on (docs/tool-activity.md), unless the
 * environment names another for a test's own app. Settings names it beside
 * the switch, so it is shared with the window.
 */
export const TOOL_ACTIVITY_PORT = 47625;

/** The most characters of a call's arguments an event keeps. */
export const ARGS_SHOWN = 2_000;
/** The most characters of what a call returned an event keeps. */
export const RETURNED_SHOWN = 4_000;
/** The most characters of a tool's or a program's name an event keeps. */
export const TOOL_NAME_SHOWN = 200;

/**
 * One call another computer ran, as its own feed recorded it there: redacted
 * and cut before it leaves (docs/tool-activity.md, "Calls on other
 * computers"). The home numbers it and names its caller and computer.
 */
export const sentToolCallSchema = z.object({
  at: z.number().nonnegative(),
  kind: z.enum(["tool", "command"]),
  tool: z.string().max(TOOL_NAME_SHOWN),
  ran: z.string().max(ARGS_SHOWN),
  outcome: z.enum(["ok", "error"]),
  durationMs: z.number().nonnegative(),
  args: z.string().max(ARGS_SHOWN),
  argsOmitted: z.number().int().nonnegative(),
  returned: z.string().max(RETURNED_SHOWN),
  returnedOmitted: z.number().int().nonnegative(),
  pictures: z.number().int().nonnegative(),
});
export type SentToolCall = z.infer<typeof sentToolCallSchema>;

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
/** The most calls one request from another computer carries. */
export const SENT_CALLS_MAX = 50;

/**
 * The caller ids of calls no task makes: the first mate's, the person's own at
 * the command door, and the crew's programs there. The page words each one.
 */
export const FIRST_MATE_CALLER = "firstmate";
export const PERSON_CALLER = "you";
export const CREW_CALLER = "crew";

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

/** The calls a computer whose window controls the first mate sends it: the person's, or the crew's programs there. */
export const sentDoorCallsSchema = z.array(
  sentToolCallSchema.extend({ caller: z.enum([PERSON_CALLER, CREW_CALLER]) }),
);

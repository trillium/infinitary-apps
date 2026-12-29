import { z } from "zod";
import { sentToolCallSchema } from "./toolActivity";
import { placedTaskIdSchema } from "./workIdentity";

/**
 * The tool-call feed's work request from a computer that runs work
 * (docs/tool-activity.md, "Calls on other computers"), spread into
 * `workRequests` (`work.ts`).
 */
export const toolActivityWorkRequests = {
  /**
   * One of a task's tool calls or commands that ended there, for the home's
   * feed (`tool-activity-elsewhere.md`): said once while the home is in reach
   * and never again, and kept only while the home's switch is on.
   */
  "inf:work:tool-activity": {
    effect: "change",
    request: z.tuple([z.object({ task: placedTaskIdSchema, call: sentToolCallSchema })]),
    response: z.object({ ok: z.literal(true) }),
  },
} as const;

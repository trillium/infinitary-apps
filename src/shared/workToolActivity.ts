import { z } from "zod";
import { SENT_CALLS_MAX, sentToolCallSchema } from "./toolActivity";
import { placedTaskIdSchema } from "./workIdentity";

/**
 * The tool-call feed's work request from a computer that runs work
 * (docs/tool-activity.md, "Calls on other computers"), spread into
 * `workRequests` (`work.ts`).
 */
export const toolActivityWorkRequests = {
  /**
   * A task's tool calls and commands that ended there, oldest first, for the
   * home's feed (`tool-activity-elsewhere.md`): said once while the home is
   * in reach and never again, and kept only while the home's switch is on.
   */
  "inf:work:tool-activity": {
    effect: "change",
    request: z.tuple([
      z.object({
        task: placedTaskIdSchema,
        calls: z.array(sentToolCallSchema).min(1).max(SENT_CALLS_MAX),
      }),
    ]),
    response: z.object({ ok: z.literal(true) }),
  },
} as const;

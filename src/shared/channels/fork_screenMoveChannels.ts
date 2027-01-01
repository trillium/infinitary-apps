import { z } from "zod";
import { firstmateScrollSchema, firstmateShowSchema, screenRowSchema } from "../fork_screenMoves";
import { windowRunResultSchema, windowScreenSchema } from "../windowRun";
import type { ChannelDeclaration } from "./common";

/**
 * Fork: the first mate's moves on a screen (docs/screens.md, "The first mate
 * moves screens too"). Each is a window run of a `screen.*` command that the
 * home stamps with the first mate's name and runs only while Let programs
 * move what your screens show is on. The list of screens they name sits beside
 * them. `cardChannels` spreads these in one line.
 */
export const screenMoveChannels = {
  // Every screen the first mate keeps and what each shows, for `infinitary-axi screen list`.
  "inf:screens:list": {
    effect: "read",
    surface: "core",
    reach: "views",
    request: z.tuple([]),
    response: z.array(screenRowSchema),
  },
  // Opens a card or a task's record on one screen.
  "inf:screens:show": {
    effect: "change",
    surface: "core",
    reach: "home",
    request: z.tuple([windowScreenSchema, firstmateShowSchema]),
    response: windowRunResultSchema,
  },
  // Scrolls what one screen shows to a point.
  "inf:screens:scroll": {
    effect: "change",
    surface: "core",
    reach: "home",
    request: z.tuple([windowScreenSchema, firstmateScrollSchema]),
    response: windowRunResultSchema,
  },
  // Reads how far down a screen's front card or record is, and its headings on request.
  "inf:screens:place": {
    effect: "read",
    surface: "core",
    reach: "home",
    request: z.tuple([windowScreenSchema, z.boolean().optional()]),
    response: windowRunResultSchema,
  },
} as const satisfies Record<string, ChannelDeclaration>;

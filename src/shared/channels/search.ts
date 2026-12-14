import { z } from "zod";
import { searchAnswerSchema, searchArgsSchema } from "../search";
import type { ChannelDeclaration } from "./common";

/** The one search over cards, tasks and knowledge (docs/search.md). */
export const searchChannels = {
  "inf:search:everything": {
    effect: "read",
    surface: "core",
    reach: "views",
    request: z.tuple([searchArgsSchema]),
    response: searchAnswerSchema,
  },
} as const satisfies Record<string, ChannelDeclaration>;

import { z } from "zod";
import { shellEffectSchema } from "../cards";
import { hostActSchema } from "../fork_hostActs";
import { windowRunResultSchema } from "../windowRun";
import type { ChannelDeclaration } from "./common";

/**
 * Fork: the window open ask's declaration (`inf:window:open`, ./ownWindow.ts).
 * Its words are what a press opens, or none, and then an act of the window's
 * own program for a window that lists `admin-host-acts`
 * (`../fork_hostActs.ts`); an older core sends the first word alone.
 */
export const windowOpenChannel = {
  effect: "change",
  surface: "host",
  request: z.tuple([shellEffectSchema.nullable(), hostActSchema.optional()]),
  response: windowRunResultSchema,
} as const satisfies ChannelDeclaration;

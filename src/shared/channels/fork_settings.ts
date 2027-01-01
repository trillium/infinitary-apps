import { z } from "zod";
import type { ChannelDeclaration } from "./common";

/**
 * The fork's on/off switches the home saves and a window reads and sets,
 * spread into `settingsChannels` so upstream's table carries one line for
 * them. Each is a boolean a window reads, and a change that answers the value
 * the home then holds.
 */
export const forkSettingsChannels = {
  // Whether a saved setup token is tried before the sign-in-once-more card (docs/claude-client.md).
  "inf:settings:saved-token-first:get": {
    effect: "read",
    surface: "core",
    reach: "views",
    request: z.tuple([]),
    response: z.boolean(),
  },
  "inf:settings:saved-token-first:set": {
    effect: "change",
    surface: "core",
    reach: "views",
    request: z.tuple([z.boolean()]),
    response: z.boolean(),
  },
  // Whether a Claude crewmate's conversation is kept across an update (docs/claude-client.md).
  "inf:settings:update-keeps-crew:get": {
    effect: "read",
    surface: "core",
    reach: "views",
    request: z.tuple([]),
    response: z.boolean(),
  },
  "inf:settings:update-keeps-crew:set": {
    effect: "change",
    surface: "core",
    reach: "views",
    request: z.tuple([z.boolean()]),
    response: z.boolean(),
  },
  // Whether About Infinitary shows the build's full version (docs/alpha.md, "Fork versions").
  "inf:settings:about-build-version:get": {
    effect: "read",
    surface: "core",
    reach: "views",
    request: z.tuple([]),
    response: z.boolean(),
  },
  "inf:settings:about-build-version:set": {
    effect: "change",
    surface: "core",
    reach: "views",
    request: z.tuple([z.boolean()]),
    response: z.boolean(),
  },
} as const satisfies Record<string, ChannelDeclaration>;

import { z } from "zod";
import type { ChannelDeclaration } from "./common";

/**
 * The fork's on/off switches the home saves and a window reads and sets,
 * spread into `settingsChannels` so upstream's table carries one line for
 * them. Each is a boolean a window reads, and a change that answers the value
 * the home then holds.
 */
export const forkSettingsChannels = {
  // Whether a web view page's press that needs the person confirmed asks the approving devices (docs/web-view.md).
  "inf:settings:unattended-page-press:get": {
    effect: "read",
    surface: "core",
    reach: "views",
    request: z.tuple([]),
    response: z.boolean(),
  },
  "inf:settings:unattended-page-press:set": {
    effect: "change",
    surface: "core",
    reach: "views",
    request: z.tuple([z.boolean()]),
    response: z.boolean(),
  },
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
} as const satisfies Record<string, ChannelDeclaration>;

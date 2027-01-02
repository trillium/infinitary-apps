/** The fork's own requests a view may ask, as `ipc.test.ts` spells its list out. Only tests read it. */
export const FORK_VOICE_SERVICE_VIEWS = ["inf:voice-service:get", "inf:voice-service:set"] as const;
/**
 * What a window's door sends to the first mate's tool-call feed
 * (docs/tool-activity.md), and what a view's export reads of its interaction
 * trail (docs/interaction-trail.md).
 */
export const FORK_ACTIVITY_VIEWS = [
  "inf:tool-activity:ran",
  "inf:trail:records",
  "inf:usage:now",
] as const;
/** The Cursorless cheatsheet's settings and page address (docs/hats.md, "The cheatsheet"). */
export const FORK_HAT_VIEWS = [
  "inf:settings:cursorless-cheatsheet-page:get",
  "inf:settings:cursorless-cheatsheet-page:set",
  "inf:settings:cursorless-cheatsheet:get",
  "inf:settings:cursorless-cheatsheet:set",
] as const;

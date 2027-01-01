/**
 * The fork's settings requests a paired view may ask, typed here in the order
 * their names sort: `src/shared/ipc.test.ts` spreads each list where it sorts
 * in its own list of every request a view may ask.
 */
export const FORK_VIEW_SETTINGS_ABOUT = [
  "inf:settings:about-build-version:get",
  "inf:settings:about-build-version:set",
] as const;

/** Those between `inf:settings:summary-point:set` and `inf:settings:usage-connection:get`. */
export const FORK_VIEW_SETTINGS_TOOL_TO_UPDATE = [
  "inf:settings:tool-activity:get",
  "inf:settings:tool-activity:set",
  "inf:settings:type-at-cursor:get",
  "inf:settings:type-at-cursor:set",
  "inf:settings:update-keeps-crew:get",
  "inf:settings:update-keeps-crew:set",
] as const;

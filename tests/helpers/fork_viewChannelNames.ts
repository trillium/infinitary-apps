/**
 * The fork's settings requests a paired view may ask whose names sort between
 * `inf:settings:tool-activity:set` and `inf:settings:usage-connection:get`,
 * typed here in that order: `src/shared/ipc.test.ts` spreads them where they
 * sort in its list of every request a view may ask.
 */
export const FORK_VIEW_SETTINGS_TYPE_TO_UPDATE = [
  "inf:settings:type-at-cursor:get",
  "inf:settings:type-at-cursor:set",
  "inf:settings:unattended-page-press:get",
  "inf:settings:unattended-page-press:set",
  "inf:settings:update-keeps-crew:get",
  "inf:settings:update-keeps-crew:set",
] as const;

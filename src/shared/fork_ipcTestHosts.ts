/**
 * Fork: requests `ipc.test.ts` spreads into its lists in one line each, in the
 * order those lists sort them. Only tests read it.
 */

/** The interaction trail a window writes, and its export (docs/interaction-trail.md). */
export const FORK_TRAIL_HOSTS = ["inf:trail:export", "inf:trail:note"] as const;

/** This computer's web view switch and its links (docs/web-view.md, "The setting"). */
export const FORK_WEB_VIEW_HOSTS = [
  "inf:webview:keyless:set",
  "inf:webview:reach",
  "inf:webview:set",
  "inf:webview:state",
] as const;

/** From how long a function's call is logged, which a paired view reads and sets (docs/fork_slow-calls.md). */
export const FORK_SLOW_CALL_VIEWS = [
  "inf:settings:slow-calls:get",
  "inf:settings:slow-calls:set",
] as const;

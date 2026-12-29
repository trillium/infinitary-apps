import type { WindowRunAnswer, WindowRunAsk } from "@shared/windowRun";

/** Answers a window command for a web view page, or the one used last, in the process that serves the web view. */
export type PageRuns = (ask: WindowRunAsk) => Promise<WindowRunAnswer>;

let serving: PageRuns | null = null;

/**
 * Names who answers a run for a web view page (docs/screens.md, "A run on a screen"). The web
 * view's process registers it as the web view starts: a first mate that runs in the background
 * beside its window serves the pages itself, and the window beside it holds none, so a run for a
 * page asked of that window would always find no page.
 */
export function servePageRuns(runs: PageRuns | null): void {
  serving = runs;
}

/** The handler of the process that serves the web view, or null where this process serves none. */
export function pageRunsHere(): PageRuns | null {
  return serving;
}

import type { RunPage } from "./windowRuns";

const pages = new Map<string, RunPage>();

/**
 * The page of each window that reported a screen id, so a window command asked
 * of one window by its id reaches that window alone (`WindowRuns`; docs/screens.md,
 * "A run on a screen"). A window reports through `WindowScreens`, which keeps this
 * current: set at each report, dropped at its goodbye and when its page goes.
 */
export const windowPages = {
  set(screen: string, page: RunPage): void {
    pages.set(screen, page);
  },
  /** Drops the screen, but not one a newer page of the same id has taken over. */
  drop(screen: string, page: RunPage | undefined): void {
    if (page === undefined || pages.get(screen) === page) pages.delete(screen);
  },
  get(screen: string): RunPage | undefined {
    return pages.get(screen);
  },
};

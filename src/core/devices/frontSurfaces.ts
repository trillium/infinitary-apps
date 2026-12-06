import type { FrontReport } from "@shared/viewFront";
import { askingView } from "../askedFromAView";
import type { BrowserViewer } from "../browser/browserViews";

/** The key of this computer's own windows and card panel, which ask with no device. */
export const HOME_SURFACE = "home";

/** One surface's newest report, with when what it shows last changed. */
export type FrontRow = {
  /** A paired device's id, or `HOME_SURFACE`. */
  surface: string;
  report: FrontReport;
  /** When what it shows, whether it is in front or whether someone is there last changed. */
  since: number;
  /** The `FrontSurfaces.change()` number this row last changed at. */
  change: number;
};

/**
 * What each surface shows the captain right now (docs/devices.md, "What is in
 * front of the captain"): the newest `inf:view:front` report per surface, in
 * memory only, never saved. It is the one writer. Each window's or
 * connection's own report is kept with it and forgotten when it goes, as
 * `SomeoneHere` does, so a row never outlives the windows that said it; a
 * surface's row also goes when that surface disconnects.
 */
export class FrontSurfaces {
  private readonly rows = new Map<string, FrontRow>();
  /** Each surface's live windows' newest words; the row is the one in front, else the newest. */
  private readonly words = new Map<
    string,
    Map<unknown, { report: FrontReport; seq: number; viewer?: BrowserViewer }>
  >();
  private readonly heard = new Set<BrowserViewer>();
  private changes = 0;
  private seq = 0;

  constructor(private readonly options: { now: () => number }) {}

  /**
   * Keeps one window's report for its surface; false when the surface's row
   * changed nothing. A repeated report moves no number, and a touch alone
   * moves the change number but not `since`. A window that is not the one in
   * front says it is not in front without taking the front from the window
   * that is. A report's own `source` tells windows apart, which windows sharing one connection need.
   */
  report(surface: string, report: FrontReport, viewer?: BrowserViewer): boolean {
    const mine = this.words.get(surface) ?? new Map();
    this.words.set(surface, mine);
    if (report.gone) {
      mine.delete(report.source ?? viewer ?? surface);
      return this.settle(surface);
    }
    this.seq += 1;
    // Windows on one connection (the local door's) share its viewer, so each is told apart by
    // its own source; the viewer only says when they all go.
    mine.set(report.source ?? viewer ?? surface, { report, seq: this.seq, viewer });
    if (viewer && !this.heard.has(viewer)) {
      this.heard.add(viewer);
      viewer.onGone(() => {
        this.heard.delete(viewer);
        for (const [name, windows] of this.words) {
          let forgot = false;
          for (const [key, word] of windows)
            if (word.viewer === viewer) forgot = windows.delete(key) || forgot;
          if (forgot) this.settle(name);
        }
      });
    }
    return this.settle(surface);
  }

  /** Keeps the report of the surface whose request is running: the paired device asking, or this computer. */
  reportAsker(report: FrontReport, viewer?: BrowserViewer): boolean {
    return this.report(askingView() ?? HOME_SURFACE, report, viewer);
  }

  /** The surface disconnected; false when it had no row. */
  drop(surface: string): boolean {
    this.words.delete(surface);
    return this.settle(surface);
  }

  /** Every surface's row, oldest change first. */
  all(): FrontRow[] {
    return [...this.rows.values()].sort((a, b) => a.change - b.change);
  }

  /** The number of the newest change, which a reader waits past. */
  change(): number {
    return this.changes;
  }

  /** Makes the surface's row what its live windows say now; false when that moved nothing. */
  private settle(surface: string): boolean {
    const windows = [...(this.words.get(surface)?.values() ?? [])];
    if (windows.length === 0) {
      this.words.delete(surface);
      if (!this.rows.delete(surface)) return false;
      this.changes += 1;
      return true;
    }
    const newest = (list: typeof windows) => list.reduce((a, b) => (b.seq > a.seq ? b : a));
    const report = newest(
      windows.some((w) => w.report.inFront) ? windows.filter((w) => w.report.inFront) : windows,
    ).report;
    const row = this.rows.get(surface);
    if (row && sameReport(row.report, report)) return false;
    const shown =
      !row ||
      row.report.inFront !== report.inFront ||
      row.report.here !== report.here ||
      row.report.via !== report.via ||
      JSON.stringify(row.report.shows) !== JSON.stringify(report.shows);
    this.changes += 1;
    this.rows.set(surface, {
      surface,
      report,
      since: shown || !row ? this.options.now() : row.since,
      change: this.changes,
    });
    return true;
  }
}

function sameReport(a: FrontReport, b: FrontReport): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

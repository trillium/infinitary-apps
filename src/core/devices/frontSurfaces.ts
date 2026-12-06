import type { FrontReport } from "@shared/viewFront";
import { askingView } from "../askedFromAView";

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
 * memory only, never saved. It is the one writer; a surface's row goes when
 * that surface disconnects, so a row never outlives its connection.
 */
export class FrontSurfaces {
  private readonly rows = new Map<string, FrontRow>();
  private changes = 0;

  constructor(private readonly options: { now: () => number }) {}

  /**
   * Keeps one surface's report; false when it changed nothing. A repeated
   * report moves no number, and a touch alone moves the change number but
   * not `since`. A window that is not the one in front says it is not in
   * front without taking the front from the window that is.
   */
  report(surface: string, report: FrontReport): boolean {
    const row = this.rows.get(surface);
    if (
      row &&
      report.inFront === false &&
      row.report.inFront &&
      row.report.source !== undefined &&
      report.source !== row.report.source
    )
      return false;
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

  /** Keeps the report of the surface whose request is running: the paired device asking, or this computer. */
  reportAsker(report: FrontReport): boolean {
    return this.report(askingView() ?? HOME_SURFACE, report);
  }

  /** The surface disconnected; false when it had no row. */
  drop(surface: string): boolean {
    if (!this.rows.delete(surface)) return false;
    this.changes += 1;
    return true;
  }

  /** Every surface's row, oldest change first. */
  all(): FrontRow[] {
    return [...this.rows.values()].sort((a, b) => a.change - b.change);
  }

  /** The number of the newest change, which a reader waits past. */
  change(): number {
    return this.changes;
  }
}

function sameReport(a: FrontReport, b: FrontReport): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

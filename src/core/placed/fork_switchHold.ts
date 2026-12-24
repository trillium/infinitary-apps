import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { processAlive } from "../helper/lock";

/** Written by `scripts/app-switch.sh` beside a line's saved holds: start no new run until the switch is over. */
export const SWITCH_ASK_FILE = "app-switch-ask.json";
/** This line's answer to it: the ask's own line, then the group leader of each run that only waits. */
export const SWITCH_ANSWER_FILE = "app-switch-answer";

/** The switch's process, and the epoch second its ask ends on its own. */
const askSchema = z.object({ pid: z.number().int().positive(), until: z.number().positive() });

// i18n-exempt: a journal line for reading later, never shown in the window
export const SWITCH_WHY =
  "an app switch waits for the running runs to end, so the line starts no new run";

/** What a waiting wrapper prints while the line starts nothing for a switch. */
export function loadSwitchWords(): string {
  // i18n-exempt: a command answer served to a model in English
  return "Infinitary on this computer is about to switch to another build and waits for the running runs to end, so its line starts no new run for now, whatever room there is. This run keeps its place. If the switch comes first, Infinitary restarts, which ends this command: run it again with the same processors and memory, and it rejoins where it was.";
}

/**
 * The line's side of an app switch that waits for load runs to end
 * (docs/heavy-runs.md, "An app switch"). Crew runs overlap, so without it a
 * switch may never see a moment with none. Files carry it, since the script
 * runs outside the app and holds no key to it.
 */
export class SwitchHold {
  constructor(
    private readonly folder: string,
    private readonly wallNow: () => number,
  ) {}

  /** Read on every pass: once the ask's file is in place, no later pass starts a run. */
  on(): boolean {
    return this.ask() !== undefined;
  }

  /**
   * Names the runs that only wait, so the switch need not wait for them: none
   * of them can start while the ask stands. Called after a pass saved its
   * admissions, so a run it started is never named.
   */
  answer(held: readonly { state: string; pid: number }[]): void {
    const ask = this.ask();
    if (ask === undefined) return;
    const waiting = held.filter((run) => run.state === "waiting").map((run) => run.pid);
    const text = `${[ask, ...waiting].join("\n")}\n`;
    const file = join(this.folder, SWITCH_ANSWER_FILE);
    if (this.read(file) === text) return;
    try {
      writeFileSync(`${file}.new`, text, { mode: 0o600 });
      renameSync(`${file}.new`, file);
    } catch (error) {
      // An unanswered switch counts every waiting run as busy, so it only waits longer.
      console.warn(`[load-line] could not answer the app switch: ${String(error)}`);
    }
  }

  /** The ask's own text while it stands: a switch killed outright leaves its file behind. */
  private ask(): string | undefined {
    const text = this.read(join(this.folder, SWITCH_ASK_FILE))?.trim();
    if (!text) return undefined;
    try {
      const { pid, until } = askSchema.parse(JSON.parse(text));
      return until * 1000 > this.wallNow() && processAlive(pid) ? text : undefined;
    } catch {
      // A file that is no ask holds nothing back.
      return undefined;
    }
  }

  private read(file: string): string | undefined {
    try {
      return readFileSync(file, "utf8");
    } catch {
      return undefined;
    }
  }
}

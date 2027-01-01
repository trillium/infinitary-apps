import { readFile, rename, writeFile } from "node:fs/promises";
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
  private ask: { text: string; pid: number; until: number } | undefined;
  private begun = 0;
  private newest = 0;
  private looking = false;
  private given = "";
  private written = "";
  private writing = false;

  /** `changed` is told when a read finds another ask than the one before, or none. */
  constructor(
    private readonly folder: string,
    private readonly wallNow: () => number,
    private readonly changed: () => void,
    private readonly readAsk = () => readFile(join(folder, SWITCH_ASK_FILE), "utf8"),
  ) {}

  /** Whether the ask last read stands: a switch killed outright leaves its file behind. */
  on(): boolean {
    return (
      this.ask !== undefined && this.ask.until * 1000 > this.wallNow() && processAlive(this.ask.pid)
    );
  }

  /**
   * Resolves once `on` knows every ask in place before this call. The channel waits for it before
   * each claim, since a switch that saw no run may be stopping the app by then.
   */
  async read(): Promise<void> {
    const turn = ++this.begun;
    const text = await this.readAsk().catch(() => "");
    // Reads may end out of order, and an earlier one may have missed the ask a later one found.
    if (turn < this.newest) return;
    this.newest = turn;
    const before = this.ask?.text;
    this.ask = askOf(text.trim());
    if (this.ask?.text !== before) this.changed();
  }

  /** A pass's read, which the pass does not wait for; one at a time, so a slow disk gathers none. */
  look(): void {
    if (this.looking) return;
    this.looking = true;
    void this.read().finally(() => {
      this.looking = false;
    });
  }

  /**
   * Names the runs that only wait, so the switch need not wait for them: none
   * of them can start while the ask stands. Called after a pass's own
   * admissions, so a run it started is never named.
   */
  answer(held: readonly { state: string; pid: number }[]): void {
    if (!this.ask || !this.on()) return;
    const waiting = held.filter((run) => run.state === "waiting").map((run) => run.pid);
    this.given = `${[this.ask.text, ...waiting].join("\n")}\n`;
    if (!this.writing) void this.write();
  }

  /** One write at a time, each of the newest answer, so an older one never lands last. */
  private async write(): Promise<void> {
    const file = join(this.folder, SWITCH_ANSWER_FILE);
    this.writing = true;
    try {
      while (this.written !== this.given) {
        const text = this.given;
        await writeFile(`${file}.new`, text, { mode: 0o600 });
        await rename(`${file}.new`, file);
        this.written = text;
      }
    } catch (error) {
      // An unanswered switch counts every waiting run as busy, so it only waits longer.
      console.warn(`[load-line] could not answer the app switch: ${String(error)}`);
    }
    this.writing = false;
  }
}

/** A file that is no ask holds nothing back. */
function askOf(text: string): { text: string; pid: number; until: number } | undefined {
  try {
    return { text, ...askSchema.parse(JSON.parse(text)) };
  } catch {
    return undefined;
  }
}

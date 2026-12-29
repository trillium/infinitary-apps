import { rmSync } from "node:fs";
import { rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { TalonState } from "@shared/cardButtonWords";
import type { WebContents } from "electron";
import { CommandServerIo } from "./commandServerIo";

/** `talon/infinitary_card_words.py` reads the file by this name. */
export const TALON_STATE_FILE = "talon-state.json";

const files = new WeakMap<WebContents, TalonStateFile>();

/**
 * One window's `talon-state.json` in the Talon door's folder
 * (docs/talon-door.md, "Saying a button's label"): there only while the door
 * is open, for this user alone, and replaced whole so Talon never reads half of it.
 */
export class TalonStateFile {
  private readonly path: string;
  private on = false;
  private closed = false;
  private state: TalonState | null = null;
  private line: Promise<void> = Promise.resolve();

  constructor(
    contents: WebContents,
    private readonly dir: string,
  ) {
    this.path = join(dir, TALON_STATE_FILE);
    files.set(contents, this);
    // Two builds of the app share the folder, so the window the person turns to says its own again.
    contents.on("focus", () => this.write());
  }

  setOn(on: boolean): void {
    this.on = on;
    this.write();
  }

  report(state: TalonState): void {
    this.state = state;
    this.write();
  }

  /** Removed at once: nothing waits for a promise while the app quits. */
  close(): void {
    this.closed = true;
    rmSync(this.path, { force: true });
  }

  private write(): void {
    this.line = this.line
      .then(async () => {
        if (this.closed) return;
        if (!this.on) {
          rmSync(this.path, { force: true });
          return;
        }
        if (!this.state) return;
        // The folder is checked as the user's own before anything is written in it.
        await new CommandServerIo(this.dir).initialize();
        const next = `${this.path}.${process.pid}`;
        await writeFile(next, `${JSON.stringify(this.state)}\n`, { mode: 0o600 });
        if (this.closed) rmSync(next, { force: true });
        else await rename(next, this.path);
      })
      .catch((error: unknown) => {
        console.warn("talon state", error instanceof Error ? error.message : error);
      });
  }
}

export function reportTalonState(contents: WebContents, state: TalonState): void {
  files.get(contents)?.report(state);
}

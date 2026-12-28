import { readdirSync, rmSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { openDatabase } from "../src/core/storage/db";
import { SettingsStore } from "../src/core/storage/settingsStore";
import { seedAnonOff } from "./e2e/fork_anonOff";
import { scratchDir } from "./helpers/scratchDirs";

const homes: string[] = [];

function freshHome() {
  const dir = scratchDir("infinitary-anon-off-");
  homes.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of homes.splice(0)) rmSync(dir, { recursive: true, force: true });
});

// Anon mode ships on, and a journey reads the names it seeded, so its launch
// saves the row off (tests/e2e/fork_anonOff.ts).
describe("the launcher's anon-off seed", () => {
  // A journey counts the task board's rows, and the app's own settings
  // request files a finished task for the captain's change (task-board.spec.ts).
  it("saves anon mode off in a fresh home and files no task", () => {
    const home = freshHome();

    expect(seedAnonOff(home)).toBe("seeded");

    const db = openDatabase(home);
    try {
      expect(new SettingsStore(db).getAppearance().anonMode).toBe(false);
      expect((db.prepare("SELECT COUNT(*) AS n FROM tasks").get() as { n: number }).n).toBe(0);
    } finally {
      db.close();
    }
  });

  it("reads a home that holds the row without opening it for writing, as a running first mate holds it", () => {
    const home = freshHome();
    const db = openDatabase(home);
    new SettingsStore(db).setAnonMode(false);
    db.close();
    const before = readdirSync(home).sort();
    const opened = vi.fn(openDatabase);

    expect(seedAnonOff(home, opened)).toBe("kept");
    expect(opened).not.toHaveBeenCalled();
    expect(readdirSync(home).sort()).toEqual(before);
  });

  it("leaves a home seeded at an older schema unopened", () => {
    const home = freshHome();
    openDatabase(home, 1).close();

    expect(seedAnonOff(home)).toBe("ask");
  });
});

import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readStandIns } from "../src/core/standIns";
import { openDatabase } from "../src/core/storage/db";
import { SettingsStore } from "../src/core/storage/settingsStore";
import { DEFAULT_HATS } from "../src/shared/hats";
import { PHONE_PUSH_RELAY } from "../src/shared/phonePush";
import { seedHatsOff } from "./e2e/hatsOff";
import { builtAppDir, hermeticEnv } from "./e2e/launch";
import { scratchDir } from "./helpers/scratchDirs";

const temporaryDirs: string[] = [];

function temporaryCheckout() {
  const dir = scratchDir("infinitary-e2e-launch-");
  temporaryDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of temporaryDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("e2e Electron launch guard", () => {
  it("refuses an unbuilt worktree before Electron can show its missing-app dialog", () => {
    const worktree = temporaryCheckout();

    expect(() => builtAppDir(worktree)).toThrow(/E2E requires a built Electron app/);
    expect(() => builtAppDir(worktree)).toThrow(/pnpm test:e2e/);
  });

  it("accepts a checkout with electron-vite's main output", () => {
    const worktree = temporaryCheckout();
    const main = join(worktree, "out", "main");
    mkdirSync(main, { recursive: true });
    writeFileSync(join(main, "index.js"), "// built main entry");

    expect(builtAppDir(worktree)).toBe(worktree);
  });

  it("makes the e2e command build before starting Playwright", () => {
    const packageJson = JSON.parse(readFileSync(join(__dirname, "..", "package.json"), "utf8")) as {
      scripts: Record<string, string>;
    };

    expect(packageJson.scripts["test:e2e"]).toMatch(/^pnpm build && playwright test$/);
  });
});

/**
 * The hermetic launch's rule that no journey sends a copied phone push to a
 * real service (docs/e2e-contracts.md, INF-9451): without an explicit
 * stand-in, phone pushes go to a loopback port nothing listens on (9,
 * discard). Every other address is held closed by the network fence
 * (tests/helpers/networkFence.test.ts).
 */
describe("the hermetic environment", () => {
  it("sends phone pushes to the dead loopback relay instead of Infinitary's relay", () => {
    const dir = temporaryCheckout();
    const env = hermeticEnv({ userDataDir: dir, homeDir: dir, loopbackPort: "40123" });

    const asked = readStandIns(false, env).pushRelayUrl ?? PHONE_PUSH_RELAY;

    expect(asked).toBe("http://127.0.0.1:9/v1/push");
  });
});

describe("the launcher's hats-off seed", () => {
  // A journey counts the task board's rows, and the app's own settings request
  // files a finished task for the captain's change (task-board.spec.ts).
  it("saves the row off in a fresh home and files no task", () => {
    const home = temporaryCheckout();

    expect(seedHatsOff(home)).toBe("seeded");

    const db = openDatabase(home);
    try {
      expect(new SettingsStore(db).getHats().enabled).toBe(false);
      expect((db.prepare("SELECT COUNT(*) AS n FROM tasks").get() as { n: number }).n).toBe(0);
    } finally {
      db.close();
    }
  });

  it("keeps a row the journey saved", () => {
    const home = temporaryCheckout();
    const db = openDatabase(home);
    new SettingsStore(db).setHats({ ...DEFAULT_HATS, enabled: true });
    db.close();

    expect(seedHatsOff(home)).toBe("kept");

    const again = openDatabase(home);
    try {
      expect(new SettingsStore(again).getHats().enabled).toBe(true);
    } finally {
      again.close();
    }
  });

  it("reads a saved row without opening the folder for writing, as a running first mate holds it", () => {
    const home = temporaryCheckout();
    const db = openDatabase(home);
    new SettingsStore(db).setHats({ ...DEFAULT_HATS, enabled: false });
    db.close();
    const opened = vi.fn(openDatabase);

    expect(seedHatsOff(home, opened)).toBe("kept");
    expect(opened).not.toHaveBeenCalled();
  });

  it("leaves no file beside a database it only reads", () => {
    const home = temporaryCheckout();
    const db = openDatabase(home);
    new SettingsStore(db).setHats({ ...DEFAULT_HATS, enabled: false });
    db.close();
    const before = readdirSync(home).sort();

    expect(seedHatsOff(home)).toBe("kept");

    expect(readdirSync(home).sort()).toEqual(before);
  });

  it("leaves a home seeded at an older schema unopened", () => {
    const home = temporaryCheckout();
    openDatabase(home, 1).close();

    expect(seedHatsOff(home)).toBe("ask");
  });
});

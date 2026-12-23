import type { ChildProcess } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readStandIns } from "../src/core/standIns";
import { openDatabase } from "../src/core/storage/db";
import { SettingsStore } from "../src/core/storage/settingsStore";
import { DEFAULT_HATS } from "../src/shared/hats";
import { PHONE_PUSH_RELAY } from "../src/shared/phonePush";
import { taskKeyNamesValue } from "../src/shared/settingValues";
import { seedHatsOff, seedTaskKeyNamesOff } from "./e2e/hatsOff";
import { builtAppDir, finishAfterExit, hermeticEnv } from "./e2e/launch";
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

/**
 * INF-19637, from INF-19035's finding: on a Mac a program the app leaves
 * running keeps the app's crash handler alive, which holds the app's pipes
 * and so Playwright's close; the harness then waited two seconds of load time,
 * about seven on a busy Mac. The pipes here are in-memory streams nothing
 * ends, and Playwright's close finishes once every one of them has closed, as
 * a process's `close` event does.
 */
describe("closing an app whose pipes another process still holds", () => {
  const LOAD_CLOCK = Symbol.for("infinitary.loadClock");
  const scope = globalThis as { [LOAD_CLOCK]?: unknown };

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    delete scope[LOAD_CLOCK];
  });

  /** The ended app, its pipes still held, and the close that waits for them. */
  function endedApp() {
    const stdout = new PassThrough();
    const stdio = [new PassThrough(), stdout, new PassThrough()];
    const closed = Promise.all(stdio.map((pipe) => once(pipe, "close"))).then(() => undefined);
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    return { child: { stdio } as unknown as ChildProcess, stdout, closed };
  }

  it("lets go of them on a Mac after a quarter of a second, however little load time passed", async () => {
    const { child, stdout, closed } = endedApp();
    // A Mac too busy to give the harness any load time: this clock's timers never fire.
    scope[LOAD_CLOCK] = {
      now: () => 0,
      timer: () => {
        const stopped = { cancel: () => {}, unref: () => stopped };
        return stopped;
      },
    };

    const finished = finishAfterExit(child, closed, "darwin");
    await vi.advanceTimersByTimeAsync(249);
    expect(stdout.destroyed).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(stdout.destroyed).toBe(true);
    // Its wait past the pipes never times out here, so it ends only because the close did.
    await finished;
  });

  it("keeps the two seconds on Linux, where the debugging connection is held too", async () => {
    const { child, stdout, closed } = endedApp();

    const finished = finishAfterExit(child, closed, "linux");
    await vi.advanceTimersByTimeAsync(1_999);
    expect(stdout.destroyed).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(stdout.destroyed).toBe(true);
    await finished;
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

// Write task keys with project names ships on, and journeys read and press
// keys by their short codes, so a launch saves it off as it does the hats.
describe("the launcher's task key names seed", () => {
  it("saves names off in a fresh home beside the hats and files no task", () => {
    const home = temporaryCheckout();

    expect(seedHatsOff(home)).toBe("seeded");
    expect(seedTaskKeyNamesOff(home)).toBe("seeded");

    const db = openDatabase(home);
    try {
      const settings = new SettingsStore(db);
      expect(taskKeyNamesValue(settings.getAppearance())).toEqual({ on: false });
      expect(settings.getHats().enabled).toBe(false);
      expect((db.prepare("SELECT COUNT(*) AS n FROM tasks").get() as { n: number }).n).toBe(0);
    } finally {
      db.close();
    }
  });

  it("keeps names a journey saved on", () => {
    const home = temporaryCheckout();
    const db = openDatabase(home);
    const settings = new SettingsStore(db);
    settings.setAppearance({ ...settings.getAppearance(), taskKeyNames: true });
    db.close();

    expect(seedTaskKeyNamesOff(home)).toBe("kept");

    const again = openDatabase(home);
    try {
      expect(taskKeyNamesValue(new SettingsStore(again).getAppearance())).toEqual({ on: true });
    } finally {
      again.close();
    }
  });
});

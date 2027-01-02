import { writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  type CDPSession,
  type ElectronApplication,
  expect,
  type Page,
  test,
} from "@playwright/test";
import { CardStore } from "../../src/core/storage/cardStore";
import { openDatabase } from "../../src/core/storage/db";
import { seedTask } from "../../src/core/tasks/seedTask";
import { TaskService } from "../../src/core/tasks/taskService";
import { seedProject } from "../../src/core/workspace/seedProject";
import { scratchDir } from "../helpers/scratchDirs";
import { prose } from "./captainSizedRecord";
import { cardsArrived, pressInOpenSearch } from "./cardArrival";
import { launchApp } from "./launch";
import { readInMain } from "./mainProcess";
import { graded, PERF_TAG } from "./perf";
import { commandSearch, pressWindowKey, typeInto, untilFocused } from "./windowKeys";

/**
 * How fast command search (⌘K) opens and answers each key on a large home,
 * in the built app: run `pnpm build`, then
 * `INFINITARY_PERF_BUDGETS=1 pnpm exec playwright test tests/e2e/fork_command-search-speed.spec.ts`.
 * To compare two versions, build and run each on the same computer.
 *
 * Each press is read three ways:
 *
 * - work: the processor time the window's main thread spends on script, styles
 *   and layout from the key to the frame that shows it. It leaves out the wait
 *   for that frame and for other programs, so it repeats on a busy computer,
 *   and it is the one a perf run grades;
 * - drawn: the time on the clock from the key to that frame, as a person waits it;
 * - work at rest: the work once the window has settled again, with what
 *   follows the frame, such as the hats reading the new rows.
 *
 * An opening also says when the panel's entrance has ended, which is the
 * design's own length (`--dur-quick`) and never graded.
 *
 * Every run requires that each key did its work and that the list ran to its
 * last row, so a reading is never of a short list. It asks the chosen row, not
 * how many rows are drawn, since a fix may draw only the rows in sight.
 */

/** The size the slow command search was first reported at (.capabilities/command-search-one-reading.md). */
const HOME = { cards: 213, projects: 44, tasks: 600 };
const cardId = (n: number) => `depth-${n}`;
const projectName = (n: number) => `Harbour ${n}`;

/** One frame, as the latency check holds a key press to (latency.check.spec.ts). */
const FRAME_MS = 17;

const ROUNDS = 5;
/** Each letter of it finds every card, and the whole word finds nothing else. */
const TYPED = "basin";
const ARROWS = 6;
/** Longer than the hats wait before they read a changed window (`RESCAN_MS`, HatsOverlay.tsx). */
const REST_MS = 300;

function seed(userDataDir: string): void {
  const db = openDatabase(userDataDir);
  try {
    const tasks = new TaskService({ db, strict: true });
    const cards = new CardStore(db);
    db.transaction(() => {
      for (let n = 0; n < HOME.projects; n += 1)
        seedProject(db, {
          id: `harbour-${n}`,
          name: projectName(n),
          path: join(userDataDir, "projects", `harbour-${n}`),
          runsOn: null,
          addedAt: Date.now() - (HOME.projects - n) * 60_000,
        });
      for (let n = 0; n < HOME.tasks; n += 1)
        seedTask(tasks, {
          id: `survey-${n}`,
          title: `Survey basin ${n} and chart its tides`,
          repoId: `harbour-${n % HOME.projects}`,
          status: "queued",
          startPolicy: "on-request",
          intent: { goal: prose(2_000, n), userWords: "" },
        });
      for (let n = 0; n < HOME.cards; n += 1)
        cards.upsert({
          id: cardId(n),
          taskId: `survey-${n}`,
          author: "crewmate",
          meta: "crewmate",
          priority: 30,
          title: `Choose the depth for basin ${n}`,
          status: "ready",
          createdAt: Date.now() - (HOME.cards - n) * 60_000,
          body: `<p>${prose(400, n)}</p>`,
          actions: [{ id: "go", label: "Use this depth", default: true }],
        });
    })();
  } finally {
    db.close();
  }
}

/** The first opening after a launch runs code no press ran before, so it is told apart from the rest. */
const KINDS = ["first opening", "later opening", "first letter", "later letter", "arrow"] as const;
type PressKind = (typeof KINDS)[number];
const opens = (kind: PressKind) => kind === "first opening" || kind === "later opening";
type Press = {
  kind: PressKind;
  rows: number;
  workMs: number;
  drawnMs: number;
  restWorkMs: number;
  /** From the key to the end of the panel's entrance; an opening's alone. */
  standsMs?: number;
};

/** When the key came and when its frame was drawn, on the wall clock. */
type Seen = { key: number; drawn: number };
/** What the page sees first of a press: the panel drawn, the key itself or the letter it typed. */
type Sign = "opening" | "keydown" | "input";
type Watch = {
  next: (sign: Sign) => void;
  seen: Promise<Seen>;
  /** When the panel's entrance ended, once an opening was seen. */
  stands: Promise<number>;
};
type Watched = typeof globalThis & { searchWatch: Watch };

/**
 * Notes in the page when each press came and when its frame was drawn. The
 * key that opens search stops in the main process, which notes it itself.
 */
async function watchPresses(app: ElectronApplication, page: Page): Promise<void> {
  await readInMain(() =>
    app.evaluate(({ BrowserWindow }) => {
      const main = globalThis as { windowKeyAt?: number };
      if (main.windowKeyAt !== undefined) return;
      main.windowKeyAt = 0;
      BrowserWindow.getAllWindows()
        .find((window) => window.webContents.getURL().startsWith("file:"))
        ?.webContents.on("before-input-event", (_, input) => {
          if (input.type === "keyDown") main.windowKeyAt = Date.now();
        });
    }),
  );
  await page.evaluate(() => {
    let key = 0;
    addEventListener(
      "keydown",
      (event) => {
        key = performance.timeOrigin + event.timeStamp;
      },
      true,
    );
    // A message sent from a frame's own callback is read once that frame is drawn.
    const frame = () =>
      new Promise<number>((done) =>
        requestAnimationFrame(() => {
          const { port1, port2 } = new MessageChannel();
          port1.onmessage = () => done(Date.now());
          port2.postMessage(null);
        }),
      );
    const opened = () =>
      new Promise<Seen>((done) => {
        const mounted = new MutationObserver(async () => {
          const panel = document.querySelector("[data-command-search]");
          if (!panel?.querySelector('[role="option"]')) return;
          mounted.disconnect();
          const drawn = await frame();
          watch.stands = Promise.all(panel.getAnimations().map(({ finished }) => finished)).then(
            () => Date.now(),
          );
          done({ key: 0, drawn });
        });
        mounted.observe(document.body, { childList: true, subtree: true });
      });
    const answered = (type: "keydown" | "input") =>
      new Promise<Seen>((done) =>
        addEventListener(type, async () => done({ key, drawn: await frame() }), {
          capture: true,
          once: true,
        }),
      );
    const watch: Watch = {
      seen: Promise.resolve({ key: 0, drawn: 0 }),
      stands: Promise.resolve(0),
      next: (sign) => {
        watch.seen = sign === "opening" ? opened() : answered(sign);
      },
    };
    (globalThis as Watched).searchWatch = watch;
  });
}

/** The processor time the window's main thread has spent on script, styles and layout so far. */
async function windowWork(session: CDPSession): Promise<number> {
  const { metrics } = await session.send("Performance.getMetrics");
  const seconds = (name: string) => {
    const metric = metrics.find((each) => each.name === name);
    if (!metric) throw new Error(`Chromium reported no ${name}`);
    return metric.value;
  };
  return (
    (seconds("ScriptDuration") + seconds("RecalcStyleDuration") + seconds("LayoutDuration")) * 1000
  );
}

// A trace's page snapshots run script in the window, which the work would count.
test.use({ trace: "off" });

const middle = (values: number[]) =>
  [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;

test("command search opens and answers each key within a frame's work on a large home", {
  tag: PERF_TAG,
}, async () => {
  test.setTimeout(240_000);
  const userDataDir = scratchDir("infinitary-command-search-speed-");
  seed(userDataDir);
  // Hats are on, as the app ships them: they read the window again after every key.
  const launched = await launchApp({ userDataDir, withMockProvider: true, hats: true });
  const { app, page } = launched;
  const presses: Press[] = [];
  try {
    await expect
      .poll(() => page.evaluate(async () => (await window.infinitary.cards.list()).length))
      .toBe(HOME.cards);
    const session = await page.context().newCDPSession(page);
    await session.send("Performance.enable", { timeDomain: "threadTicks" });
    await watchPresses(app, page);

    const search = commandSearch(page);
    const panel = page.locator("[data-command-search]");
    const chosen = panel.locator('[role="option"][aria-selected="true"]');

    const timed = async (kind: PressKind, press: () => Promise<void>): Promise<void> => {
      const sign: Sign = opens(kind) ? "opening" : kind === "arrow" ? "keydown" : "input";
      await page.evaluate((next) => (globalThis as Watched).searchWatch.next(next), sign);
      const before = await windowWork(session);
      await press();
      // The frame's own work is read before the page is asked for anything else.
      const seen = await page.evaluate(() => (globalThis as Watched).searchWatch.seen);
      const drawn = await windowWork(session);
      const stands = await page.evaluate(() => (globalThis as Watched).searchWatch.stands);
      await page.waitForTimeout(REST_MS);
      const rest = await windowWork(session);
      const key = opens(kind)
        ? await readInMain(() =>
            app.evaluate(() => (globalThis as { windowKeyAt?: number }).windowKeyAt ?? 0),
          )
        : seen.key;
      presses.push({
        kind,
        rows: await search.rows.count(),
        workMs: drawn - before,
        drawnMs: seen.drawn - key,
        restWorkMs: rest - before,
        ...(opens(kind) ? { standsMs: stands - key } : {}),
      });
    };

    for (let round = 0; round < ROUNDS; round += 1) {
      // The wait for a card asks the page questions of its own, so it ends before the reading starts.
      await cardsArrived(app);
      await timed(round === 0 ? "first opening" : "later opening", () =>
        pressWindowKey(app, "k", ["meta"], { whileArriving: true }),
      );
      await untilFocused(search.field);
      // Up from the first row wraps to the last: untyped, the last project.
      await pressInOpenSearch(page, "ArrowUp");
      await expect(chosen).toContainText(projectName(HOME.projects - 1));

      for (const [at, letter] of [...TYPED].entries()) {
        await timed(at === 0 ? "first letter" : "later letter", () =>
          typeInto(search.field, letter),
        );
        await expect(search.field).toHaveValue(TYPED.slice(0, at + 1));
        await expect(chosen).toHaveCount(1);
      }

      for (let down = 1; down <= ARROWS; down += 1) {
        await timed("arrow", () => pressInOpenSearch(page, "ArrowDown"));
        await expect(chosen).toHaveAttribute("data-command-card", cardId(down));
      }
      for (let up = ARROWS; up >= 0; up -= 1) await pressInOpenSearch(page, "ArrowUp");
      await expect(chosen).toHaveAttribute("data-command-card", cardId(HOME.cards - 1));

      await page.keyboard.press("Escape");
      await expect(panel).toHaveCount(0);
    }
  } finally {
    await launched.close();
  }

  writeFileSync(
    test.info().outputPath("command-search-speed.json"),
    JSON.stringify({ home: HOME, presses }, null, 2),
  );
  for (const kind of KINDS) {
    const of = presses.filter((press) => press.kind === kind);
    const stands = of.flatMap(({ standsMs }) => standsMs ?? []);
    const line = [
      `rows=${middle(of.map(({ rows }) => rows))}`,
      `work=${middle(of.map(({ workMs }) => workMs)).toFixed(1)}ms`,
      `drawn=${middle(of.map(({ drawnMs }) => drawnMs)).toFixed(1)}ms`,
      `work at rest=${middle(of.map(({ restWorkMs }) => restWorkMs)).toFixed(1)}ms`,
      ...(stands.length > 0 ? [`entrance ended=${middle(stands).toFixed(1)}ms`] : []),
    ].join(" ");
    test.info().annotations.push({ type: `command search ${kind}, medians`, description: line });
    console.log(`[perf] command search ${kind}, medians: n=${of.length} ${line}`);
    graded(
      `command search ${kind} work`,
      of.map(({ workMs }) => workMs),
      { p95: FRAME_MS },
    );
  }
});

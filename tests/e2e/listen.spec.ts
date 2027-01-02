import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import {
  type ElectronApplication,
  _electron as electron,
  expect,
  type Page,
  test,
} from "@playwright/test";
import type { ChangePresentation } from "@shared/changePresentation";
import * as m from "@shared/i18n/messages.generated";
import { RISK_DIMENSIONS, RISK_LABELS, type RiskDeclaration } from "@shared/risk";
import { tieredPresentationCardBody } from "../../src/core/forge/presentationTiers";
import { appPathsFor } from "../../src/core/paths";
import { CardStore } from "../../src/core/storage/cardStore";
import { openDatabase } from "../../src/core/storage/db";
import { listenLink } from "../../src/listen/main/link";
import { LocalWindow } from "../../src/main/view/localWindow";
import type { Card } from "../../src/shared/cards";
import { claimedPort } from "../helpers/claimedPort";
import { scratchDir } from "../helpers/scratchDirs";
import { bodyIn, cardBody } from "./frames";
import { closeApp, hermeticEnv, launchApp } from "./launch";
import { MOCK_RISK } from "./mockCardFields";
import { readSavedData } from "./savedData";

/**
 * Infinitary Listen beside a first mate (docs/listen.md). The captain's
 * ask: "I only really need the charts the card is suggesting, and then like
 * maybe a summary of each generalized point the card is trying to make, and
 * then maybe the choices. And then all of those things are done by audio."
 * Data: INF-16's accepted-plan card as the first mate kept it (three drawn
 * figures, an optional question, three buttons), INF-1595's merge story
 * as a note, and the same story as the merge card of a task that merges on
 * its own, which carries the story's risk (the journeys' own declaration)
 * and no buttons. Stand-ins: the Claude client, a script that keeps what it
 * was asked and answers the plan card, and the computer's speech, which
 * keeps each line Listen hands it instead of speaking it. Completion: the
 * window's figure frame, the lines handed to speech, the client's calls,
 * Listen's kept summaries, the press the first mate saved and the main
 * window's answer to a window command asked with Listen open.
 */

const PLAN = JSON.parse(readFileSync("tests/fixtures/accepted-plan/inf64.json", "utf8")) as {
  title: string;
  body: string;
  actions: Card["actions"];
};
const STORY = (
  JSON.parse(readFileSync("tests/fixtures/card-revisions/inf-1595-story.json", "utf8")) as {
    revisions: Partial<ChangePresentation>[];
  }
).revisions[1] as Partial<ChangePresentation> & { title: string };
const PLAN_ID = "card-listen-plan";
const NOTE_ID = "card-listen-note";
const MERGE_ID = "card-listen-merge";
/** A heading of the plan card only the condensing client sees. */
const PLAN_HEADING = "Six pieces, and what each one needs first";
/** The words that open the paragraph under that heading: prose only the main window draws. */
const PLAN_PROSE =
  PLAN.body.split(`<h3>${PLAN_HEADING}</h3>`)[1]?.match(/^\s*<p>([^,<]+)/)?.[1] ?? "";
/** What the stand-in client answers for the plan card, as Claude Code's JSON result carries it. */
const POINTS = [
  "The phone work splits into six pieces, because it reaches you through three separate gates.",
  "The first piece is a small change to your Mac, so a phone joins as a phone.",
  "Four pieces build the phone app, and pieces three, four and five run side by side once piece two is in.",
  "The last piece puts the app in the App Store and waits for counsel and the public pages.",
];
const OPTION_A =
  "a: with piece 2, so you scan from your first build; people on the alpha see it before they can get the app";

let listenData = "";
let client = "";

test.beforeAll(() => {
  // The journey runs the Listen its own source builds, never an earlier build.
  const built = spawnSync(process.execPath, ["scripts/listen.ts", "build"], { encoding: "utf8" });
  expect(built.status, built.stderr).toBe(0);
});

/** INF-1595's merge story as the app draws it on its card, a note with no figures. */
function storyBody(): string {
  const risk = Object.fromEntries(
    RISK_DIMENSIONS.map((dimension) => [dimension, { level: "low", why: "Fixture." }]),
  ) as RiskDeclaration;
  return tieredPresentationCardBody({
    version: 2,
    taskId: "81a74948",
    revision: 1,
    destination: { host: "github.com", projectId: 1, fullName: "o/r", visibility: "private" },
    base: "a".repeat(40),
    head: "a".repeat(40),
    views: [],
    risk,
    requiredActions: [],
    projectText: "",
    assets: [],
    pictures: [],
    ...STORY,
  } as ChangePresentation);
}

function seedCards(userDataDir: string): void {
  const base = {
    author: "crewmate",
    meta: "crewmate",
    status: "ready",
    createdAt: Date.now(),
  } as const;
  const db = openDatabase(userDataDir);
  try {
    const store = new CardStore(db);
    store.upsert({
      ...base,
      id: PLAN_ID,
      priority: 30,
      title: PLAN.title,
      body: PLAN.body,
      actions: PLAN.actions,
    } as Card);
    store.upsert({
      ...base,
      id: NOTE_ID,
      priority: 20,
      title: STORY.title,
      body: storyBody(),
      actions: [],
    } as Card);
    store.upsert({
      ...base,
      id: MERGE_ID,
      priority: 10,
      title: STORY.title,
      body: storyBody(),
      actions: [],
      risk: { declared: MOCK_RISK },
    } as Card);
  } finally {
    db.close();
  }
}

/**
 * The stand-in Claude client: keeps each call's words and input, answers
 * the plan card with POINTS and fails every other card, as a client whose
 * sign-in lapsed does.
 */
function writeClient(dir: string): string {
  const answer = JSON.stringify({
    type: "result",
    subtype: "success",
    is_error: false,
    duration_ms: 2412,
    num_turns: 1,
    result: JSON.stringify({ points: POINTS }),
    total_cost_usd: 0.0021,
  });
  writeFileSync(join(dir, "answer.json"), answer);
  const path = join(dir, "claude");
  writeFileSync(
    path,
    [
      "#!/bin/sh",
      'here=$(dirname "$0")',
      'printf "%s\\n" "$@" > "$here/args-$$.txt"',
      'cat > "$here/input-$$.txt"',
      'echo "$$" >> "$here/calls.log"',
      `if grep -q "${PLAN_HEADING}" "$here/input-$$.txt"; then cat "$here/answer.json"; else exit 1; fi`,
      "",
    ].join("\n"),
  );
  chmodSync(path, 0o755);
  return path;
}

function calls(dir: string): { args: string[]; input: string }[] {
  const log = join(dir, "calls.log");
  if (!existsSync(log)) return [];
  return readFileSync(log, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((pid) => ({
      args: readFileSync(join(dir, `args-${pid}.txt`), "utf8")
        .split("\n")
        .slice(0, -1),
      input: readFileSync(join(dir, `input-${pid}.txt`), "utf8"),
    }));
}

/**
 * Listen's built main behind a test entry that swaps the computer's speech
 * for one that keeps each line, so the journey hears nothing aloud. The
 * window itself never shows, as the first mate's in a journey does not.
 */
function listenEntry(): string {
  const dir = scratchDir("listen-entry-");
  const preload = join(dir, "speech.cjs");
  writeFileSync(
    preload,
    `require("electron").contextBridge.executeInMainWorld({
      func: () => {
        const said = [];
        const stops = [];
        const speech = {
          speaking: false,
          pending: false,
          getVoices: () => [],
          cancel: () => stops.push(said.length),
          speak: (utterance) => {
            said.push({ text: utterance.text, lang: utterance.lang });
            setTimeout(() => utterance.onend?.(new Event("end")), 0);
          },
        };
        Object.defineProperty(window, "speechSynthesis", { configurable: true, value: speech });
        Object.defineProperty(window, "listenSaid", { value: said });
        Object.defineProperty(window, "listenStops", { value: stops });
      },
    });`,
  );
  const entry = join(dir, "entry.mjs");
  writeFileSync(
    entry,
    `import { app, BrowserWindow, session } from "electron";
    BrowserWindow.prototype.show = function () {};
    app.whenReady().then(() =>
      session.defaultSession.registerPreloadScript({ type: "frame", id: "speech", filePath: ${JSON.stringify(preload)} }),
    );
    await import(${JSON.stringify(pathToFileURL(join(process.cwd(), "out/listen/main/index.js")).href)});`,
  );
  return entry;
}

async function openListen(home: string): Promise<{ app: ElectronApplication; page: Page }> {
  const homeDir = scratchDir("listen-home-");
  const app = await electron.launch({
    chromiumSandbox: true,
    artifactsDir: scratchDir("listen-pw-artifacts-"),
    args: [listenEntry(), `--user-data-dir=${listenData}`],
    env: {
      ...hermeticEnv({
        userDataDir: listenData,
        homeDir,
        loopbackPort: String(await claimedPort()),
      }),
      INFINITARY_LISTEN_HOME: home,
      INFINITARY_LISTEN_DATA: listenData,
      INFINITARY_CLAUDE_CLI: client,
    },
  });
  const page = await app.firstWindow();
  return { app, page };
}

/** Every line Listen handed to speech since it opened, in order. */
async function said(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    (window as unknown as { listenSaid: { text: string }[] }).listenSaid.map((one) => one.text),
  );
}

/** How many times Listen stopped the computer's speech since it opened. */
async function stops(page: Page): Promise<number> {
  return page.evaluate(() => (window as unknown as { listenStops: number[] }).listenStops.length);
}

/** The lines handed to speech after the first `from`. */
async function saidSince(page: Page, from: number): Promise<string[]> {
  return (await said(page)).slice(from);
}

async function say(page: Page, words: string): Promise<void> {
  const field = page.locator("[data-listen-said]");
  await expect(field).toBeFocused();
  await field.fill(words);
  await field.press("Enter");
}

const planLine = m.listenSaysCard({ position: "1", count: "3", title: PLAN.title });
const NEXT = PLAN.actions.find((one) => one.default)?.label ?? "";

test("a card's figures show alone, its condensed points and choices are spoken, and a spoken answer presses it", async () => {
  // Three journeys' worth of steps, each building on the one before.
  test.setTimeout(3 * 60_000);
  const userDataDir = scratchDir("listen-first-mate-");
  seedCards(userDataDir);
  const firstMate = await launchApp({ userDataDir, withMockProvider: true });
  listenData = scratchDir("listen-data-");
  const clientDir = scratchDir("listen-claude-");
  client = writeClient(clientDir);
  try {
    await test.step("the plan card's figures show alone and its condensed points are spoken", async () => {
      expect(PLAN_PROSE).not.toBe("");
      const first = await openListen(userDataDir);
      try {
        const { page } = first;
        await expect(page.locator("[data-listen-title]")).toHaveText(PLAN.title);
        await expect(page.locator("[data-listen-position]")).toHaveText(
          m.listenPosition({ position: "1", count: "3" }),
        );
        // The card's three drawings, and none of its words outside them.
        const frame = bodyIn(page.locator("[data-listen-figures]"));
        await expect(frame.locator("figure")).toHaveCount(3);
        await expect(frame.locator("figure svg")).toHaveCount(3);
        await expect(frame.locator("body")).not.toContainText(PLAN_PROSE);
        await expect(frame.locator("input, button, fieldset, details, p, ol")).toHaveCount(0);

        // Spoken: the card, the client's points, then its question with each option.
        await expect
          .poll(() => said(page))
          .toEqual(
            expect.arrayContaining([
              planLine,
              ...POINTS,
              'When does your Mac show "+ A phone" with its code to scan?',
            ]),
          );
        const lines = await said(page);
        expect(lines.indexOf(planLine)).toBeLessThan(lines.indexOf(POINTS[0] as string));
        expect(lines).toContain(m.listenSaysOption({ number: "1", label: OPTION_A }));
        await expect(
          page.locator("[data-listen-transcript] li[data-said='true']").first(),
        ).toBeAttached();

        // One headless run with no tools, the card's words on its input.
        const asked = calls(clientDir);
        expect(asked).toHaveLength(1);
        expect(asked[0]?.args.slice(0, 6)).toEqual([
          "-p",
          "--model",
          "haiku",
          "--output-format",
          "json",
          "--tools",
        ]);
        expect(asked[0]?.input).toContain(PLAN_HEADING);
        // None of the person's own Claude settings, hooks or memory is read.
        expect(asked[0]?.args).toContain("--setting-sources=");
        const kept = JSON.parse(readFileSync(join(listenData, "summaries.json"), "utf8")) as Record<
          string,
          { points: string[] }
        >;
        expect(Object.values(kept).map((one) => one.points)).toEqual([POINTS]);
      } finally {
        await closeApp(first.app);
      }
    });

    const { app, page } = await openListen(userDataDir);
    try {
      await test.step("opened again, the kept points are spoken without the client", async () => {
        await expect.poll(() => said(page)).toEqual(expect.arrayContaining([planLine, ...POINTS]));
        expect(calls(clientDir)).toHaveLength(1);
      });

      await test.step("a key and a word move between cards", async () => {
        await page.keyboard.press("PageDown");
        await expect(page.locator("[data-listen-title]")).toHaveText(STORY.title);
        // A card with no drawing says so; its points come from its own headings when the client fails.
        await expect(page.locator("[data-listen-empty]")).toHaveText(m.listenNoFigures());
        await expect
          .poll(async () => (await said(page)).filter((line) => line.startsWith("Why: ")))
          .toHaveLength(1);

        // The merge card's risk chart, which its chrome draws from its risk and never its body.
        await say(page, "next");
        await expect(page.locator("[data-listen-position]")).toHaveText(
          m.listenPosition({ position: "3", count: "3" }),
        );
        await expect(page.locator("[data-listen-empty]")).toBeHidden();
        const risk = bodyIn(page.locator("[data-listen-figures]")).locator(
          "figure[data-listen-risk]",
        );
        await expect(risk.locator("circle")).toHaveCount(RISK_DIMENSIONS.length);
        await expect(risk.locator("text")).toHaveText(
          RISK_DIMENSIONS.map((dimension) => RISK_LABELS[dimension].label),
        );
        await expect(risk.locator("figcaption")).toHaveText(m.listenRiskChart());

        await page.keyboard.press("PageUp");
        await say(page, "back");
        await expect(page.locator("[data-listen-title]")).toHaveText(PLAN.title);
      });

      await test.step("a key and a word bring the figures below the window into view", async () => {
        const figures = page.locator("[data-listen-figures]");
        const scrolled = () => figures.evaluate((element) => element.scrollTop);
        // The plan card's three drawings, which arrive after its title, stand
        // taller than the window shows at once.
        await expect
          .poll(() => figures.evaluate((element) => element.scrollHeight > element.clientHeight))
          .toBe(true);
        expect(await scrolled()).toBe(0);
        await page.keyboard.press("ArrowDown");
        await expect.poll(scrolled).toBeGreaterThan(0);
        await say(page, "up");
        await expect.poll(scrolled).toBe(0);
        await say(page, "scroll down");
        await expect.poll(scrolled).toBeGreaterThan(0);
        await page.keyboard.press("ArrowUp");
        await expect.poll(scrolled).toBe(0);
      });

      await test.step("the steering words and keys do what they name, and press nothing", async () => {
        let from = (await said(page)).length;
        await say(page, "choices");
        await expect.poll(() => saidSince(page, from)).toContain(m.listenSaysChoices());
        from = (await said(page)).length;
        await say(page, "repeat");
        await expect.poll(() => saidSince(page, from)).toContain(m.listenSaysChoices());

        const stopped = await stops(page);
        from = (await said(page)).length;
        await say(page, "stop");
        await expect.poll(() => stops(page)).toBe(stopped + 1);
        await page.keyboard.press("Escape");
        await expect.poll(() => stops(page)).toBe(stopped + 2);
        expect(await saidSince(page, from)).toEqual([]);

        from = (await said(page)).length;
        await page.keyboard.press("PageUp");
        await expect.poll(() => saidSince(page, from)).toContain(m.listenSaysFirst());
        await expect(page.locator("[data-listen-title]")).toHaveText(PLAN.title);

        from = (await said(page)).length;
        await say(page, "purple elephant");
        await expect
          .poll(() => saidSince(page, from))
          .toContain(m.listenSaysUnheard({ words: "purple elephant" }));
        expect(
          readSavedData(userDataDir, (db) => new CardStore(db).resolutionOf(PLAN_ID)),
        ).toBeUndefined();

        // The whole card again from its title, which starts its exchange over at its question.
        from = (await said(page)).length;
        await say(page, "summary");
        await expect
          .poll(() => saidSince(page, from))
          .toEqual(
            expect.arrayContaining([
              planLine,
              ...POINTS,
              'When does your Mac show "+ A phone" with its code to scan?',
            ]),
          );
      });

      await test.step("the main window still shows the whole card, its words included", async () => {
        const body = cardBody(firstMate.page, PLAN.title);
        await expect(body.getByText(PLAN_PROSE, { exact: false })).toBeVisible();
        await expect(body.locator("figure svg")).toHaveCount(3);
      });

      await test.step("with Listen open after it, the main window still answers window commands", async () => {
        // A third client of the door that, as Listen, answers no window ask:
        // the first mate asks the newest window that does, which is the main
        // window only while Listen lists none of those changes.
        const asker = new LocalWindow({
          door: appPathsFor(userDataDir).localDoorDir,
          broadcast: () => {},
          link: listenLink,
        });
        try {
          await asker.ready();
          const { commands } = await asker.dispatch("inf:window:commands", []);
          expect(commands.map((one) => one.id)).toContain("cards.show-cards");
        } finally {
          asker.close();
        }
      });

      await test.step("a spoken answer picks the option and presses the button after a yes", async () => {
        await say(page, "one");
        await expect.poll(() => said(page)).toContain(m.listenSaysAnswered({ answer: OPTION_A }));
        await say(page, NEXT.toLowerCase());
        await expect.poll(() => said(page)).toContain(m.listenSaysConfirm({ label: NEXT }));
        // Nothing is pressed before the yes.
        expect(
          readSavedData(userDataDir, (db) => new CardStore(db).resolutionOf(PLAN_ID)),
        ).toBeUndefined();
        await say(page, "yes");
        await expect.poll(() => said(page)).toContain(m.listenSaysSent({ label: NEXT }));
        const pressed = readSavedData(userDataDir, (db) => new CardStore(db).resolutionOf(PLAN_ID));
        expect(pressed?.action).toBe("start-next");
        expect(pressed?.answers?.find((one) => one.name === "phonecode")?.values).toEqual([
          "piece2",
        ]);
      });

      await test.step("the note is acknowledged with its own button's words", async () => {
        await expect(page.locator("[data-listen-title]")).toHaveText(STORY.title);
        await say(page, "got it");
        await expect
          .poll(() => said(page))
          .toContain(m.listenSaysCard({ position: "1", count: "1", title: STORY.title }));
        expect(
          readSavedData(userDataDir, (db) => new CardStore(db).resolutionOf(NOTE_ID)?.action),
        ).toBe("close");
      });
    } finally {
      await closeApp(app);
    }
  } finally {
    await firstMate.close();
  }
});

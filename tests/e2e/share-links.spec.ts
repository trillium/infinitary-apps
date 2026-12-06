import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, sep } from "node:path";
import {
  type ElectronApplication,
  _electron as electron,
  expect,
  type Page,
  test,
} from "@playwright/test";
import { CardStore } from "../../src/core/storage/cardStore";
import { openDatabase } from "../../src/core/storage/db";
import { seedTask } from "../../src/core/tasks/seedTask";
import { TaskService } from "../../src/core/tasks/taskService";
import * as m from "../../src/shared/i18n/messages.generated";
import {
  SHARE_BODY_CSP,
  SHARE_BODY_SANDBOX,
  SHARE_PAGE_CSP,
} from "../../src/shared/plugins/containment";
import { SHARE_CARD_FIELDS } from "../../src/shared/shareLinks";
import { scratchDir } from "../helpers/scratchDirs";
import { cardBody } from "./frames";
import { launchApp } from "./launch";
import { MOCK_MODEL_ID, MOCK_PROVIDER_ID } from "./mockModels";
import { seedProject } from "./projectSeed";
import { savedText } from "./savedText";
import { settingsSection } from "./settings";
import { closeOpenCards, expectNoCard, showCard, shownCard, shownEntry } from "./stack";
import { commandSearch, focusOn, pressKey, pressWindowKey, typeInto } from "./windowKeys";

/**
 * Sharing a project or picked cards by a read-only link (docs/share-links.md),
 * the captain's approved share-links plan, part 1, and their answers on it:
 * "Depth: also its thread and the task's reports. Lasts: until you remove
 * it." Each step names its scenario of the validation plan, revision 1.
 * The core's tests own a link's scope, depth, pictures, headers, end and
 * open count; this journey owns the window that makes, copies and removes a
 * link by keys, and a real browser that opens it from outside.
 */

const ORCHARD = { repoId: "repo-orchard", name: "orchard-map", key: "ORC" } as const;
const FERRY = { repoId: "repo-ferry", name: "ferry-times", key: "FER" } as const;

const ROWS_TASK = { id: "orc-rows", title: "Sketch the pear row layout" } as const;
const FERRY_TASK = { id: "fer-winter", title: "Check the winter sailings" } as const;
const ROWS_REPORT = "The north row takes nine pear trees at four metre spacing.";

const ROWS_WORDS = "Four metres between trees leaves room for the mower.";
const ROWS_THREAD = "Checked the spacing against the mower's width.";
const ROWS_CARD = {
  id: "card-orc-rows",
  taskId: ROWS_TASK.id,
  title: "Nine pear trees fit the north row",
  body: `<p>${ROWS_WORDS}</p><button type="button" data-inf-action="keep">Keep nine</button>`,
} as const;
const WATER_CARD = {
  id: "card-orc-water",
  taskId: ROWS_TASK.id,
  title: "Water the young pears weekly",
  body: "<p>A can a week until the roots take.</p>",
} as const;
/**
 * A closed card whose body tries a script, an image's error handler and a
 * refresh. Each would ask for a `-ran` path, so a request for one is the
 * script running. Closed, it never draws in the window, whose frames run a
 * card's own script.
 */
const SCRIPT_CARD = {
  id: "card-orc-markup",
  taskId: ROWS_TASK.id,
  title: "Pear row sketch with markup to ignore",
  body: [
    "<p>The sketch is still rough.</p>",
    '<script>document.body.setAttribute("data-script-ran", ""); new Image().src = "script-ran.png";</script>',
    `<img src="missing.png" alt="" onerror="this.setAttribute('data-onerror-ran', ''); new Image().src = 'onerror-ran.png';">`,
    '<meta http-equiv="refresh" content="0; url=refresh-ran.html">',
  ].join(""),
} as const;
const RAN = /-ran\b/;
const FERRY_CARD = {
  id: "card-fer-winter",
  taskId: FERRY_TASK.id,
  title: "Winter sailings start in November",
  body: "<p>Two crossings a day from the first week.</p>",
} as const;
/** Cards the crew adds while the project's link is open. */
const LATE_CARD = {
  id: "card-orc-mulch",
  taskId: ROWS_TASK.id,
  title: "Mulch for the north row arrives Friday",
  body: "<p>Twelve bags, left by the gate.</p>",
} as const;
const LATE_FERRY_CARD = {
  id: "card-fer-printed",
  taskId: FERRY_TASK.id,
  title: "The printed ferry timetable is in",
  body: "<p>A box of them at the harbour office.</p>",
} as const;

const FOR_PROJECT = "Robin at the allotment";
const FOR_CARD = "Sam from the orchard club";

const LINK = /^http:\/\/127\.0\.0\.1:\d+\/s\/([A-Za-z0-9_-]{43})\/$/;

function repo(dir: string): string {
  const git = (...args: string[]) => execFileSync("git", args, { stdio: "pipe" });
  git("init", "--initial-branch=main", dir);
  git("-C", dir, "config", "user.name", "Test");
  git("-C", dir, "config", "user.email", "test@localhost");
  git("-C", dir, "commit", "--allow-empty", "-m", "init");
  return dir;
}

/**
 * Two projects, a finished task with a report in each, the orchard's open
 * and closed cards and one in the ferry project. Answers the card store the
 * journey later writes the crew's new cards through.
 */
function seed(userDataDir: string): { cards: CardStore; close: () => void } {
  const db = openDatabase(userDataDir);
  const now = Date.now();
  [ORCHARD, FERRY].forEach((project, order) => {
    seedProject(db, {
      id: project.repoId,
      name: project.name,
      path: repo(join(userDataDir, project.name)),
      runsOn: null,
      addedAt: now + order,
      key: project.key,
    });
  });
  const tasks = new TaskService({ db, strict: true });
  for (const [task, repoId, outcome] of [
    [ROWS_TASK, ORCHARD.repoId, ROWS_REPORT],
    [FERRY_TASK, FERRY.repoId, undefined],
  ] as const) {
    const worktreeDir = join(userDataDir, "worktrees", task.id);
    mkdirSync(worktreeDir, { recursive: true });
    seedTask(tasks, {
      ...task,
      repoId,
      status: "completed",
      worktreeDir,
      model: { provider: MOCK_PROVIDER_ID, id: MOCK_MODEL_ID },
      ...(outcome ? { outcome } : {}),
    });
  }
  const cards = new CardStore(db);
  [ROWS_CARD, WATER_CARD, SCRIPT_CARD, FERRY_CARD].forEach((card, order) => {
    cards.upsert(crewCard(card, now + order));
  });
  cards.resolve(SCRIPT_CARD.id, "close");
  cards.appendMessage({ cardId: ROWS_CARD.id, who: "crewmate", text: ROWS_THREAD });
  return { cards, close: () => db.close() };
}

function crewCard(
  card: { id: string; taskId: string; title: string; body: string },
  createdAt: number,
): Parameters<CardStore["upsert"]>[0] {
  return {
    ...card,
    author: "crewmate",
    meta: "crewmate",
    priority: 50,
    status: "ready",
    createdAt,
    actions: [
      { id: "keep", label: "Keep nine", default: true },
      { id: "fewer", label: "Plant eight" },
    ],
  };
}

/**
 * Someone outside opening a link: a browser of its own, Electron's shell
 * with none of the app's code in it, in a hidden window and a throwaway
 * home, so it runs on every computer the journeys run on. It keeps every
 * request its pages make and every dialog they open.
 */
async function outsideBrowser(): Promise<{
  page: Page;
  requests: string[];
  dialogs: string[];
  close: () => Promise<void>;
}> {
  const home = scratchDir("infinitary-share-outside-");
  const data = join(home, "data");
  const entry = join(home, "outside.cjs");
  // e2e-fixture: input -- The outside browser's own program, in its own throwaway home, never the app's.
  writeFileSync(
    entry,
    `const { app, BrowserWindow } = require("electron");
app.setPath("userData", ${JSON.stringify(data)});
app.dock?.hide();
app.whenReady().then(() => {
  const window = new BrowserWindow({ show: false, webPreferences: { backgroundThrottling: false } });
  void window.loadURL("about:blank");
});
`,
  );
  const browser: ElectronApplication = await electron.launch({
    args: [entry, `--user-data-dir=${data}`],
    env: { ...process.env, HOME: home, CFFIXED_USER_HOME: home } as Record<string, string>,
  });
  const page = await browser.firstWindow();
  const requests: string[] = [];
  const dialogs: string[] = [];
  page.on("request", (request) => requests.push(request.url()));
  page.on("dialog", (dialog) => {
    dialogs.push(dialog.message());
    void dialog.dismiss();
  });
  return { page, requests, dialogs, close: () => browser.close() };
}

/** Runs a window command by its name, typed in command search, as a person does. */
async function runByName(
  app: ElectronApplication,
  page: Page,
  command: string,
  name: string,
): Promise<void> {
  const search = commandSearch(page);
  await pressWindowKey(app, "k", ["meta"]);
  await typeInto(search.field, name);
  const row = search.row(command);
  await expect(row).toBeVisible();
  for (let i = 0; i < 8 && (await row.getAttribute("aria-selected")) !== "true"; i++)
    await page.keyboard.press("ArrowDown");
  await expect(row).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Enter");
  await expect(search.dialog).toHaveCount(0);
}

/** A command by its name that command search refuses: its row says why, and Enter runs nothing. */
async function refusedByName(
  app: ElectronApplication,
  page: Page,
  command: string,
  name: string,
  refusal: string,
): Promise<void> {
  const search = commandSearch(page);
  await pressWindowKey(app, "k", ["meta"]);
  await typeInto(search.field, name);
  const row = search.row(command);
  await expect(row.locator("[data-command-refusal]")).toHaveText(refusal);
  await expect(row).toHaveAttribute("aria-disabled", "true");
  for (let i = 0; i < 8 && (await row.getAttribute("aria-selected")) !== "true"; i++)
    await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await pressWindowKey(app, "Escape");
  await expect(search.dialog).toHaveCount(0);
}

/** The share cards the core holds open: none goes up for a refused command. */
function openShareCards(page: Page): Promise<string[]> {
  return page.evaluate(async () =>
    (await window.infinitary.cards.list())
      .map((card) => card.id)
      .filter((id) => id.startsWith("app-share-")),
  );
}

function links(page: Page) {
  return page.evaluate(() => window.infinitary.shares.list());
}

/**
 * Copy link writes the clipboard; a run never writes this computer's own
 * (tests/e2e/windowMenu.ts), so the window's clipboard is a private one
 * here, which the journey reads.
 */
async function holdClipboard(page: Page): Promise<() => Promise<string>> {
  type Held = { heldClipboard?: { text: string } };
  await page.evaluate(() => {
    const held = { text: "" };
    (window as Held).heldClipboard = held;
    navigator.clipboard.writeText = async (text: string) => {
      held.text = text;
    };
  });
  return () => page.evaluate(() => (window as Held).heldClipboard?.text ?? "");
}

/** The status a path under a link answers. */
async function statusOf(outside: Page, url: string): Promise<number | undefined> {
  return (await outside.goto(url))?.status();
}

test("a project or a card is shared by a read-only link made, copied and removed by keys", async () => {
  test.setTimeout(300_000);
  const userDataDir = scratchDir("infinitary-share-links-");
  const store = seed(userDataDir);
  const launched = await launchApp({ userDataDir, withMockProvider: true });
  const outside = await outsideBrowser();
  try {
    const { app, page } = launched;
    const general = settingsSection(page, "general");
    const rows = general.locator("[data-share-links] [data-share-link]");
    const rowFor = (name: string) => rows.filter({ hasText: m.settingsShareLinksFor({ name }) });
    const copied = await holdClipboard(page);
    const keyOf = (task: string) =>
      page.evaluate(
        async (id) => (await window.infinitary.tasks.board()).tasks.find((t) => t.id === id)?.key,
        task,
      );
    await expect.poll(() => keyOf(ROWS_TASK.id)).toBeTruthy();
    const rowsKey = (await keyOf(ROWS_TASK.id)) as string;

    await test.step("keyboard: Share this project with every project shown is refused, and nothing goes up", async () => {
      await refusedByName(
        app,
        page,
        "share.project",
        m.commandShareProject(),
        m.refuseEveryProjectIsShown(),
      );
      expect(await openShareCards(page)).toEqual([]);
      expect((await links(page)).links).toEqual([]);
    });

    await test.step("create-by-card: Share this project puts up the card, preset to the thread and until removed", async () => {
      await pressWindowKey(app, "p", ["meta", "shift"]);
      const option = (key: string) => page.locator(`[data-project-focus-option="${key}"]`);
      await expect(option("all")).toBeFocused();
      for (
        let i = 0;
        i < 4 && !(await option(ORCHARD.key).evaluate((o) => o === document.activeElement));
        i++
      )
        await page.keyboard.press("ArrowRight");
      await expect(option(ORCHARD.key)).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(page.locator("[data-project-focus-pill]")).toContainText(ORCHARD.name);

      await runByName(app, page, "share.project", m.commandShareProject());
      const title = m.shareCardTitleProject({ name: ORCHARD.name });
      await expect(shownCard(page, title)).toBeVisible();
      const body = cardBody(page, title);
      await expect(body.locator("[data-share-shows]")).toContainText(
        m.shareCardShowsProject({ name: `${ORCHARD.name} (${ORCHARD.key})` }),
      );
      await expect(
        body.locator(`input[name="${SHARE_CARD_FIELDS.depth}"][value="thread"]`),
      ).toBeChecked();
      await expect(
        body.locator(`input[name="${SHARE_CARD_FIELDS.lasts}"][value="until-removed"]`),
      ).toBeChecked();
      expect((await links(page)).links).toEqual([]);

      const forWhom = body.locator(`input[name="${SHARE_CARD_FIELDS.forWhom}"]`);
      await focusOn(forWhom);
      await typeInto(forWhom, FOR_PROJECT);
      // ⌘1 presses the card's default, Create link.
      await pressWindowKey(app, "1", ["meta"]);
      await expectNoCard(page, title);
    });

    await test.step("create-by-card: Settings → General → Sharing lists the link until it is removed, its Copy link focused", async () => {
      await expect(rows).toHaveCount(1);
      const row = rowFor(FOR_PROJECT);
      await expect(row).toContainText(m.settingsShareLinksProject({ name: ORCHARD.name }));
      await expect(row).toContainText(m.shareCardDepthThread());
      await expect(row.locator("[data-share-link-meta]")).toHaveText(
        `${m.shareCardLastsUntilRemoved()} · ${m.settingsShareLinksNeverOpened()}`,
      );
      await expect(row.locator("[data-share-link-copy]")).toBeFocused();
      const [made] = (await links(page)).links;
      expect(made).toMatchObject({
        forWhom: FOR_PROJECT,
        scope: { kind: "project", key: ORCHARD.key, name: ORCHARD.name },
        depth: "thread",
        endsAt: null,
      });
    });

    let projectLink = "";
    await test.step("keyboard and open-project-link: Enter on Copy link copies an address that opens the project's page", async () => {
      await pressKey(rowFor(FOR_PROJECT).locator("[data-share-link-copy]"), "Enter");
      await expect.poll(copied).toMatch(LINK);
      projectLink = await copied();
      const response = await outside.page.goto(projectLink);
      expect(response?.status()).toBe(200);
      expect(response?.headers()["content-security-policy"]).toBe(SHARE_PAGE_CSP);
      const task = outside.page.locator(`[data-share-task="${ROWS_TASK.id}"]`);
      await expect(task.getByRole("heading")).toContainText(rowsKey);
      await expect(task.getByRole("heading")).toContainText(m.shareTaskActive());
      for (const card of [ROWS_CARD, WATER_CARD])
        await expect(task.locator(`[data-share-card="${card.id}"]`)).toContainText(
          m.shareCardOpen(),
        );
      await expect(task.locator(`[data-share-card="${SCRIPT_CARD.id}"]`)).toContainText(
        m.shareCardClosed(),
      );
      await expect(outside.page.locator(`[data-share-task="${FERRY_TASK.id}"]`)).toHaveCount(0);
      await expect(outside.page.locator(`[data-share-card="${FERRY_CARD.id}"]`)).toHaveCount(0);
    });

    await test.step("open-project-link: a card's page shows its body, its thread and no buttons; its task shows the reports", async () => {
      const page = outside.page;
      expect(await statusOf(page, new URL(`c/${ROWS_CARD.id}`, projectLink).href)).toBe(200);
      await expect(page.locator("[sandbox]")).toHaveAttribute("sandbox", SHARE_BODY_SANDBOX);
      await expect(page.locator("[data-share-thread]")).toContainText(ROWS_THREAD);
      await expect(page.getByRole("button")).toHaveCount(0);
      const shown = page.frame({ url: (url) => url.pathname.endsWith(`/b/${ROWS_CARD.id}`) });
      if (!shown) throw new Error("The card's page frames no body");
      await expect(shown.locator("body")).toContainText(ROWS_WORDS);
      await expect(shown.getByRole("button")).toHaveCount(0);
      expect(await statusOf(page, new URL(`t/${ROWS_TASK.id}`, projectLink).href)).toBe(200);
      await expect(page.locator("[data-share-reports]")).toContainText(ROWS_REPORT);
      for (const path of [`c/${FERRY_CARD.id}`, `t/${FERRY_TASK.id}`])
        expect(await statusOf(page, new URL(path, projectLink).href)).toBe(404);
    });

    await test.step("no-scripts: a body's script, error handler and refresh run nowhere, framed or opened alone", async () => {
      const page = outside.page;
      const prefix = new URL(projectLink).pathname;
      const cardPage = new URL(`c/${SCRIPT_CARD.id}`, projectLink).href;
      const bodyPage = new URL(`b/${SCRIPT_CARD.id}`, projectLink).href;
      for (const [opened, framed] of [
        [cardPage, true],
        [bodyPage, false],
      ] as const) {
        const asked = outside.requests.length;
        const bodyAnswer = page.waitForResponse(bodyPage);
        expect(await statusOf(page, opened)).toBe(200);
        const body = await bodyAnswer;
        await page.waitForLoadState("networkidle");
        const since = outside.requests.slice(asked);
        // The body's own picture is asked for, so a request a script made would be seen too.
        expect(since).toContain(new URL("missing.png", bodyPage).href);
        expect(since.filter((url) => RAN.test(url))).toEqual([]);
        expect(since.filter((url) => !new URL(url).pathname.startsWith(prefix))).toEqual([]);
        expect(page.url()).toBe(opened);
        expect(page.frames().map((frame) => frame.url())).toEqual(
          framed ? [cardPage, bodyPage] : [bodyPage],
        );
        expect(body.headers()["content-security-policy"]).toBe(SHARE_BODY_CSP);
      }
      expect(outside.dialogs).toEqual([]);
      expect(SHARE_BODY_CSP).toMatch(/(^|;\s*)default-src 'none'(;|$)/);
      expect(SHARE_BODY_CSP).toMatch(/(^|;\s*)sandbox(;|$)/);
    });

    await test.step("live-project: a card the crew adds shows on reload, and another project's does not", async () => {
      const page = outside.page;
      await page.goto(projectLink);
      await expect(page.locator(`[data-share-card="${LATE_CARD.id}"]`)).toHaveCount(0);
      // e2e-writer-ok: the crew raises cards in both projects while the project's link is open
      store.cards.upsert(crewCard(LATE_CARD, Date.now()));
      // e2e-writer-ok: the crew raises cards in both projects while the project's link is open
      store.cards.upsert(crewCard(LATE_FERRY_CARD, Date.now()));
      await page.reload();
      await expect(
        page.locator(`[data-share-task="${ROWS_TASK.id}"] [data-share-card="${LATE_CARD.id}"]`),
      ).toContainText(LATE_CARD.title);
      await expect(page.locator(`[data-share-card="${LATE_FERRY_CARD.id}"]`)).toHaveCount(0);
      expect(await statusOf(page, new URL(`c/${LATE_FERRY_CARD.id}`, projectLink).href)).toBe(404);
    });

    let declinedShareCard: string | undefined;
    await test.step("create-by-card, adverse: Not now on a second share card makes no link", async () => {
      await pressWindowKey(app, "Escape");
      await expect(general).toHaveCount(0);
      await showCard(page, WATER_CARD.title);
      await runByName(app, page, "share.card", m.commandShareCard());
      const title = m.shareCardTitleCards({ count: 1 });
      await expect(shownCard(page, title)).toBeVisible();
      await expect(cardBody(page, title).locator("[data-share-shows]")).toContainText(
        WATER_CARD.title,
      );
      [declinedShareCard] = await openShareCards(page);
      await pressKey(
        shownEntry(page).locator("[data-card-actions] button", { hasText: m.shareCardNotNow() }),
        "Enter",
      );
      await expectNoCard(page, title);
      expect((await links(page)).links).toHaveLength(1);
    });

    let cardLink = "";
    await test.step("picked-cards: Share this card makes a link that shows that card alone", async () => {
      await showCard(page, ROWS_CARD.title);
      await runByName(app, page, "share.card", m.commandShareCard());
      const title = m.shareCardTitleCards({ count: 1 });
      await expect(shownCard(page, title)).toBeVisible();
      const body = cardBody(page, title);
      await expect(body.locator("[data-share-shows]")).toContainText(ROWS_CARD.title);
      const forWhom = body.locator(`input[name="${SHARE_CARD_FIELDS.forWhom}"]`);
      await focusOn(forWhom);
      await typeInto(forWhom, FOR_CARD);
      await pressWindowKey(app, "1", ["meta"]);
      await expectNoCard(page, title);
      await expect(rows).toHaveCount(2);
      // Newest first, with its Copy link taking the keyboard.
      await expect(rows.first()).toContainText(m.settingsShareLinksFor({ name: FOR_CARD }));
      await expect(rows.first()).toContainText(m.settingsShareLinksCards({ count: 1 }));
      const copy = rowFor(FOR_CARD).locator("[data-share-link-copy]");
      await expect(copy).toBeFocused();
      await pressKey(copy, "Enter");
      await expect.poll(copied).not.toBe(projectLink);
      cardLink = await copied();
      expect(cardLink).toMatch(LINK);

      const outsidePage = outside.page;
      expect(await statusOf(outsidePage, cardLink)).toBe(200);
      await expect(outsidePage.locator("[data-share-card]")).toHaveCount(1);
      await expect(outsidePage.locator(`[data-share-card="${ROWS_CARD.id}"]`)).toContainText(
        ROWS_CARD.title,
      );
      expect(await statusOf(outsidePage, new URL(`c/${ROWS_CARD.id}`, cardLink).href)).toBe(200);
      for (const card of [WATER_CARD, SCRIPT_CARD, FERRY_CARD])
        expect(await statusOf(outsidePage, new URL(`c/${card.id}`, cardLink).href)).toBe(404);
    });

    await test.step("opens-count and remove-link: Remove by keys ends a link at once; opens count only its own page", async () => {
      const outsidePage = outside.page;
      // The card link's front page opened twice; a wrong key's page is not one of its opens.
      expect(await statusOf(outsidePage, cardLink)).toBe(200);
      const wrongKey = cardLink.replace(LINK, (whole, key: string) =>
        whole.replace(key, `${key.slice(0, -1)}${key.endsWith("A") ? "B" : "A"}`),
      );
      expect(await statusOf(outsidePage, wrongKey)).toBe(404);

      const remove = rowFor(FOR_PROJECT).locator("[data-share-link-remove]");
      await pressKey(remove, "Enter");
      await expect(rows).toHaveCount(1);
      await expect(rowFor(FOR_PROJECT)).toHaveCount(0);
      expect(await statusOf(outsidePage, projectLink)).toBe(404);
      expect(await statusOf(outsidePage, new URL(`c/${ROWS_CARD.id}`, projectLink).href)).toBe(404);
      expect(await statusOf(outsidePage, cardLink)).toBe(200);

      // That last open makes three; Remove read the list afresh before it.
      const [kept] = (await links(page)).links;
      expect(kept).toMatchObject({ forWhom: FOR_CARD, opens: 3 });
      expect(kept?.lastOpenedAt).toEqual(expect.any(Number));
      const [before, after] = m
        .settingsShareLinksOpened({ count: 2, when: "\u0000" })
        .split("\u0000") as [string, string];
      await expect(rowFor(FOR_CARD).locator("[data-share-link-meta]")).toHaveText(
        new RegExp(
          `^${escaped(`${m.shareCardLastsUntilRemoved()} · ${before}`)}.+${escaped(after)}$`,
        ),
      );
    });

    await test.step("remove-link: no file the app keeps or logs, past the links' own, holds a link's key", async () => {
      const keys = [projectLink, cardLink].map((link) => LINK.exec(link)?.[1] as string);
      const own = join(userDataDir, "shares") + sep;
      const files = [...savedText(userDataDir), ...savedText(launched.diagnosticsDir)];
      // The kept link's own file holds its key, so the search finds a key where one is.
      expect(
        files.some(({ file, text }) => file.startsWith(own) && text.includes(keys[1] as string)),
      ).toBe(true);
      const holding = files
        .filter(({ file }) => !file.startsWith(own))
        .filter(({ text }) => keys.some((key) => text.includes(key)))
        .map(({ file }) => file);
      expect(holding).toEqual([]);
    });

    await test.step("remove-link: Copy link on a link removed elsewhere says so in the app's words and drops its row", async () => {
      // The share-links review: Settings stayed open while the link went,
      // and Copy link showed Electron's English invoke error.
      const [kept] = (await links(page)).links;
      expect(kept?.forWhom).toBe(FOR_CARD);
      await page.evaluate((id) => window.infinitary.shares.remove(id), kept?.id as string);
      await expect(rows).toHaveCount(1);
      await pressKey(rowFor(FOR_CARD).locator("[data-share-link-copy]"), "Enter");
      await expect(general.locator("[data-share-links-error]")).toHaveText(
        m.settingsShareLinksCouldNotCopy(),
      );
      await expect(rows).toHaveCount(0);
      await expect(general.locator("[data-share-links-empty]")).toBeVisible();
    });

    await test.step("keyboard: Share this card with no card shown is refused, and nothing goes up", async () => {
      await pressWindowKey(app, "Escape");
      await expect(general).toHaveCount(0);
      await closeOpenCards(page);
      await refusedByName(app, page, "share.card", m.commandShareCard(), m.refuseNoCardIsShown());
      expect(await openShareCards(page)).toEqual([]);
      expect((await links(page)).links).toEqual([]);
    });

    await test.step("keyboard: Share this card on a closed app notice is refused, and nothing goes up", async () => {
      // The share-links review: the core refused the notice and the window only logged it.
      const notice = declinedShareCard as string;
      await page.evaluate((id) => window.infinitary.cards.showPast(id), notice);
      await expect(page.locator(`[data-past-card="${notice}"]`)).toHaveAttribute(
        "data-past-card-author",
        "host",
      );
      await refusedByName(
        app,
        page,
        "share.card",
        m.commandShareCard(),
        m.refuseShowACardToShare(),
      );
      expect(await openShareCards(page)).toEqual([]);
    });
  } finally {
    await outside.close();
    await launched.close();
    store.close();
  }
});

function escaped(words: string): string {
  return words.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

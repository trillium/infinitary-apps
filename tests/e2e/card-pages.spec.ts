import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium, expect, test } from "@playwright/test";
import { CARD_PAGES_FILE, CardPageStore } from "../../src/core/cardPages/cardPageStore";
import { CardStore } from "../../src/core/storage/cardStore";
import { openDatabase } from "../../src/core/storage/db";
import { seedTask } from "../../src/core/tasks/seedTask";
import { TaskService } from "../../src/core/tasks/taskService";
import { CARD_PAGE_KEY_HEADER, cardPageNoteId } from "../../src/shared/cardPages";
import type { Card } from "../../src/shared/cards";
import * as m from "../../src/shared/i18n/messages.generated";
import { scratchDir } from "../helpers/scratchDirs";
import { cardPageBody } from "./frames";
import { type GitHubStub, STUB_OPEN_ISSUE, seedGitHubSignIn, startGitHubStub } from "./githubStub";
import { type LaunchedApp, launchApp } from "./launch";
import { seedProject } from "./projectSeed";
import { promptInput } from "./prompt";
import {
  CARD_PAGE_ASK,
  CARD_PAGE_GATHER,
  CONSENT_TITLE,
  CONSENT_YES,
  cardPagesFirstmate,
  GATHERED_TITLE,
  STEP_DONE,
  STEP_TITLE,
} from "./scenarios/cardPages";
import {
  KEPT_REPLY,
  KEPT_REPLY_CARD_TITLE,
  keptWriteCrew,
  keptWriteFirstmate,
  SEND_ON_CLICK,
} from "./scenarios/keptWriteYes";
import { showCard, shownCard } from "./stack";

/**
 * FORK-496 (docs/card-pages.md): a gathered page, opened from its note,
 * decides its cards as the captain.
 *
 * - Promised result: Open the page answers an address whose page draws the
 *   two gathered cards; a reply there joins the card's thread marked From
 *   the card page; its Merge button merges the branch and closes the task.
 * - Also walked: a card outside the page's set answers the same 404 as a
 *   wrong key; a missed required question keeps the other picks; Enter in a
 *   field decides nothing.
 * - Also walked (the captain's "every authoritative decision"): the first
 *   mate's own gather_cards call makes a page, the note's Open the page in the
 *   window hands its address to the browser, and there a kept write, a
 *   consent, a step only the captain can do and a discard are each pressed
 *   until the page's last card is closed and still shown.
 * - Not walked here: the door's peer, Host and Origin checks, the eight-page
 *   limit, a stale card and secrets (src/core/cardPages/*.test.ts).
 * - Data: a real repository with a task's branch, its merge card, a second
 *   decision, a third outside the page, and a page made by the store's writer;
 *   for the second page, meterlab on the GitHub stand-in and a task to
 *   discard. The first mate and crew are scripted.
 * - Completion signal: the page's own words, the branch on main and the task.
 * - Platform prerequisites: git; the hermetic launcher and Playwright's Chromium.
 * - Shared resources: the page's port, which falls back to a free one.
 */

const MERGE_TITLE = "The work is ready";
const PAGE_TITLE = "Two to decide";
const QUESTIONS =
  "<p>The docs site build passed. Deploy it now or after the release.</p>" +
  '<fieldset required><legend>Which release?</legend><label><input type="radio" name="release" value="next" required> The next one</label>' +
  '<label><input type="radio" name="release" value="write-in" data-inf-write-in> Something else</label></fieldset>' +
  '<fieldset><legend>Which pages?</legend><label><input type="checkbox" name="pages" value="guides"> The guides</label>' +
  '<label><input type="checkbox" name="pages" value="reference"> The reference</label></fieldset>';
const question = (id: string, title: string, at: number): Card => ({
  id,
  title,
  author: "firstmate",
  meta: "firstmate",
  status: "ready",
  priority: 10,
  createdAt: at,
  body: QUESTIONS,
  actions: [
    { id: "later", label: "After the release", variant: "secondary" },
    { id: "deploy", label: "Deploy now", variant: "primary", default: true },
  ],
});

let launched: LaunchedApp | undefined;
let github: GitHubStub | undefined;
test.afterEach(async () => {
  await launched?.close();
  launched = undefined;
  await github?.close();
  github = undefined;
});

test("a gathered page replies and merges as the captain, and refuses a card outside it", async () => {
  test.setTimeout(180_000);
  const userDataDir = scratchDir("infinitary-card-pages-");
  const taskId = "pagetask";
  const repoDir = join(userDataDir, "repo");
  const worktreeDir = join(userDataDir, "worktree");
  const branch = `fm/task-${taskId}`;
  const git = (...args: string[]) => execFileSync("git", args, { stdio: "pipe" }).toString();
  git("init", "--initial-branch=main", repoDir);
  git("-C", repoDir, "config", "user.name", "Test");
  git("-C", repoDir, "config", "user.email", "test@localhost");
  git("-C", repoDir, "commit", "--allow-empty", "-m", "init");
  git("-C", repoDir, "worktree", "add", "-b", branch, worktreeDir);
  // e2e-fixture: input -- Author the real project file this journey commits and merges.
  writeFileSync(join(worktreeDir, "feature.txt"), "The crewmate's work.\n");
  git("-C", worktreeDir, "add", "feature.txt");
  git("-C", worktreeDir, "commit", "-m", "feat: the crewmate's work");

  const db = openDatabase(userDataDir);
  try {
    seedTask(new TaskService({ db, strict: true }), {
      id: taskId,
      title: "Land the branch",
      status: "idle",
      repoDir,
      worktreeDir,
      branch,
    });
    const store = new CardStore(db);
    store.upsert({
      id: `card-${taskId}-1`,
      taskId,
      author: "crewmate",
      priority: 30,
      title: MERGE_TITLE,
      meta: "crewmate 1",
      body: "<p>The work is ready to merge.</p>",
      status: "ready",
      createdAt: Date.now(),
      actions: [
        {
          id: "land-it",
          label: "Merge the branch",
          variant: "primary",
          default: true,
          effect: { kind: "merge", after: "close" },
        },
      ],
    });
    store.upsert(question("card-docs-deploy", "Deploy the docs site", Date.now() + 1));
    store.upsert(question("card-outside", "Choose the release window", Date.now() + 2));
  } finally {
    db.close();
  }
  const pageId = "pg-0123456789ab";
  new CardPageStore(userDataDir).create({
    id: pageId,
    title: PAGE_TITLE,
    cardIds: [`card-${taskId}-1`, "card-docs-deploy"],
    taskId: "firstmate",
    madeAt: Date.now(),
  });

  launched = await launchApp({ userDataDir, withMockProvider: true });
  const { page } = launched;
  await expect(shownCard(page, MERGE_TITLE)).toBeVisible();

  // The note's own button answers the address; the host shell would hand it to a browser.
  let address = "";
  await expect
    .poll(async () => {
      const pressed = await page.evaluate(
        (note) => window.infinitary.cards.act(note, "open-card-page", "chrome"),
        cardPageNoteId(pageId),
      );
      const effect = pressed.effect;
      address = effect?.kind === "open" ? (effect.cardPage?.address ?? "") : "";
      return address;
    })
    .toMatch(new RegExp(`/c/${pageId}#key=`));
  const asked = new URL(address);
  // This computer's own loopback reaches the same listener whether or not it has a tailnet.
  asked.hostname = "127.0.0.1";

  const browser = await chromium.launch();
  try {
    const view = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    await view.goto(asked.href);
    await expect(view.getByRole("heading", { name: PAGE_TITLE })).toBeVisible();
    await expect(view.getByRole("heading", { name: MERGE_TITLE })).toBeVisible();
    await expect(view.getByRole("heading", { name: "Choose the release window" })).toHaveCount(0);
    // The key left the address bar.
    expect(new URL(view.url()).hash).toBe("");

    const key = JSON.parse(readFileSync(join(userDataDir, CARD_PAGES_FILE), "utf8")).pages[0]
      .key as string;
    const read = async (path: string, presented: string) => {
      const answer = await fetch(`${asked.origin}/api/${pageId}${path}`, {
        headers: { [CARD_PAGE_KEY_HEADER]: presented },
      });
      return [answer.status, await answer.text()];
    };
    expect(await read("/c/card-outside", key)).toEqual([404, "Not found\n"]);
    expect(await read("/c/card-docs-deploy", "not-the-key")).toEqual([404, "Not found\n"]);

    const deploy = view.locator('[data-card="card-docs-deploy"]');
    await deploy.getByRole("textbox", { name: m.noticeReply() }).fill("Which release is this?");
    await deploy.getByRole("button", { name: m.cardPageReplySend() }).click();
    await expect(deploy.getByText("Which release is this?")).toBeVisible();
    await expect(deploy.getByText(m.cardThreadFromCardPage())).toBeVisible();

    // A missed required question keeps what was picked, and Enter sends nothing.
    await deploy.getByRole("checkbox", { name: "The guides" }).check();
    await deploy.getByRole("button", { name: "Deploy now" }).click();
    await expect(deploy.getByText(m.cardPageMissing({ questions: "release" }))).toBeVisible();
    await expect(deploy.getByRole("checkbox", { name: "The guides" })).toBeChecked();
    const written = deploy.getByRole("textbox", { name: m.clientAnswerSomethingElse() });
    await written.fill("After the holidays");
    let presses = 0;
    view.on("request", (request) => {
      if (request.url().endsWith("/press")) presses += 1;
    });
    await written.press("Enter");
    // A round trip to the tab, after which any request it had made is reported.
    await view.evaluate(() => 0);
    expect(presses).toBe(0);

    const merge = view.locator(`[data-card="card-${taskId}-1"]`);
    await merge.getByRole("button", { name: "Merge the branch" }).click();
    await expect(merge.getByText(m.cardPageClosedChose({ label: "Merge the branch" }))).toBeVisible(
      { timeout: 30_000 },
    );
    await expect
      .poll(() => page.evaluate((id) => window.infinitary.tasks.detail(id), taskId), {
        timeout: 30_000,
      })
      .toMatchObject({ status: "done", closedReason: "landed" });
    expect(git("-C", repoDir, "log", "--oneline", "main")).toContain("the crewmate's work");
  } finally {
    await browser.close();
  }
});

const DISCARD_TITLE = "Drop the experiment?";

test("a page the first mate gathers presses a kept write, a consent, a step and a discard", async () => {
  test.setTimeout(4 * 60_000);
  const userDataDir = scratchDir("infinitary-card-pages-every-");
  const git = (...args: string[]) => execFileSync("git", args, { stdio: "pipe" }).toString().trim();
  const origin = "https://github.com/octo/meterlab.git";
  const bare = join(userDataDir, "github-meterlab.git");
  git("init", "--bare", "--initial-branch=main", bare);
  const meterlab = join(userDataDir, "meterlab");
  git("init", "--initial-branch=main", meterlab);
  git("-C", meterlab, "config", "user.name", "Test");
  git("-C", meterlab, "config", "user.email", "test@localhost");
  git("-C", meterlab, "commit", "--allow-empty", "-m", "init");
  git("-C", meterlab, "remote", "add", "origin", origin);
  git("-C", meterlab, "config", `url.${bare}.insteadOf`, origin);
  git("-C", meterlab, "push", "origin", "HEAD:refs/heads/main");
  const experiment = join(userDataDir, "experiment");
  git("-C", meterlab, "worktree", "add", "-b", "fm/task-dropped", experiment);

  const db = openDatabase(userDataDir);
  try {
    seedProject(db, {
      id: "repo-meterlab",
      path: meterlab,
      name: "meterlab",
      setupKind: "clone",
      origin,
      runsOn: null,
      delivery: "direct-pr",
      rigor: "quick",
      addedAt: 1,
    });
    seedTask(new TaskService({ db, strict: true }), {
      id: "dropped",
      title: "Try the experiment",
      status: "idle",
      repoDir: meterlab,
      worktreeDir: experiment,
      branch: "fm/task-dropped",
    });
    new CardStore(db).upsert({
      id: "card-dropped-1",
      taskId: "dropped",
      author: "crewmate",
      priority: 30,
      title: DISCARD_TITLE,
      meta: "crewmate 1",
      body: "<p>The experiment did not pay off.</p>",
      status: "ready",
      createdAt: Date.now(),
      actions: [
        {
          id: "drop-it",
          label: "Discard the work",
          danger: true,
          effect: { kind: "settle", mode: "discard" },
        },
      ],
    });
  } finally {
    db.close();
  }
  seedGitHubSignIn(userDataDir);
  github = await startGitHubStub();
  github.setProjects([
    { fullName: "octo/meterlab", private: true, updatedAt: "2026-09-22T10:00:00Z" },
  ]);
  launched = await launchApp({
    userDataDir,
    withMockProvider: true,
    scenarios: [cardPagesFirstmate, keptWriteFirstmate, keptWriteCrew],
    env: github.env,
  });
  const { app, page } = launched;
  const send = async (words: string) => {
    const input = promptInput(page);
    await input.click();
    await input.fill(words);
    await input.press("Enter");
  };
  const ids = new Map<string, string>();
  const titles = [KEPT_REPLY_CARD_TITLE, CONSENT_TITLE, STEP_TITLE, DISCARD_TITLE];
  await send(SEND_ON_CLICK.ask);
  await send(CARD_PAGE_ASK);
  await expect
    .poll(
      async () => {
        for (const card of await page.evaluate(() => window.infinitary.cards.list()))
          if (titles.includes(card.title)) ids.set(card.title, card.id);
        return titles.filter((title) => !ids.has(title));
      },
      { timeout: 90_000 },
    )
    .toEqual([]);

  await send(`${CARD_PAGE_GATHER} ${titles.map((title) => ids.get(title)).join(",")}`);
  const note = shownCard(page, m.cardPageNoteTitle({ title: GATHERED_TITLE }));
  await expect
    .poll(
      async () =>
        (await page.evaluate(() => window.infinitary.cards.list())).map((card) => card.title),
      { timeout: 45_000 },
    )
    .toContain(m.cardPageNoteTitle({ title: GATHERED_TITLE }));
  // Stands in for the system's browser, keeping the address it is handed.
  await app.evaluate(({ shell }) => {
    shell.openExternal = async (url: string) => {
      (globalThis as { openedPage?: string }).openedPage = url;
    };
  });
  await showCard(page, m.cardPageNoteTitle({ title: GATHERED_TITLE }));
  await note.getByRole("button", { name: m.cardPageOpen() }).click();
  const opened = () => app.evaluate(() => (globalThis as { openedPage?: string }).openedPage ?? "");
  await expect.poll(opened).toMatch(/\/c\/pg-[0-9a-f]{12}#key=/);
  const asked = new URL(await opened());
  asked.hostname = "127.0.0.1";

  const browser = await chromium.launch();
  try {
    const view = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    await view.goto(asked.href);
    const section = (title: string) => view.locator(`[data-card="${ids.get(title)}"]`);
    const picture = cardPageBody(section(CONSENT_TITLE)).getByRole("img", {
      name: "The release notes",
    });
    await expect
      .poll(() => picture.evaluate((one) => (one as HTMLImageElement).naturalWidth))
      .toBeGreaterThan(0);
    const decide = async (title: string, label: string) => {
      await section(title).locator("button[name]").filter({ hasText: label }).click();
      await expect(section(title).getByText(m.cardPageClosedChose({ label }))).toBeVisible({
        timeout: 30_000,
      });
    };

    await section(KEPT_REPLY_CARD_TITLE).locator('button[value="send"]').click();
    await expect
      .poll(() => github?.commentsOn(STUB_OPEN_ISSUE), { timeout: 60_000 })
      .toEqual([KEPT_REPLY]);
    await decide(CONSENT_TITLE, CONSENT_YES);
    await decide(STEP_TITLE, STEP_DONE);
    // The page's last open card: it ends the page, which still shows how this one ended.
    await decide(DISCARD_TITLE, "Discard the work");
    await expect.poll(() => existsSync(experiment), { timeout: 30_000 }).toBe(false);
    await expect(section(CONSENT_TITLE)).toBeVisible();
  } finally {
    await browser.close();
  }
});

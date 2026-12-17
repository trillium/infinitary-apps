import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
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
import { type LaunchedApp, launchApp } from "./launch";
import { shownCard } from "./stack";

/**
 * FORK-496 (docs/card-pages.md): a gathered page, opened from its note,
 * decides its cards as the captain.
 *
 * - Promised result: Open the page answers an address whose page draws the
 *   two gathered cards; a reply there joins the card's thread marked From
 *   the card page; its Merge button merges the branch and closes the task.
 * - Also walked: a card outside the page's set answers the same 404 as a
 *   wrong key.
 * - Not walked here: the door's peer, Host and Origin checks, the eight-page
 *   limit, a stale card and secrets (src/core/cardPages/*.test.ts).
 * - Data: a real repository with a task's branch, its merge card, a second
 *   decision, a third outside the page, and a page made by the store's writer.
 * - Completion signal: the page's own words, the branch on main and the task.
 * - Platform prerequisites: git; the hermetic launcher and Playwright's Chromium.
 * - Shared resources: the page's port, which falls back to a free one.
 */

const MERGE_TITLE = "The work is ready";
const PAGE_TITLE = "Two to decide";
const question = (id: string, title: string, at: number): Card => ({
  id,
  title,
  author: "firstmate",
  meta: "firstmate",
  status: "ready",
  priority: 10,
  createdAt: at,
  body: "<p>The docs site build passed. Deploy it now or after the release.</p>",
  actions: [
    { id: "later", label: "After the release", variant: "secondary" },
    { id: "deploy", label: "Deploy now", variant: "primary", default: true },
  ],
});

let launched: LaunchedApp | undefined;
test.afterEach(async () => {
  await launched?.close();
  launched = undefined;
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

    const merge = view.locator(`[data-card="card-${taskId}-1"]`);
    await merge.getByRole("button", { name: "Merge the branch" }).click();
    await expect(
      merge.getByText(m.cardPageClosedChose({ label: "Merge the branch" })),
    ).toBeVisible({ timeout: 30_000 });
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

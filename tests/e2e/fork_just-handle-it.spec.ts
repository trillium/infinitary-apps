import { execFileSync } from "node:child_process";
import { test as base, expect } from "@playwright/test";
import { openDatabase } from "../../src/core/storage/db";
import { RepoRegistry } from "../../src/core/workspace/repoRegistry";
import { scratchDir } from "../helpers/scratchDirs";
import { type GitHubStub, seedGitHubSignIn, seedRepo, startGitHubStub } from "./githubStub";
import { type LaunchedApp, launchApp } from "./launch";
import { HANDLE_PROMPT_MARKER, SPAWN_PROMPT_MARKER } from "./mockProvider";
import { seedHostedOrigins, seedProject } from "./projectSeed";
import { promptInput } from "./prompt";
import { openRecordMore, pressRow, recordCard, recordFrame } from "./rails";
import {
  HANDLE_DECIDED,
  HANDLE_DECISION_TITLE,
  HANDLE_MERGE_TITLE,
  HANDLE_REASON,
  justHandleIt,
} from "./scenarios/fork_justHandleIt";
import { shownCard } from "./stack";
import { pressIn } from "./knowledgeBrowser";

/**
 * Just handle it, end to end in the app with the scripted provider as the
 * only stand-in (the captain's words: "do not hand me a card for this, just
 * handle it ... only come back to hand me the harder stuff").
 *
 * A task commissioned the way a request saying "just handle it" commissions
 * it reads Just handle it from the task; its crewmate's reasonless decision
 * card is refused and the card that names a reason waits on the stack with
 * it drawn in the head; and the task's merge reads on only in a project the
 * signed-in person owns. The local GitHub stand-in records each merge the
 * app asks for, so "nothing merged" is read off the forge.
 */
const test = base.extend<{ owned: boolean }>({ owned: [false, { option: true }] });
const REPO_NAME = "meterlab";
const TITLE = `${REPO_NAME} ${HANDLE_PROMPT_MARKER}`;
const CHANGE = { number: 71, title: "fix: pick the account", body: "The account is picked." };

let launched: LaunchedApp;
let github: GitHubStub;
let repoDir: string;

const git = (...args: string[]) =>
  execFileSync("git", ["-C", repoDir, ...args], { encoding: "utf8" }).trim();

test.beforeEach(async ({ owned }) => {
  const userDataDir = scratchDir("infinitary-handle-");
  repoDir = seedRepo(userDataDir).repoDir;
  github = await startGitHubStub();
  github.servePull(CHANGE);
  github.headOf((branch) => git("rev-parse", `refs/heads/${branch}`));
  seedGitHubSignIn(userDataDir);
  const db = openDatabase(userDataDir);
  seedProject(db, {
    id: "repo-meterlab",
    path: repoDir,
    name: REPO_NAME,
    setupKind: "clone",
    origin: "https://github.com/o/meterlab.git",
    runsOn: null,
    delivery: "direct-pr",
    rigor: "quick",
  });
  seedHostedOrigins(db, userDataDir);
  new RepoRegistry(db, userDataDir).setContributionOwned("repo-meterlab", owned);
  db.close();
  launched = await launchApp({
    scenarios: [justHandleIt],
    withMockProvider: true,
    userDataDir,
    env: github.env,
  });
});

test.afterEach(async () => {
  await launched.close();
  await github.close();
});

async function taskDetail() {
  const page = launched.page;
  const board = await page.evaluate(() => window.infinitary.tasks.board());
  const task = board.tasks.find((row) => row.title === TITLE);
  return task ? page.evaluate((id) => window.infinitary.tasks.detail(id), task.id) : null;
}

async function commission(): Promise<void> {
  const input = promptInput(launched.page);
  await input.click();
  await input.fill(`${SPAWN_PROMPT_MARKER} ${TITLE}`);
  await input.press("Enter");
}

test("a request that says just handle it starts its task on Just handle it, refuses a reasonless decision card and shows the reasoned one with its reason, and keeps the merge for the captain in a project they do not own", async () => {
  const { page } = launched;
  await commission();
  const decisionTitle = HANDLE_DECISION_TITLE(TITLE);
  await expect(shownCard(page, decisionTitle)).toBeVisible({ timeout: 30_000 });
  await expect(page.locator("[data-card-reason]").first()).toBeVisible();
  const cards = await page.evaluate(() => window.infinitary.cards.list());
  const decisions = cards.filter((card) => card.title === decisionTitle);
  expect(decisions.map((card) => card.reason)).toEqual([HANDLE_REASON]);
  expect(await taskDetail()).toMatchObject({
    decisionCards: { value: "handle", source: "task" },
  });
  await expect(page.getByRole("button", { name: "Use the work account" })).toBeVisible();

  const mergeTitle = HANDLE_MERGE_TITLE(TITLE);
  const merge = cards.find((card) => card.title === mergeTitle);
  expect(merge).toBeDefined();
  expect((await taskDetail())?.policies?.autonomy).toMatchObject({ value: false });
  expect(github.merges()).toEqual([]);
  await page.screenshot({ path: test.info().outputPath("handle-not-owned.png") });

  // The captain's ask: the task card's Details list what the crewmate decided, reachable by its disclosure.
  const key = (await taskDetail())?.key ?? "";
  await pressRow(page, key);
  await expect(recordCard(page)).toBeVisible();
  const record = recordFrame(page);
  await openRecordMore(page);
  const decided = record.locator('[data-record-section="decided"]');
  await expect(decided).toBeVisible();
  await pressIn(decided.locator(":scope > summary"));
  await expect(decided).toHaveAttribute("open", "");
  await expect(record.locator("[data-record-decided-count]")).toHaveText("1");
  const entry = record.locator("[data-record-decided-entry]");
  await expect(entry).toHaveCount(1);
  await expect(entry).toContainText(HANDLE_DECIDED.question);
  await expect(entry).toContainText(HANDLE_DECIDED.choice);
  await expect(entry).toContainText(HANDLE_DECIDED.change);
  await page.screenshot({ path: test.info().outputPath("handle-decided-row.png") });
});

test.describe("a project the signed-in person owns", () => {
  test.use({ owned: true });
  test("reads merging on for the task, so its own merge card goes to the app's merge instead of waiting for a click", async () => {
    const { page } = launched;
    await commission();
    await expect(shownCard(page, HANDLE_DECISION_TITLE(TITLE))).toBeVisible({ timeout: 30_000 });
    expect(await taskDetail()).toMatchObject({
      decisionCards: { value: "handle", source: "task" },
      policies: { autonomy: { value: true, source: "task" } },
    });
    // The app took the merge itself: the merge card holds no button of the captain's.
    await expect
      .poll(
        async () =>
          (await page.evaluate(() => window.infinitary.cards.list())).find(
            (card) => card.title === HANDLE_MERGE_TITLE(TITLE),
          )?.actions,
      )
      .toEqual([]);
    await page.screenshot({ path: test.info().outputPath("handle-owned.png") });
  });
});

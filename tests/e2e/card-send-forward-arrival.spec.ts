import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { claimLink } from "@core/devices/dial";
import { expect, type Page, test } from "@playwright/test";
import * as m from "@shared/i18n/messages.generated";
import { hostEnv } from "../../src/core/hostEnv";
import { CardStore } from "../../src/core/storage/cardStore";
import { openDatabase } from "../../src/core/storage/db";
import { seedTask } from "../../src/core/tasks/seedTask";
import { TaskService } from "../../src/core/tasks/taskService";
import { elsewhereWords } from "../../src/shared/projectFocus";
import { scratchDir } from "../helpers/scratchDirs";
import { launchApp } from "./launch";
import { seedProject } from "./projectSeed";
import { minimizeForLegacyView, showCard, shownCard } from "./stack";
import { pairStandInPhone } from "./standInPhone";
import { commandSearch, pressKey, pressWindowKey, runFromSearch } from "./windowKeys";

/**
 * INA-174's ask - "a button to send this card to the forefront of the
 * desktop app and vice versa. Any active card" - on the computer's arrival
 * half: a card sent to the computer is the shown card afterwards, whether
 * another card was in front, it was put aside, the list view was open or a
 * project focus held it back. The stand-in phone only pairs; the request is
 * made from the window. The e2e launch posts no notification, so only the
 * in-window arrival runs. The last test covers the show-on-phone command.
 */
const CARDS = [
  { id: "arrive-a", title: "Choose the launch window" },
  { id: "arrive-b", title: "Pick the release name" },
] as const;

function seed(userDataDir: string): void {
  const db = openDatabase(userDataDir);
  try {
    const tasks = new TaskService({ db, strict: true });
    const cards = new CardStore(db);
    CARDS.forEach((card, index) => {
      const task = seedTask(tasks, { id: `task-${card.id}`, title: card.title, status: "idle" });
      cards.upsert({
        id: card.id,
        taskId: task.id,
        author: "firstmate",
        meta: "firstmate",
        title: card.title,
        priority: 20,
        status: "ready",
        createdAt: Date.now() - (CARDS.length - index) * 600_000,
        body: `<p>${card.title}</p>`,
        actions: [{ id: "go", label: "Go ahead", default: true }],
      });
    });
  } finally {
    db.close();
  }
}

const sendToComputer = (page: Page, id: string) =>
  page.evaluate((cardId) => window.infinitary.cards.sendForward(cardId, "computer"), id);

async function pairPhone(page: Page): Promise<void> {
  const { link } = await page.evaluate(() => window.infinitary.devices.invite({ kind: "mac" }));
  await claimLink(link, { kind: "mac", name: "Kun's iPhone", system: "ios" });
}

test("a card sent to the computer comes to the front over the card in front", async () => {
  test.setTimeout(150_000);
  const userDataDir = scratchDir("infinitary-arrival-");
  seed(userDataDir);
  const app = await launchApp({ userDataDir });
  try {
    const { page } = app;
    await pairPhone(page);
    await showCard(page, CARDS[1].title);
    await expect(shownCard(page, CARDS[0].title)).toHaveCount(0);
    // The phone's press arrives as the request the phone makes: a view asks for the computer.
    const answer = await sendToComputer(page, CARDS[0].id);
    expect(answer).not.toHaveProperty("refusal");
    await expect(shownCard(page, CARDS[0].title)).toBeVisible();
    await expect(shownCard(page, CARDS[1].title)).toHaveCount(0);
  } finally {
    await app.close();
  }
});

test("a put-aside card sent to the computer returns to the front, in the list view too", async () => {
  test.setTimeout(150_000);
  const userDataDir = scratchDir("infinitary-arrival-aside-");
  seed(userDataDir);
  const app = await launchApp({ userDataDir });
  try {
    const { page } = app;
    await pairPhone(page);
    await showCard(page, CARDS[0].title);
    await minimizeForLegacyView(page, CARDS[0].title);
    expect(await sendToComputer(page, CARDS[0].id)).not.toHaveProperty("refusal");
    await expect(shownCard(page, CARDS[0].title)).toBeVisible();

    await page.locator('[data-card-view-switch="list"] button').click();
    await expect(page.locator("[data-card-list-resting]")).toBeVisible();
    await expect(shownCard(page, CARDS[0].title)).toHaveCount(0);
    expect(await sendToComputer(page, CARDS[0].id)).not.toHaveProperty("refusal");
    await expect(shownCard(page, CARDS[0].title)).toBeVisible();
  } finally {
    await app.close();
  }
});

test("the show-on-phone command refuses with no phone paired and sends once one is", async () => {
  test.setTimeout(150_000);
  const userDataDir = scratchDir("infinitary-arrival-command-");
  seed(userDataDir);
  const app = await launchApp({ userDataDir });
  let phoneToClose: Awaited<ReturnType<typeof pairStandInPhone>> | undefined;
  try {
    const { page } = app;
    await showCard(page, CARDS[0].title);
    // The search lists the command with the reason it cannot run; Enter on it leaves the search open.
    const search = commandSearch(page);
    await pressWindowKey(app.app, "k", ["meta"]);
    await expect(search.row("cards.show-on-phone")).toContainText(m.refuseNoPhoneIsPaired());
    const refused = search.row("cards.show-on-phone");
    for (
      let i = 0, rows = await search.rows.count();
      i < rows && (await refused.getAttribute("aria-selected")) !== "true";
      i++
    )
      await page.keyboard.press("ArrowDown");
    await expect(refused).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("Enter");
    await expect(search.dialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(search.dialog).toHaveCount(0);

    const phone = await pairStandInPhone(page);
    phoneToClose = phone;
    await phone.takePushes();
    const button = page.locator("[data-card-send-forward]");
    await expect(button).toHaveCount(1);
    await runFromSearch(app.app, page, "cards.show-on-phone");
    await expect(button).toHaveAttribute("data-card-send-forward", "sent");
  } finally {
    await phoneToClose?.close();
    await app.close();
  }
});

const FOCUS_CARDS = {
  shown: "Review the release checklist",
  held: "Review the pricing page",
} as const;

function seedProjects(userDataDir: string): void {
  const db = openDatabase(userDataDir);
  try {
    for (const [key, name] of [
      ["APP", "Desktop client"],
      ["WEB", "Website"],
    ] as const) {
      const path = join(userDataDir, key);
      const git = (...args: string[]) =>
        execFileSync("git", args, {
          env: hostEnv({
            HOME: userDataDir,
            GIT_CONFIG_GLOBAL: join(userDataDir, ".gitconfig"),
            GIT_CONFIG_NOSYSTEM: "1",
            GIT_CONFIG_COUNT: "0",
            GIT_CONFIG_PARAMETERS: undefined,
          }),
          stdio: "pipe",
        });
      git("init", "--initial-branch=main", path);
      git(
        "-C",
        path,
        "-c",
        "user.name=Test",
        "-c",
        "user.email=test@localhost",
        "-c",
        "commit.gpgSign=false",
        "-c",
        `core.hooksPath=${join(userDataDir, "disabled-hooks")}`,
        "commit",
        "--allow-empty",
        "-m",
        "Initial commit",
      );
      seedProject(db, { id: key, key, name, path, setupKind: "init" });
    }
    const tasks = new TaskService({ db, strict: true });
    const web = seedTask(tasks, {
      id: "pricing",
      title: "Refresh pricing",
      repoId: "WEB",
      status: "idle",
    });
    const store = new CardStore(db);
    store.upsert({
      id: "release-checklist",
      title: FOCUS_CARDS.shown,
      author: "firstmate",
      meta: "firstmate",
      body: "<p>The checklist covers the desktop and website releases.</p>",
      actions: [],
      status: "ready",
      priority: 50,
      createdAt: Date.now(),
    });
    store.upsert({
      id: "pricing-review",
      taskId: web.id,
      title: FOCUS_CARDS.held,
      author: "crewmate",
      meta: web.title,
      body: "<p>The annual price now sits beside the monthly price.</p>",
      actions: [{ id: "approve", label: "Approve the pricing page", default: true }],
      status: "ready",
      priority: 50,
      createdAt: Date.now() + 1,
    });
  } finally {
    db.close();
  }
}

test("a card of another project, held back by the project focus, comes to the front when sent", async () => {
  test.setTimeout(150_000);
  const userDataDir = scratchDir("infinitary-arrival-focus-");
  seedProjects(userDataDir);
  const app = await launchApp({ userDataDir });
  try {
    const { page } = app;
    await pairPhone(page);
    await showCard(page, FOCUS_CARDS.held);
    const pill = page.locator("[data-project-focus-pill]");
    await pressKey(pill, "Enter");
    await pressKey(page.locator('[data-project-focus-option="APP"]'), "Enter");
    await expect(pill).toHaveAttribute("data-pf-focused", "");
    await expect(page.locator("[data-project-focus-elsewhere]")).toHaveText(elsewhereWords(1));
    await expect(shownCard(page, FOCUS_CARDS.held)).toHaveCount(0);
    await expect(shownCard(page, FOCUS_CARDS.shown)).toBeVisible();
    expect(await sendToComputer(page, "pricing-review")).not.toHaveProperty("refusal");
    await expect(shownCard(page, FOCUS_CARDS.held)).toBeVisible();
  } finally {
    await app.close();
  }
});

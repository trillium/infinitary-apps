import { type ElectronApplication, expect, type Page, test } from "@playwright/test";
import { CardStore } from "../../src/core/storage/cardStore";
import { openDatabase } from "../../src/core/storage/db";
import { seedTask } from "../../src/core/tasks/seedTask";
import { TaskService } from "../../src/core/tasks/taskService";
import * as m from "../../src/shared/i18n/messages.generated";
import { scratchDir } from "../helpers/scratchDirs";
import { leaveSettings } from "./handoverCards";
import { askFirstmate, conversation } from "./lastTurn";
import { launchApp } from "./launch";
import { resizeWindow } from "./layout";
import { promptInput } from "./prompt";
import { shownCard } from "./stack";
import { taskTabs } from "./taskBrowser";
import { commandSearch, pressWindowKey, runFromSearch } from "./windowKeys";

// The captain's ask for Talon voice commands: the window's title says which view is showing,
// such as the conversation's Everything or Cards, in the format the captain was shown before
// the build, and Next tab and Previous tab, which Talon runs by name from command search, move
// between the tabs of the area the keyboard is in, Everything and Cards counting as two tabs.
// Under the standing rule that the fork ships each feature behind a switch on by default, both
// start on in Settings, Keyboard, and each switches its part off.

const seeds = [
  {
    id: "title-1",
    task: "Write the setup guide",
    title: "Approve the outline for the setup guide",
  },
  {
    id: "title-2",
    task: "Plan the payments work",
    title: "Which payment methods should the first release take?",
  },
] as const;

function seed(userDataDir: string): void {
  const db = openDatabase(userDataDir);
  const tasks = new TaskService({ db, strict: true });
  const cards = new CardStore(db);
  seeds.forEach((row, index) => {
    const task = seedTask(tasks, { id: `task-${row.id}`, title: row.task, status: "idle" });
    cards.upsert({
      id: row.id,
      title: row.title,
      body: `<p>${row.title}</p>`,
      author: "crewmate",
      meta: "crewmate",
      taskId: task.id,
      priority: 20,
      status: "ready",
      actions: [
        { id: "yes", label: "Approve", default: true },
        { id: "no", label: "Not now" },
      ],
      createdAt: Date.now() - (seeds.length - index) * 600_000,
    });
  });
  db.close();
}

const viewSwitch = (page: Page, to: "list" | "stack" | "conversation") =>
  page.locator(`[data-card-view-switch] [data-card-view="${to}"] button`);
/** The conversation's Everything or Cards pill, by its words. */
const viewPill = (page: Page, words: string) =>
  page
    .locator('[role="radiogroup"]', { has: page.locator('input[name="conversation-view"]') })
    .locator("label[data-grouped-pill]", { hasText: words });
const settingsTabs = (page: Page) => page.locator('[data-settings-tabs] [role="tab"]');
const settingsTabLabel = (page: Page, at: number) =>
  settingsTabs(page).nth(at).locator("[data-settings-tab-label]").innerText();

/**
 * The title of the window this page draws, as the system reads it, and the
 * page's own: the system's list of window titles holds it, and the page's
 * title is it. The card overlay's window, where it stands, keeps the app's name.
 */
async function expectTitle(app: ElectronApplication, page: Page, title: string): Promise<void> {
  await expect.poll(() => page.title()).toBe(title);
  await expect
    .poll(() =>
      app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((w) => w.getTitle())),
    )
    .toContain(title);
}

/**
 * Runs a command as a Talon file does: ⌘K, the command's name typed into
 * command search, and Enter on the row the name lights.
 */
async function runByName(
  app: ElectronApplication,
  page: Page,
  name: string,
  command: string,
): Promise<void> {
  const search = commandSearch(page);
  await pressWindowKey(app, "k", ["meta"]);
  await expect
    .poll(() => search.field.evaluate((field) => field.ownerDocument.activeElement === field))
    .toBe(true);
  await search.field.fill(name);
  await expect(search.row(command)).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Enter");
  await expect(search.dialog).toHaveCount(0);
}

/** The refusal command search shows beside a command typed by name, closed again after. */
async function refusalOf(app: ElectronApplication, page: Page, name: string, command: string) {
  const search = commandSearch(page);
  await pressWindowKey(app, "k", ["meta"]);
  await search.field.fill(name);
  const row = search.row(command);
  await expect(row).toBeVisible();
  const refusal =
    (await row.getAttribute("aria-disabled")) === "true"
      ? await row.locator("[data-command-refusal]").innerText()
      : null;
  await page.keyboard.press("Escape");
  await expect(search.dialog).toHaveCount(0);
  return refusal;
}

// biome-ignore lint/correctness/noEmptyPattern: Playwright fixture signature.
test("the window title names the view, and Next tab and Previous tab move between the area's tabs", async ({}) => {
  test.setTimeout(180_000);
  const userDataDir = scratchDir("infinitary-view-title-");
  seed(userDataDir);
  const launched = await launchApp({ userDataDir, withMockProvider: true });
  try {
    const { app, page } = launched;
    await expect(shownCard(page, seeds[0].title)).toBeVisible();
    await expectTitle(app, page, "Infinitary - Stack");

    await test.step("the conversation's Everything and Cards are two tabs, and the title says which shows", async () => {
      // A sent message opens the conversation on Everything, the drawing ahead of the store's view.
      await askFirstmate(page, "What is waiting on me?");
      await expect(conversation(page)).toHaveAttribute("data-conversation", "everything");
      await expectTitle(app, page, "Infinitary - Conversation - Everything");
      // Dictating into the message box, the captain moves between the views by voice.
      await promptInput(page).click();
      await runByName(app, page, "Next tab", "cards.next-tab");
      await expect(conversation(page)).toHaveAttribute("data-conversation", "cards");
      await expectTitle(app, page, "Infinitary - Conversation - Cards");
      await expect(promptInput(page)).toBeFocused();
      // Two tabs: Next tab goes round to Everything again, and Previous tab back to Cards.
      await runByName(app, page, "Next tab", "cards.next-tab");
      await expect(conversation(page)).toHaveAttribute("data-conversation", "everything");
      await runByName(app, page, "Previous tab", "cards.previous-tab");
      await expect(conversation(page)).toHaveAttribute("data-conversation", "cards");
      await expectTitle(app, page, "Infinitary - Conversation - Cards");
      await expect(promptInput(page)).toBeFocused();
      // A press on the view switch names its view too.
      await viewPill(page, m.shellConversationEverything()).click();
      await expect(conversation(page)).toHaveAttribute("data-conversation", "everything");
      await expectTitle(app, page, "Infinitary - Conversation - Everything");
    });

    await test.step("the list and the stack are named, and a task's own tabs keep Next tab", async () => {
      await viewSwitch(page, "list").click();
      await expectTitle(app, page, "Infinitary - List");
      await viewSwitch(page, "stack").click();
      await expect(shownCard(page, seeds[0].title)).toBeVisible();
      await expectTitle(app, page, "Infinitary - Stack");
      await runFromSearch(app, page, "cards.show-info");
      const { tabs, selected } = taskTabs(page);
      await expect(selected).toHaveText(m.taskTabInfo());
      await expectTitle(app, page, `Infinitary - Stack - ${m.taskTabInfo()}`);
      // The strip's order is the task's: Next tab shows the tab after Info, named by its fixed word.
      const kinds = await tabs.evaluateAll((all) =>
        all.map((tab) => tab.getAttribute("data-task-tab") ?? ""),
      );
      const next = kinds[(kinds.indexOf("info") + 1) % kinds.length] ?? "";
      const words: Record<string, string> = {
        timeline: m.taskTabTimeline(),
        cards: m.taskTabCards(),
        files: m.taskTabFiles(),
        activity: m.taskTabActivity(),
      };
      expect(Object.keys(words)).toContain(next);
      await runByName(app, page, "Next tab", "cards.next-tab");
      await expect(selected).toHaveAttribute("data-task-tab", next);
      await expectTitle(app, page, `Infinitary - Stack - ${words[next]}`);
      await runByName(app, page, "Previous tab", "cards.previous-tab");
      await expect(selected).toHaveText(m.taskTabInfo());
      await expectTitle(app, page, `Infinitary - Stack - ${m.taskTabInfo()}`);
      await page.keyboard.press("Escape");
      await expect(shownCard(page, seeds[0].title)).toBeVisible();
    });

    await test.step("Settings' tabs are the area's tabs, going round at either end", async () => {
      await pressWindowKey(app, ",", ["meta"]);
      await expect(settingsTabs(page).first()).toHaveAttribute("aria-selected", "true");
      await expectTitle(app, page, `Infinitary - Settings - ${await settingsTabLabel(page, 0)}`);
      await runByName(app, page, "Next tab", "cards.next-tab");
      await expect(settingsTabs(page).nth(1)).toHaveAttribute("aria-selected", "true");
      await expect(settingsTabs(page).nth(1)).toBeFocused();
      await expectTitle(app, page, `Infinitary - Settings - ${await settingsTabLabel(page, 1)}`);
      await runByName(app, page, "Previous tab", "cards.previous-tab");
      await runByName(app, page, "Previous tab", "cards.previous-tab");
      // Some tabs draw only once their facts arrive: the last one is read after they have.
      const last = settingsTabs(page).last();
      await expect(last).toHaveAttribute("aria-selected", "true");
      await expectTitle(
        app,
        page,
        `Infinitary - Settings - ${await last.locator("[data-settings-tab-label]").innerText()}`,
      );
    });

    await test.step("both switches start on in Settings, Keyboard, and each turns its part off and on", async () => {
      await page.getByRole("tab", { name: m.panelSettingsKeyboard(), exact: true }).click();
      await expectTitle(app, page, `Infinitary - Settings - ${m.panelSettingsKeyboard()}`);
      const titleSwitch = page.getByRole("switch", {
        name: m.settingsKeyboardWindowTitleNamesView(),
        exact: true,
      });
      const tabSwitch = page.getByRole("switch", {
        name: m.settingsKeyboardNextTabFollowsView(),
        exact: true,
      });
      await expect(titleSwitch).toHaveAttribute("aria-checked", "true");
      await expect(tabSwitch).toHaveAttribute("aria-checked", "true");
      await titleSwitch.click();
      await tabSwitch.click();
      await expectTitle(app, page, "Infinitary");
      // Off, Next tab is a task card's alone again, and Settings refuses it as before.
      expect(await refusalOf(app, page, "Next tab", "cards.next-tab")).toBe(
        m.refuseSettingsIsOpen(),
      );
      await expect
        .poll(() => page.evaluate(() => window.infinitary.settings.getAppearance()))
        .toMatchObject({ windowTitleNamesView: false, nextTabFollowsView: false });
      await leaveSettings(page);
      await viewSwitch(page, "conversation").click();
      await expect(conversation(page)).toBeVisible();
      await expectTitle(app, page, "Infinitary");
      expect(await refusalOf(app, page, "Next tab", "cards.next-tab")).toBe(
        m.refuseThisCardHasNoTabs(),
      );
      await pressWindowKey(app, ",", ["meta"]);
      await page.getByRole("tab", { name: m.panelSettingsKeyboard(), exact: true }).click();
      await titleSwitch.click();
      await tabSwitch.click();
      await expectTitle(app, page, `Infinitary - Settings - ${m.panelSettingsKeyboard()}`);
      expect(await refusalOf(app, page, "Next tab", "cards.next-tab")).toBeNull();
    });

    await test.step("views side by side: the title names the column the keyboard is in", async () => {
      await leaveSettings(page);
      await viewSwitch(page, "stack").click();
      await expect(conversation(page)).toHaveCount(0);
      await resizeWindow(app, page, { width: 1920, height: 1040 });
      await expect(page.locator('[data-view-column="list"]')).toBeVisible();
      await expectTitle(app, page, "Infinitary - Stack");
      // The conversation swaps in for the list, and the keyboard goes to it.
      await runFromSearch(app, page, "views.right");
      const column = page.locator('[data-view-column="conversation"]');
      await expect(column).toBeVisible();
      const drawn = column.locator("[data-conversation]");
      const word = (view: string | null) =>
        view === "cards" ? m.shellConversationCards() : m.shellConversationEverything();
      const before = await drawn.getAttribute("data-conversation");
      await expectTitle(app, page, `Infinitary - Conversation - ${word(before)}`);
      await runByName(app, page, "Next tab", "cards.next-tab");
      const after = before === "cards" ? "everything" : "cards";
      await expect(drawn).toHaveAttribute("data-conversation", after);
      await expectTitle(app, page, `Infinitary - Conversation - ${word(after)}`);
      // The keyboard back in the card's column: the title names the stack.
      await runFromSearch(app, page, "views.left");
      await expectTitle(app, page, "Infinitary - Stack");
    });
  } finally {
    await launched.close();
  }
});

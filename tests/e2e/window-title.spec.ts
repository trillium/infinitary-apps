import { type ElectronApplication, expect, type Page, test } from "@playwright/test";
import { CardStore } from "../../src/core/storage/cardStore";
import { openDatabase } from "../../src/core/storage/db";
import { seedTask } from "../../src/core/tasks/seedTask";
import { TaskService } from "../../src/core/tasks/taskService";
import { scratchDir } from "../helpers/scratchDirs";
import { launchApp } from "./launch";
import { readInMain } from "./mainProcess";
import { cardReply, showCard } from "./stack";
import { pressKey, pressWindowKey, runFromSearch } from "./windowKeys";

/**
 * The window title for other programs (INA-313's approved plan, part 1;
 * docs/keyboard.md, "The window title for other programs"): a program such
 * as voice control reads the main window's title to know where the person
 * is. Off by default, the title is `Infinitary`. Keyboard settings' switch,
 * reached by Tab and switched by Space, names Settings → Keyboard; a mouse
 * click on another Settings tab names that section; home, a decision card's
 * kind, its choices without the app's Decline, its id and its task's key
 * follow; ⇧⌘L names the card's reply as typed into; and the switch turned
 * off again leaves the title `Infinitary`.
 */

const TITLE = "Pick the release day";
const CARD = "card-window-title-release";

function seed(userDataDir: string): string {
  const db = openDatabase(userDataDir);
  try {
    const task = seedTask(new TaskService({ db, strict: true }), {
      id: "window-title-release",
      title: "Prepare the release notes",
      status: "queued",
      startPolicy: "on-request",
    });
    new CardStore(db).upsert({
      id: CARD,
      taskId: task.id,
      author: "crewmate",
      meta: "crewmate 1",
      priority: 20,
      title: TITLE,
      body: "<p>The notes are written. Pick the day they go out.</p>",
      status: "ready",
      createdAt: Date.now(),
      actions: [
        { id: "friday", label: "Friday", variant: "secondary" },
        { id: "monday", label: "Monday", variant: "primary", default: true },
      ],
    });
    return task.key;
  } finally {
    db.close();
  }
}

/** The main window's title, as the operating system gives it to other programs. */
async function windowTitle(app: ElectronApplication, page: Page): Promise<string> {
  const shown = await readInMain(() => app.browserWindow(page));
  return readInMain(() => shown.evaluate((window) => window.getTitle()));
}

test("the window title names Settings, the shown card and the typed-into reply while its switch is on", async () => {
  test.setTimeout(120_000);
  const userDataDir = scratchDir("infinitary-window-title-");
  const key = seed(userDataDir);
  const launched = await launchApp({ userDataDir, withMockProvider: true });
  try {
    const { app, page } = launched;
    const title = () => windowTitle(app, page);
    const typingMark = page.locator('[data-setting="keyboard-typing-mark"] [role="switch"]');
    const toggle = page.locator('[data-setting="keyboard-window-title"] [role="switch"]');

    await test.step("off on a new profile, the title is the app's name", async () => {
      await showCard(page, TITLE);
      expect(await title()).toBe("Infinitary");
    });

    await test.step("the switch, by Tab and Space, names Settings → Keyboard", async () => {
      await runFromSearch(app, page, "settings.keyboard");
      await pressKey(typingMark, "Tab");
      await expect(toggle).toBeFocused();
      await expect(toggle).toHaveAttribute("aria-checked", "false");
      await pressKey(toggle, " ");
      await expect(toggle).toHaveAttribute("aria-checked", "true");
      await expect
        .poll(title)
        .toBe(
          "Infinitary — inf:1 window:main view:settings settings:keyboard focus:settings typing:no",
        );
    });

    const appearance = page.getByRole("tab", { name: "Appearance", exact: true });
    await test.step("a mouse click on another Settings tab names that section", async () => {
      // Each held as a person holds a click, longer than the title's 50 ms settle.
      await page.getByRole("tab", { name: "Projects", exact: true }).click({ delay: 150 });
      await expect
        .poll(title)
        .toBe(
          "Infinitary — inf:1 window:main view:settings settings:projects focus:settings typing:no",
        );
      await appearance.click({ delay: 150 });
      await expect
        .poll(title)
        .toBe(
          "Infinitary — inf:1 window:main view:settings settings:appearance focus:settings typing:no",
        );
    });

    await test.step("home, the decision card's kind, two choices, id and task key follow", async () => {
      await pressKey(appearance, "Escape");
      await showCard(page, TITLE);
      await expect
        .poll(title)
        .toContain(
          `Infinitary — inf:1 window:main view:home shown:card kind:decision choices:2 card:${CARD} task:${key} focus:`,
        );
    });

    await test.step("⇧⌘L names the card's reply as typed into", async () => {
      await pressWindowKey(app, "l", ["meta", "shift"]);
      await expect(cardReply(page).field).toBeFocused();
      await expect
        .poll(title)
        .toBe(
          `Infinitary — inf:1 window:main view:home shown:card kind:decision choices:2 card:${CARD} task:${key} focus:reply typing:yes`,
        );
    });

    await test.step("the switch turned off leaves the title the app's name", async () => {
      await runFromSearch(app, page, "settings.keyboard");
      await pressKey(toggle, " ");
      await expect(toggle).toHaveAttribute("aria-checked", "false");
      await expect.poll(title).toBe("Infinitary");
    });
  } finally {
    await launched.close();
  }
});

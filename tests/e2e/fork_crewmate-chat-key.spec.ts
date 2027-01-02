import { type ElectronApplication, expect, type Locator, type Page, test } from "@playwright/test";
import { CardStore } from "../../src/core/storage/cardStore";
import { openDatabase } from "../../src/core/storage/db";
import { seedTask } from "../../src/core/tasks/seedTask";
import { TaskService } from "../../src/core/tasks/taskService";
import * as m from "../../src/shared/i18n/messages.generated";
import { CREWMATE_TAB_VIA } from "../../src/shared/provenance";
import type { TaskDetail } from "../../src/shared/tasks";
import { scratchDir } from "../helpers/scratchDirs";
import { cardsArrived } from "./cardArrival";
import { launchClaudeCrew } from "./claudeCrew";
import { crewComposer, crewmateView } from "./crewmateTab";
import { CLAUDE_CREW_PROMPT_MARKER } from "./crewScripts";
import { leaveConversation } from "./lastTurn";
import { launchApp } from "./launch";
import { SPAWN_PROMPT_MARKER } from "./mockProvider";
import { promptInput } from "./prompt";
import { openGroup, pressRow, recordCard, taskKey } from "./rails";
import { cardReply, shownCard } from "./stack";
import { MAC_ONLY_TAG } from "./tags";
import { taskTabs } from "./taskBrowser";
import { seedCrewTranscript } from "./transcriptFixtures";
import {
  commandSearch,
  focusOn,
  pressWindowKey,
  runFromSearch,
  typeInto,
  untilFocused,
} from "./windowKeys";

/**
 * The captain's ask that a spoken "chat" reach a task card's Crewmate box
 * (docs/keyboard.md, "Go to the card's reply"): Talon's chat presses Go to
 * the card's reply, which on a task's own card shows the Crewmate tab first
 * from Info or Timeline and puts the caret in the box that tells the crewmate
 * something, so the words that follow land there and Enter sends them; where
 * no such box is drawn the key does nothing. "change chat" and "change agent"
 * go to that box or the main message and empty it. A Keyboard switch, on by
 * default, turns the reach off.
 */

const TITLE = `count the portholes for the chat key ${CLAUDE_CREW_PROMPT_MARKER}`;
const SAID = "keep the toggle reachable with Tab too";
const DRAFT = "also check the dark theme";
const MAIN_WORDS = "what is left for the theme toggle";

/**
 * What Talon's chat command sends, as the captain's Talon file has it: Go to
 * the card's reply's key, a 100 ms wait, the words, and for a line ended
 * with a dictation ender a 50 ms wait and Enter. The events go through the
 * main process as a keyboard's do, with Talon's own waits between them, so
 * the words land wherever focus is when they arrive. Like every journey key
 * it waits for the shown card to finish arriving, which refuses its commands
 * until then (`cardsArrived`).
 */
async function sayChat(app: ElectronApplication, words: string, enter: boolean): Promise<void> {
  await cardsArrived(app);
  await app.evaluate(
    async ({ BrowserWindow }, said) => {
      const contents = BrowserWindow.getAllWindows().find((win) =>
        win.webContents.getURL().startsWith("file:"),
      )?.webContents;
      if (!contents) throw new Error("App window missing");
      const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
      // ⌘ on a Mac, Ctrl where Ctrl takes its place (docs/keyboard.md, "Keys on each system").
      const command = process.platform === "darwin" ? "meta" : "control";
      contents.sendInputEvent({ type: "keyDown", keyCode: "L", modifiers: [command, "shift"] });
      contents.sendInputEvent({ type: "keyUp", keyCode: "L", modifiers: [command, "shift"] });
      await wait(100);
      for (const letter of said.words) {
        const keyCode = letter === " " ? "Space" : letter;
        // A capital comes with Shift held, as a keyboard and Talon type it; without it the
        // key reads lowercase and only the char event carries the capital.
        const modifiers: Array<"shift"> = letter !== letter.toLowerCase() ? ["shift"] : [];
        contents.sendInputEvent({ type: "keyDown", keyCode, modifiers });
        contents.sendInputEvent({ type: "char", keyCode: letter, modifiers });
        contents.sendInputEvent({ type: "keyUp", keyCode, modifiers });
      }
      if (!said.enter) return;
      await wait(50);
      contents.sendInputEvent({ type: "keyDown", keyCode: "Enter" });
      contents.sendInputEvent({ type: "char", keyCode: "\r" });
      contents.sendInputEvent({ type: "keyUp", keyCode: "Enter" });
    },
    { words, enter },
  );
}

/** Go to the card's reply's own key, ⇧⌘L. */
const reply = (app: ElectronApplication) => pressWindowKey(app, "L", ["meta", "shift"]);

type StartOver = "focus.card-reply-clear" | "focus.main-message-clear";

/**
 * Runs a start-over command by its key where this system's keyboard has one,
 * a Mac's ⌃ beside the plain key's chord, else from command search, as a
 * person on Linux or Windows reaches it until they give it a key.
 */
async function startOver(app: ElectronApplication, page: Page, id: StartOver): Promise<void> {
  if (process.platform !== "darwin") return runFromSearch(app, page, id);
  await pressWindowKey(
    app,
    "L",
    id === "focus.card-reply-clear" ? ["control", "meta", "shift"] : ["control", "meta"],
  );
}

/** The reply keys' names in command search. */
const REPLY_KEYS = {
  "focus.card-reply": m.commandFocusCardReply,
  "focus.card-reply-clear": m.commandFocusCardReplyClear,
} as const;

/**
 * Whether command search lists `id` as refused where the window stands now. It opens on the
 * commands that can run, and offers one that cannot only to words that name it.
 */
async function refusedInSearch(
  app: ElectronApplication,
  page: Page,
  id: keyof typeof REPLY_KEYS,
): Promise<void> {
  const search = commandSearch(page);
  await pressWindowKey(app, "k", ["meta"]);
  await typeInto(search.field, REPLY_KEYS[id]());
  await expect(search.row(id)).toHaveAttribute("aria-disabled", "true");
  await page.keyboard.press("Escape");
  await expect(search.dialog).toHaveCount(0);
}

const detailOf = (page: Page, id: string): Promise<TaskDetail> =>
  page.evaluate((taskId) => window.infinitary.tasks.detail(taskId), id);

async function boardTask(page: Page, title: string): Promise<{ id: string; key: string }> {
  const key = await taskKey(page, title);
  const id = await page.evaluate(
    async (wanted) =>
      (await window.infinitary.tasks.board()).tasks.find((task) => task.key === wanted)?.id,
    key,
  );
  if (!id) throw new Error(`No task ${key} on the board.`);
  return { id, key };
}

/** The words the captain typed in the Crewmate tab, as the task's timeline recorded them. */
async function crewmateTabLines(page: Page, taskId: string): Promise<string[]> {
  return (await detailOf(page, taskId)).events
    .filter((event) => event.kind === "steered" && event.data?.via === CREWMATE_TAB_VIA)
    .map((event) => {
      const span = event.data?.words as { from: number; to: number } | undefined;
      return span ? event.text.slice(span.from, span.to) : "";
    });
}

const selectedTab = (page: Page): Locator => taskTabs(page).selected;

test("chat reaches a working crewmate's box from Info and Timeline, and change chat and change agent empty their box", async () => {
  test.setTimeout(180_000);
  const launched = await launchClaudeCrew();
  try {
    const { app, page, mockProvider } = launched;
    const input = promptInput(page);
    await expect(input).toBeEnabled({ timeout: 30_000 });
    await input.click();
    await input.fill(`${SPAWN_PROMPT_MARKER} ${TITLE}`);
    await input.press("Enter");
    await expect.poll(() => mockProvider?.heldRequests(), { timeout: 30_000 }).toBe(1);
    // The message brings the conversation up once the core has taken it, which can come after
    // the row press and cover the crewmate's record, so it is closed first.
    await leaveConversation(page);
    const task = await boardTask(page, TITLE);
    await pressRow(page, task.key);
    await expect(recordCard(page)).toHaveAttribute("data-task-record", task.id);
    await expect(selectedTab(page)).toHaveAttribute("data-task-tab", "info");
    const view = crewmateView(page, task.id);
    const field = crewComposer(view);

    await test.step("chat <words> with an ender on Info shows the Crewmate tab, and the words go to the crewmate", async () => {
      await sayChat(app, SAID, true);
      await expect(selectedTab(page)).toHaveAttribute("data-task-tab", "crewmate");
      await expect(view).toHaveAttribute("data-crew-state", "working");
      await expect.poll(() => crewmateTabLines(page, task.id)).toEqual([SAID]);
      await expect(field).toHaveValue("");
      await untilFocused(field);
      // Nothing went astray to the first mate's box.
      await expect(input).toHaveValue("");
    });

    await test.step("chat <words> on Timeline shows the Crewmate tab with the words in its box", async () => {
      await runFromSearch(app, page, "cards.show-timeline");
      await expect(selectedTab(page)).toHaveAttribute("data-task-tab", "timeline");
      await sayChat(app, DRAFT, false);
      await expect(selectedTab(page)).toHaveAttribute("data-task-tab", "crewmate");
      await expect(field).toHaveValue(DRAFT);
      await untilFocused(field);
    });

    await test.step("chat on the Crewmate tab puts the caret back in its box, the draft as it was", async () => {
      await focusOn(view.locator("[data-crew-log]"));
      await reply(app);
      await untilFocused(field);
      await expect(field).toHaveValue(DRAFT);
    });

    await test.step("change chat on Info shows the Crewmate tab with an empty box, and undo brings the words back", async () => {
      await runFromSearch(app, page, "cards.show-info");
      await expect(selectedTab(page)).toHaveAttribute("data-task-tab", "info");
      await startOver(app, page, "focus.card-reply-clear");
      await expect(selectedTab(page)).toHaveAttribute("data-task-tab", "crewmate");
      await untilFocused(field);
      await expect(field).toHaveValue("");
      await page.keyboard.press("ControlOrMeta+z");
      await expect(field).toHaveValue(DRAFT);
    });

    await test.step("change agent puts the caret in an empty main message", async () => {
      await focusOn(input);
      await typeInto(input, MAIN_WORDS, { insert: true });
      await expect(input).toHaveValue(MAIN_WORDS);
      await focusOn(view.locator("[data-crew-log]"));
      await startOver(app, page, "focus.main-message-clear");
      await untilFocused(input);
      await expect(input).toHaveValue("");
    });

    await test.step("with the Keyboard switch off, chat on Info does nothing", async () => {
      await runFromSearch(app, page, "settings.keyboard");
      const toggle = page.locator('[data-setting="reply-key-crewmate"] [role="switch"]');
      await expect(toggle).toBeChecked();
      await focusOn(toggle);
      await page.keyboard.press("Space");
      await expect(toggle).not.toBeChecked();
      await page.keyboard.press("Escape");
      await runFromSearch(app, page, "cards.show-info");
      await expect(selectedTab(page)).toHaveAttribute("data-task-tab", "info");
      await reply(app);
      // Search opens only after the window has handled the key before it, so the tab is read after.
      await refusedInSearch(app, page, "focus.card-reply");
      await expect(selectedTab(page)).toHaveAttribute("data-task-tab", "info");
    });
  } finally {
    await launched.close();
  }
});

/** A task the app boots into whose crewmate ran and whose task closed: its Crewmate tab draws no box. */
const CLOSED = "chat-key-closed";
/** A task no crewmate has started: it has no Crewmate tab. */
const WAITING = "chat-key-waiting";
const CARD = { id: "chat-key-card", title: "Which theme should the toggle start on?" };

function seededHome(): string {
  const userDataDir = scratchDir("infinitary-chat-key-");
  const db = openDatabase(userDataDir);
  try {
    const tasks = new TaskService({ db, strict: true });
    seedTask(tasks, {
      id: CLOSED,
      title: "Add a Theme toggle to Settings",
      intent: { goal: "Light and Dark from Settings.", userWords: "add a theme toggle" },
      status: "idle",
      worktreeDir: "/work/theme-toggle",
    });
    tasks.close(CLOSED, { status: "done", reason: "merged", actor: "host" });
    seedTask(tasks, {
      id: WAITING,
      title: "Write the theme toggle's release note",
      intent: { goal: "A release note for the toggle.", userWords: "write the release note" },
      status: "queued",
      startPolicy: "on-request",
    });
    new CardStore(db).upsert({
      id: CARD.id,
      author: "firstmate",
      meta: "firstmate",
      title: CARD.title,
      priority: 20,
      status: "ready",
      createdAt: Date.now(),
      body: "<p>The toggle can start on Light, Dark or the system's choice.</p>",
      actions: [{ id: "system", label: "Follow the system", default: true }],
    });
  } finally {
    db.close();
  }
  seedCrewTranscript(userDataDir, CLOSED, "5b1c2a3b-0e00-4bcd-8e11-2a6f0c9d7b31.jsonl", [
    {
      type: "user",
      sessionId: "5b1c2a3b-0e00-4bcd-8e11-2a6f0c9d7b31",
      isSidechain: false,
      uuid: "u0",
      timestamp: new Date(Date.now() - 60_000).toISOString(),
      message: { role: "user", content: "Goal: add a Theme toggle to Settings, Appearance." },
    },
  ]);
  return userDataDir;
}

// Tagged without a skip: Linux runs every step but the clear key's chord, which only a Mac has
// by default, so the Mac run is the one that proves that chord empties nothing on a no-box card.
test("chat leaves a card's own reply as it was, and does nothing where a task's card draws no Crewmate box", {
  tag: MAC_ONLY_TAG,
}, async () => {
  test.setTimeout(120_000);
  const launched = await launchApp({ userDataDir: seededHome(), withMockProvider: true });
  try {
    const { app, page } = launched;
    const input = promptInput(page);
    await expect(input).toBeEnabled({ timeout: 30_000 });

    await test.step("on a card that takes a reply, chat goes to the reply and change chat empties it", async () => {
      await expect(shownCard(page, CARD.title)).toBeVisible();
      const { field } = cardReply(page);
      await reply(app);
      await untilFocused(field);
      await typeInto(field, DRAFT);
      await startOver(app, page, "focus.card-reply-clear");
      await untilFocused(field);
      await expect(field).toHaveValue("");
    });

    for (const id of [CLOSED, WAITING]) {
      const closed = id === CLOSED;
      await test.step(`on ${closed ? "a closed task's" : "an unstarted task's"} card, chat and change chat change nothing`, async () => {
        await focusOn(input);
        await typeInto(input, MAIN_WORDS, { insert: true });
        const { key } = await detailOf(page, id);
        await openGroup(page, closed ? "landed" : "backlog");
        await pressRow(page, key);
        await expect(recordCard(page)).toHaveAttribute("data-task-record", id);
        // The closed task still shows its crewmate's session in a tab; the unstarted one has none.
        await expect(taskTabs(page).strip.locator('[data-task-tab="crewmate"]')).toHaveCount(
          closed ? 1 : 0,
        );
        await page.evaluate(() => document.activeElement?.setAttribute("data-chat-key-focus", ""));
        await reply(app);
        if (process.platform === "darwin") await startOver(app, page, "focus.card-reply-clear");
        // Search opens only after the window has handled the keys before it, and gives focus back
        // as it closes, so what follows reads the window after the keys.
        await refusedInSearch(app, page, "focus.card-reply");
        await refusedInSearch(app, page, "focus.card-reply-clear");
        await expect(recordCard(page)).toHaveAttribute("data-task-record", id);
        if (closed) await expect(selectedTab(page)).toHaveAttribute("data-task-tab", "info");
        expect(
          await page.evaluate(() => document.activeElement?.hasAttribute("data-chat-key-focus")),
        ).toBe(true);
        await expect(input).toHaveValue(MAIN_WORDS);
        await startOver(app, page, "focus.main-message-clear");
        await expect(input).toHaveValue("");
      });
    }
  } finally {
    await launched.close();
  }
});

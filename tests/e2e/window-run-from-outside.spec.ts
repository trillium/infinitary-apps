import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { INFINITARY_COMMAND } from "../../src/core/integrations";
import { HOST_CARD_PRIORITY } from "../../src/core/orchestrator/hostCards";
import { CardStore } from "../../src/core/storage/cardStore";
import { openDatabase } from "../../src/core/storage/db";
import { INBOX_WORDS } from "../../src/shared/integrations";
import { scratchDir } from "../helpers/scratchDirs";
import { cardsArrived } from "./cardArrival";
import { type LaunchedApp, launchApp } from "./launch";
import { settingsSection } from "./settings";
import { expectNoCard, shownCard } from "./stack";
import { focusOn, pressKey, runFromSearch } from "./windowKeys";

/**
 * The captain's outside command reaches this computer's window (docs/axi-commands.md,
 * "Infinitary from your terminal"; `infinitary-axi window`). The journey links the
 * command the way Settings does, runs it from a shell as a person's script would,
 * and reads the window's answer with the window open.
 *
 * - Promised result: `window commands` lists the window's commands, and `window run`
 *   of a command the list reports ready answers "ran" with the window open.
 *   Not walked here: the window closed answer ("no page"), which the window
 *   command's unit tests cover.
 * - Also walked: a card gone to by its id with `window run cards.go-to --target`, and
 *   its Done pressed from the command (`cards.done`); an unknown id exits 2 and an
 *   unknown screen exits 2, a screen with no live connection exits 1.
 * - Also walked: the Subscriptions tab draws the Claude setup-token folder section,
 *   one of the fork's own features.
 * - Data: two host notes, seeded for the card gone to by its id.
 * - Completion signal: the shell's answers, read from the command's output.
 * - Platform prerequisites: `/bin/sh`; the hermetic launcher only.
 * - Shared resources: none; the link goes into a scratch folder through
 *   `INFINITARY_INBOX_LINK_DIR`, never the real `/usr/local/bin`.
 */

let launched: LaunchedApp | undefined;
test.afterEach(async () => {
  await launched?.close();
  launched = undefined;
});

/**
 * The line Settings shows (`[data-inbox-line]`) run by `/bin/sh` as a person's
 * script runs it. The line names the scratch data folder with `INFINITARY_DATA`,
 * so the command reaches the launched app and never the runner's real folder.
 */
function run(line: string, args: string[]): Promise<{ stdout: string; exitCode: number }> {
  const path = (process.env.PATH ?? "")
    .split(":")
    .filter((entry) => !entry.includes("Infinitary"))
    .join(":");
  return new Promise((done) => {
    execFile(
      "/bin/sh",
      ["-c", `${line} ${args.join(" ")}`],
      { env: { PATH: path, HOME: process.env.HOME } },
      (error, stdout) =>
        done({ stdout, exitCode: error ? Number((error as { code?: number }).code ?? 1) : 0 }),
    );
  });
}

test("the outside command runs a window command with the window open", async () => {
  const linkDir = scratchDir("infinitary-window-link-");
  launched = await launchApp({
    withMockProvider: true,
    env: { INFINITARY_INBOX_LINK_DIR: linkDir },
  });
  const { app, page } = launched;

  // Link the command the way Settings does: the inbox's own link button.
  await runFromSearch(app, page, "settings.integrations");
  const integrations = settingsSection(page, "integrations");
  const toggle = integrations.getByRole("switch", { name: INBOX_WORDS.toggle });
  await focusOn(toggle);
  await pressKey(toggle, "Space");
  const link = integrations.getByRole("button", { name: INBOX_WORDS.link });
  await focusOn(link);
  await pressKey(link, "Enter");
  const linked = join(linkDir, INFINITARY_COMMAND);
  await expect.poll(() => existsSync(linked)).toBe(true);
  const line = (await integrations.locator("[data-inbox-line]").textContent()) ?? "";
  expect(line).toContain(INFINITARY_COMMAND);

  // The window is open: its commands list, and an outside run performs a command the list says is ready.
  // The list shows 50 rows unless --limit asks for more, and the whole catalog is longer.
  const listed = await run(line, ["window", "commands", "--limit", "500"]);
  expect(listed.exitCode).toBe(0);
  expect(listed.stdout).toContain("cards.show-cards");

  const ran = await run(line, ["window", "run", "regions.next"]);
  expect(ran.exitCode, ran.stdout).toBe(0);
  expect(ran.stdout).toContain("result: ran");

  // The Subscriptions tab draws the setup-token folder section the fork adds.
  await page.getByRole("tab", { name: "Intelligence", exact: true }).click();
  await expect(
    settingsSection(page, "subscriptions").locator("[data-claude-token-folder]"),
  ).toBeVisible();
});

/** Two notes the first mate shows; the second is the one a run goes to by its id. */
function seededNotes(): { userDataDir: string; first: string; second: string } {
  const userDataDir = scratchDir("infinitary-window-notes-");
  const db = openDatabase(userDataDir);
  const first = { id: "note-first", title: "A note shown first" };
  const second = { id: "note-second", title: "A note gone to by its id" };
  try {
    const store = new CardStore(db);
    for (const [at, note] of [first, second].entries())
      store.upsert({
        id: note.id,
        author: "host",
        priority: HOST_CARD_PRIORITY,
        title: note.title,
        meta: "Infinitary",
        body: `<p>${note.title}.</p>`,
        actions: [],
        status: "ready",
        createdAt: Date.now() + at,
      });
  } finally {
    db.close();
  }
  return { userDataDir, first: first.title, second: second.title };
}

test("the outside command goes to a card by its id and presses its Done", async () => {
  const linkDir = scratchDir("infinitary-window-link-");
  const seeded = seededNotes();
  launched = await launchApp({
    withMockProvider: true,
    userDataDir: seeded.userDataDir,
    env: { INFINITARY_INBOX_LINK_DIR: linkDir },
  });
  const { app, page } = launched;
  await runFromSearch(app, page, "settings.integrations");
  const integrations = settingsSection(page, "integrations");
  const toggle = integrations.getByRole("switch", { name: INBOX_WORDS.toggle });
  await focusOn(toggle);
  await pressKey(toggle, "Space");
  const link = integrations.getByRole("button", { name: INBOX_WORDS.link });
  await focusOn(link);
  await pressKey(link, "Enter");
  await expect.poll(() => existsSync(join(linkDir, INFINITARY_COMMAND))).toBe(true);
  const line = (await integrations.locator("[data-inbox-line]").textContent()) ?? "";

  // An id no card has is the caller's mistake: nothing moves, and the exit is 2.
  const wrong = await run(line, ["window", "run", "cards.go-to", "--target", "no-such-card"]);
  expect(wrong.exitCode, wrong.stdout).toBe(2);
  const nowhere = await run(line, ["window", "run", "cards.next", "--on", "no-such-screen"]);
  expect(nowhere.exitCode, nowhere.stdout).toBe(2);
  const shut = await run(line, ["window", "run", "cards.next", "--on", "iphone"]);
  expect(shut.exitCode, shut.stdout).toBe(1);
  expect(shut.stdout).toContain("Infinitary is not open on iphone.");

  // The second card is gone to by its id, and its Done leaves it while the first stays.
  const went = await run(line, ["window", "run", "cards.go-to", "--target", "note-second"]);
  expect(went.exitCode, went.stdout).toBe(0);
  await expect(shownCard(page, seeded.second)).toBeVisible();
  // A card refuses its commands while it is still arriving, from outside as from its key.
  await cardsArrived(app);
  const done = await run(line, ["window", "run", "cards.done"]);
  expect(done.exitCode, done.stdout).toBe(0);
  await expectNoCard(page, seeded.second);
  await expect(shownCard(page, seeded.first)).toBeVisible();
});

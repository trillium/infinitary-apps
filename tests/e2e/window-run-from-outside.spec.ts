import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { INBOX_OFF_WORDS } from "../../src/core/axi/commandDoor";
import { INFINITARY_COMMAND } from "../../src/core/integrations";
import { HOST_CARD_PRIORITY } from "../../src/core/orchestrator/hostCards";
import { CardStore } from "../../src/core/storage/cardStore";
import { openDatabase } from "../../src/core/storage/db";
import { COMPUTER } from "../../src/shared/deviceNames";
import * as m from "../../src/shared/i18n/messages.generated";
import { INBOX_WORDS } from "../../src/shared/integrations";
import { scratchDir } from "../helpers/scratchDirs";
import { cardsArrived } from "./cardArrival";
import { chooseWhereFirstMateLives } from "./firstLaunch";
import { type LaunchedApp, launchApp } from "./launch";
import { settingsSection } from "./settings";
import { expectNoCard, showCard, shownCard } from "./stack";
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
 *   its Done pressed from the command (`cards.done`), then gone back to with `cards.back`,
 *   which exits 1 with the window's reason while no card was used; an unknown id exits 2 and an
 *   unknown screen exits 2, a screen with no live connection exits 1.
 * - Also walked: `card open --newest` shows the card created last, which the stack
 *   would show last, the captain's one command for the most recently created card.
 * - Also walked: the Subscriptions tab draws the Claude setup-token folder section,
 *   one of the fork's own features.
 * - Data: two host notes, seeded for the card gone to by its id, and three made
 *   minutes apart for the newest card.
 * - Completion signal: the shell's answers, read from the command's output.
 * - Platform prerequisites: `/bin/sh`; the hermetic launcher only.
 * - Shared resources: none; the link goes into a scratch folder through
 *   `INFINITARY_INBOX_LINK_DIR`, never the real `/usr/local/bin`.
 *
 * The last journey runs two apps, one joined to the other (docs/connection.md,
 * "The window's own door"):
 * - Promised result: a computer whose window controls another answers
 *   `infinitary-axi` from a shell at its own data folder: `window run` is
 *   answered by that window alone, other verbs and `mcp-call` by the first
 *   mate, every verb is refused while the first mate's switch is off, and the
 *   same line answers again after a restart and once the computer runs its own
 *   first mate. `card open --newest` there opens the card created last in that
 *   computer's window, as from a MacBook whose window controls the first mate.
 * - Data: two scratch apps, the first mate's holding three notes made minutes
 *   apart, and one invite link.
 * - Completion signal: the shell's exit codes and output, which page shows
 *   the Settings section the run opened, the door folder's absence after quit,
 *   and the service's connect card in the window.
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
  const listed = await run(line, ["window", "commands"]);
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

type SeededNote = { id: string; title: string; createdAt: number };

/** A data folder whose first mate shows `notes` as host notes. */
function seededNotes(notes: readonly SeededNote[]): string {
  const userDataDir = scratchDir("infinitary-window-notes-");
  const db = openDatabase(userDataDir);
  try {
    const store = new CardStore(db);
    for (const note of notes)
      store.upsert({
        ...note,
        author: "host",
        priority: HOST_CARD_PRIORITY,
        meta: "Infinitary",
        body: `<p>${note.title}.</p>`,
        actions: [],
        status: "ready",
      });
  } finally {
    db.close();
  }
  return userDataDir;
}

/**
 * Three notes made minutes apart. The stack shows cards of one priority
 * oldest first, so the newest is the one it would show last.
 */
function minutesApart(): { notes: SeededNote[]; newest: string } {
  const now = Date.now();
  const newest = { id: "note-upstream", title: "Upstream 0.8.21 is in the fork" };
  const notes = [
    { id: "note-allowance", title: "Weekly allowance summary", createdAt: now - 30 * 60_000 },
    { id: "note-talon", title: "Talon log review finished", createdAt: now - 12 * 60_000 },
    { ...newest, createdAt: now - 2 * 60_000 },
  ];
  return { notes, newest: newest.title };
}

test("the outside command goes to a card by its id and presses its Done", async () => {
  const linkDir = scratchDir("infinitary-window-link-");
  const now = Date.now();
  const seeded = { first: "A note shown first", second: "A note gone to by its id" };
  launched = await launchApp({
    withMockProvider: true,
    userDataDir: seededNotes([
      { id: "note-first", title: seeded.first, createdAt: now },
      { id: "note-second", title: seeded.second, createdAt: now + 1 },
    ]),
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

  // No card was used in this window yet, so there is none to go back to.
  const early = await run(line, ["window", "run", "cards.back"]);
  expect(early.exitCode, early.stdout).toBe(1);
  expect(early.stdout).toContain(m.refuseNoCardToGoBackTo());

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

  // Going back shows the card just finished, closed, in front of the one that was up.
  await cardsArrived(app);
  const back = await run(line, ["window", "run", "cards.back"]);
  expect(back.exitCode, back.stdout).toBe(0);
  await expect(page.locator('[data-past-card="note-second"]')).toBeVisible();
});

test("the outside command opens the card created last", async () => {
  const linkDir = scratchDir("infinitary-window-link-");
  const seeded = minutesApart();
  launched = await launchApp({
    withMockProvider: true,
    userDataDir: seededNotes(seeded.notes),
    env: { INFINITARY_INBOX_LINK_DIR: linkDir },
  });
  const line = await setSwitch(launched, true, linkDir);

  const opened = await run(line, ["card", "open", "--newest"]);
  expect(opened.exitCode, opened.stdout).toBe(0);
  expect(opened.stdout).toContain("opened: note-upstream");
  await expect(shownCard(launched.page, seeded.newest)).toBeVisible();
});

/** The command's switch in Settings -> Integrations of `shown`'s app, set to `on`; the answer is its link line while on; with a `linkDir` it also links the command there. */
async function setSwitch(shown: LaunchedApp, on: boolean, linkDir?: string): Promise<string> {
  const { app, page } = shown;
  await runFromSearch(app, page, "settings.integrations");
  const integrations = settingsSection(page, "integrations");
  const toggle = integrations.getByRole("switch", { name: INBOX_WORDS.toggle });
  if ((await toggle.getAttribute("aria-checked")) !== String(on)) {
    await focusOn(toggle);
    await pressKey(toggle, "Space");
  }
  await expect(toggle).toHaveAttribute("aria-checked", String(on));
  if (on && linkDir && !existsSync(join(linkDir, INFINITARY_COMMAND))) {
    const link = integrations.getByRole("button", { name: INBOX_WORDS.link });
    await focusOn(link);
    await pressKey(link, "Enter");
    await expect.poll(() => existsSync(join(linkDir, INFINITARY_COMMAND))).toBe(true);
  }
  // Settings shows the line only while the switch is on.
  const line = on ? ((await integrations.locator("[data-inbox-line]").textContent()) ?? "") : "";
  return line;
}

test("the outside command runs from a computer whose window controls another, and keeps working once it runs its own", async () => {
  test.setTimeout(240_000);
  const linkDir = scratchDir("infinitary-window-link-");
  const seeded = minutesApart();
  const home = await launchApp({
    withMockProvider: true,
    userDataDir: seededNotes(seeded.notes),
    env: { INFINITARY_INBOX_LINK_DIR: linkDir, INFINITARY_DEVICE_NAME: "Home Mac" },
  });
  let joined: LaunchedApp | undefined;
  try {
    const homeLine = await setSwitch(home, true, linkDir);
    const invite = await home.page.evaluate(() =>
      window.infinitary.devices.invite({ kind: "mac" }),
    );
    joined = await launchApp({ env: { INFINITARY_DEVICE_NAME: "Window Mac" } });
    const first = joined.page;
    await chooseWhereFirstMateLives(first, "running");
    await first.locator("[data-join-chip]").click();
    await first.getByLabel(`The link from your other ${COMPUTER.one}`).fill(invite.link);
    await first.getByRole("button", { name: "Continue" }).click();
    await first.getByRole("button", { name: "Control it from here" }).click();
    await expect(first.locator("[data-remote-control]")).toHaveAttribute("data-freshness", "live", {
      timeout: 30_000,
    });

    // The same line, aimed at the window's own data folder: the door there is the window's.
    const windowLine = homeLine.replace(home.userDataDir, joined.userDataDir);
    expect(windowLine).not.toBe(homeLine);

    // The window's own commands are answered here, with no trip to the first mate.
    const listed = await run(windowLine, ["window", "commands", "--limit", "500"]);
    expect(listed.exitCode, listed.stdout).toBe(0);
    expect(listed.stdout).toContain("cards.show-cards");
    const ran = await run(windowLine, ["window", "run", "regions.next"]);
    expect(ran.exitCode, ran.stdout).toBe(0);
    expect(ran.stdout).toContain("result: ran");
    // The effect shows in this computer's window alone: the first mate's own window, open on
    // Integrations, stays where it was, so a run sent to the first mate would show there instead.
    const shown = await run(windowLine, ["window", "run", "settings.keyboard"]);
    expect(shown.exitCode, shown.stdout).toBe(0);
    await expect(settingsSection(first, "keyboard")).toBeVisible();
    await expect(settingsSection(home.page, "keyboard")).toHaveCount(0);

    // card open --newest reads the cards from the first mate and opens the newest here alone.
    const opened = await run(windowLine, ["card", "open", "--newest"]);
    expect(opened.exitCode, opened.stdout).toBe(0);
    await expect(shownCard(first, seeded.newest)).toBeVisible();
    await expect(settingsSection(home.page, "integrations")).toBeVisible();

    // Any other verb is the first mate's, sent over the window's own connection, mcp included.
    const relayed = await run(windowLine, ["allowance"]);
    expect(relayed.exitCode, relayed.stdout).toBe(0);
    const sent = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} });
    const mcp = await run(windowLine, ["mcp-call", "kiosk", `'${sent}'`]);
    expect(mcp.exitCode, mcp.stdout).toBe(0);
    expect(JSON.parse(mcp.stdout)).toMatchObject({ jsonrpc: "2.0", id: 1 });

    // Off in Settings on the first mate, every verb here is refused; on again, it answers.
    await setSwitch(home, false, linkDir);
    await expect
      .poll(async () => (await run(windowLine, ["window", "commands"])).stdout)
      .toContain(INBOX_OFF_WORDS);
    expect((await run(windowLine, ["window", "commands"])).exitCode).toBe(1);
    expect((await run(windowLine, ["allowance"])).exitCode).toBe(1);
    await setSwitch(home, true, linkDir);
    await expect.poll(async () => (await run(windowLine, ["window", "commands"])).exitCode).toBe(0);

    // The window closes and opens again as a view, which reopens its door; then it leaves.
    const before = joined;
    await before.close();
    expect(existsSync(join(before.userDataDir, "local-door"))).toBe(false);
    joined = await launchApp({
      userDataDir: before.userDataDir,
      homeDir: before.homeDir,
      env: { INFINITARY_DEVICE_NAME: "Window Mac" },
    });
    const { page } = joined;
    await expect(page.locator("[data-remote-control]")).toHaveAttribute("data-freshness", "live", {
      timeout: 30_000,
    });
    await expect.poll(async () => (await run(windowLine, ["window", "commands"])).exitCode).toBe(0);

    // The service's connect card, raised by the relayed call, is answered from the window.
    const connect = m.settingsConnectorCardTitle({ service: "kiosk" });
    await showCard(page, connect);
    await page.getByRole("button", { name: m.settingsConnectorCardNotNow() }).click();
    await expectNoCard(page, connect);

    // Leave: the computer runs a first mate of its own, whose door answers the same line.
    await page.getByRole("button", { name: "Settings" }).click();
    await page.getByRole("tab", { name: "Devices", exact: true }).click();
    await page.getByRole("button", { name: "Leave Home Mac" }).click();
    await page.getByRole("button", { name: "Leave", exact: true }).click();
    await expect(page.locator('[data-first-run-gate="open"]')).toBeVisible({ timeout: 30_000 });
    await chooseWhereFirstMateLives(page, "here");
    await setSwitch(joined, true);
    await expect.poll(async () => (await run(windowLine, ["window", "commands"])).exitCode).toBe(0);
  } finally {
    await joined?.close();
    await home.close();
  }
});

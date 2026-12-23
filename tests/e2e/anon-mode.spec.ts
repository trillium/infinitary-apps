import { type ElectronApplication, expect, type Locator, type Page, test } from "@playwright/test";
import { CardStore } from "../../src/core/storage/cardStore";
import { openDatabase } from "../../src/core/storage/db";
import { seedTask } from "../../src/core/tasks/seedTask";
import { TaskService } from "../../src/core/tasks/taskService";
import * as m from "../../src/shared/i18n/messages.generated";
import { scratchDir } from "../helpers/scratchDirs";
import { seedAccountAuth, seedAccountRegistry, seedAccountStore } from "./accountFixtures";
import { launchSignedInClaude } from "./claudeAccount";
import { cardBody } from "./frames";
import { leaveSettings } from "./handoverCards";
import { resizeWindow } from "./layout";
import { claudeFolderIdentitiesHome, writeMockClaudeClient } from "./mockClaudeClient";
import { promptInput } from "./prompt";
import { seedQuotaFixture } from "./quotaFixtures";
import { activityFrame, dockRegion, expandDock, nowFrame, openGroup } from "./rails";
import { settingRow } from "./settings";
import { cardThread, showCard, shownEntry } from "./stack";
import { commandSearch, pressWindowKey } from "./windowKeys";

/**
 * The ask: an anon mode that hides account names and email addresses in the
 * panels and the window, so a screenshot can be shared (docs/anon-mode.md).
 * A home holds two Claude accounts and a Codex account named by stand-in
 * handles and addresses; with anon mode on, Settings, a card's title, body
 * and thread, the Activity and Tasks docks draw them as Account N and
 * `•••@•••`, the message box keeps what is typed, and command search turns
 * it off and on again without a reload.
 */

const HOUR = 3600_000;
const CLAUDE_ONE = "acct_cl1";
const CLAUDE_TWO = "acct_cl2";
const CODEX = "acct_cx1";
const ONE = "sharedclaude1@example.com";
const TWO = "sharedclaude2@example.com";
const CODEX_LOGIN = "kfarrow";
const CODEX_ADDRESS = "kfarrow@example.org";
/** Every seeded handle and address, in any letter case. */
const SEEDED = /sharedclaude|kfarrow|@example\./i;
/** What anon mode draws an account as: its place, as panels name a Claude sign-in. */
const place = (n: number) => m.accountsPanelPlace({ number: String(n) });
/** The part of an address before its "@", which a message may name an account by. */
const handle = (address: string) => address.slice(0, address.indexOf("@"));

// The seeded words, each composed with the names it carries so the journey
// expects them with the names as written or as their stand-ins.
const CARD = "anon-card";
const title = (two: string) => `${two} is near its weekly limit`;
const left = (two: string, one: string) => `${two} has 12% of its week left. ${one} has 64%.`;
const codexLine = (login: string, address: string) =>
  `${login} on Codex can take the rest; ask ${address} before it does.`;
const handover = (one: string) => `${one} takes over now.`;
const ranLow = (two: string) => `${two} ran low`;
const taskTitle = (two: string) => `Move crew work off ${two}`;
const TITLE = title(handle(TWO));
const MASKED_TITLE = title(place(2));
const TOGGLE = ["anon.toggle", m.commandAnonToggle()] as const;

function seedHome(): { userDataDir: string; quotaDir: string } {
  const userDataDir = scratchDir("infinitary-anon-mode-");
  seedAccountStore(userDataDir, "anthropic-claude", CLAUDE_ONE);
  seedAccountStore(userDataDir, "anthropic-claude", CLAUDE_TWO);
  seedAccountStore(userDataDir, "openai-codex", CODEX);
  seedAccountAuth(userDataDir, "openai-codex", CODEX, {
    "openai-codex": {
      type: "oauth",
      access: "fake-access-1",
      refresh: "fake-refresh-1",
      expires: Date.now() + 30 * 24 * HOUR,
    },
  });
  const day = (n: number) => Date.parse("2026-08-01T00:00:00Z") + n * 24 * HOUR;
  seedAccountRegistry(userDataDir, [
    {
      id: CLAUDE_ONE,
      providerId: "anthropic-claude",
      kind: "subscription_oauth",
      label: ONE,
      enabled: true,
      createdAt: day(0),
    },
    {
      id: CLAUDE_TWO,
      providerId: "anthropic-claude",
      kind: "subscription_oauth",
      label: TWO,
      enabled: true,
      createdAt: day(1),
    },
    {
      id: CODEX,
      providerId: "openai-codex",
      kind: "subscription_oauth",
      label: CODEX_LOGIN,
      enabled: true,
      createdAt: day(2),
    },
  ]);
  const now = Date.now();
  const week = (id: string, percentRemaining: number) => ({
    id,
    label: "weekly",
    percentRemaining,
    pace: "behind" as const,
    resetText: "resets Mon",
    resetsAtMs: now + 60 * HOUR,
    windowSeconds: 604_800,
  });
  const quotaDir = seedQuotaFixture(scratchDir("infinitary-anon-quota-"), {
    generatedAt: new Date(now).toISOString(),
    providers: [
      {
        provider: "claude",
        label: "Claude",
        accountId: CLAUDE_ONE,
        accountLabel: ONE,
        plan: "Max",
        account: ONE,
        status: "ok",
        stale: false,
        windows: [week("seven_day", 64)],
      },
      {
        provider: "claude",
        label: "Claude",
        accountId: CLAUDE_TWO,
        accountLabel: TWO,
        plan: "Max",
        account: TWO,
        status: "ok",
        stale: false,
        windows: [week("seven_day", 12)],
      },
      {
        provider: "codex",
        label: "Codex",
        accountId: CODEX,
        accountLabel: CODEX_LOGIN,
        plan: "Plus",
        account: CODEX_ADDRESS,
        status: "ok",
        stale: false,
        windows: [week("weekly", 80)],
      },
    ],
  });
  const db = openDatabase(userDataDir);
  try {
    seedTask(new TaskService({ db, strict: true }), {
      id: "move-crew",
      title: taskTitle(handle(TWO)),
      status: "idle",
      startPolicy: "on-request",
      outcome: `${ranLow(TWO)}, so crew work moved to ${handle(ONE)}.`,
    });
    const cards = new CardStore(db);
    cards.upsert({
      id: CARD,
      author: "firstmate",
      meta: "first mate",
      priority: 30,
      title: TITLE,
      body:
        `<p id="left">${left(TWO, ONE)}</p>` +
        `<p id="codex">${codexLine(CODEX_LOGIN, CODEX_ADDRESS)}</p>`,
      status: "ready",
      createdAt: Date.now(),
      actions: [{ id: "ok", label: "Got it", variant: "primary", default: true }],
    });
    cards.appendMessage({ cardId: CARD, who: "firstmate", text: handover(handle(ONE)) });
  } finally {
    db.close();
  }
  return { userDataDir, quotaDir };
}

/** What a region draws: its text, and every tooltip and accessible label in it. */
function drawn(region: Locator): Promise<string> {
  return region.evaluate((root) => {
    const labels = [root, ...root.querySelectorAll("*")].flatMap((element) =>
      ["title", "aria-label", "alt", "placeholder"]
        .map((name) => element.getAttribute(name))
        .filter((value): value is string => value !== null),
    );
    return [(root as HTMLElement).innerText, ...labels].join("\n");
  });
}

async function openIntelligence(page: Page): Promise<Locator> {
  if ((await page.locator("[data-settings-column]").count()) === 0)
    await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("tab", { name: m.panelSettingsIntelligence(), exact: true }).click();
  const list = page.locator("[data-subscriptions-list]").first();
  await expect(list.locator("[data-account-row]").first()).toBeVisible({ timeout: 20_000 });
  return list;
}

async function runCommand(app: ElectronApplication, page: Page): Promise<void> {
  const search = commandSearch(page);
  await pressWindowKey(app, "k", ["meta"]);
  await search.field.fill(TOGGLE[1]);
  await expect(search.row(TOGGLE[0])).toHaveAttribute("aria-selected", "true");
  await pressWindowKey(app, "Enter");
  await expect(search.dialog).toHaveCount(0);
}

test("anon mode draws seeded account names and addresses as stand-ins everywhere, keeps typing, and turns off and on", async () => {
  test.setTimeout(180_000);
  const { userDataDir, quotaDir } = seedHome();
  const launched = await launchSignedInClaude(CLAUDE_ONE, {
    withMockProvider: true,
    userDataDir,
    anon: true,
    env: {
      INFINITARY_QUOTA_FIXTURE_DIR: quotaDir,
      INFINITARY_CLAUDE_CLI: writeMockClaudeClient(scratchDir("infinitary-anon-claude-")),
    },
    prepareHome: claudeFolderIdentitiesHome({
      [CLAUDE_ONE]: { email: ONE, accountUuid: "account-one" },
      [CLAUDE_TWO]: { email: TWO, accountUuid: "account-two" },
    }),
  });
  const { app, page } = launched;
  try {
    // Wide enough that a shown card leaves the docks beside it, as a person's window does.
    await resizeWindow(app, page, { width: 1280, height: 800 });
    // Each dock's page is read only once Settings is closed, since expanding
    // a dock while Settings is open closes Settings.
    const activity = () => activityFrame(page).locator("body");
    const tasks = () => nowFrame(page).locator("body");

    await test.step("Settings names each account Account N and hides every handle and address", async () => {
      const list = await openIntelligence(page);
      await expect.poll(() => drawn(list)).toContain(place(1));
      await expect.poll(() => drawn(list)).toContain(place(2));
      await expect.poll(() => drawn(list)).not.toMatch(SEEDED);
      await leaveSettings(page);
    });

    await test.step("a card's title, body and thread draw the stand-ins", async () => {
      await showCard(page, MASKED_TITLE);
      const body = cardBody(page, MASKED_TITLE);
      await expect(body.locator("#left")).toHaveText(left(place(2), place(1)));
      await expect(body.locator("#codex")).toHaveText(codexLine(place(3), place(3)));
      await expect(cardThread(page, CARD)).toContainText(handover(place(1)));
      await expect.poll(() => drawn(shownEntry(page))).not.toMatch(SEEDED);
    });

    await test.step("the Activity and Tasks docks draw the stand-ins, in the window and in their pages", async () => {
      // With its thread open the card needs the docks' room and folds them.
      await shownEntry(page).getByRole("button", { name: m.cardThreadCollapse() }).click();
      await expandDock(page, "activity");
      await expandDock(page, "now");
      await openGroup(page, "backlog");
      await expect(activity()).toContainText(ranLow(place(2)));
      await expect.poll(() => drawn(activity())).not.toMatch(SEEDED);
      await expect.poll(() => drawn(dockRegion(page, "activity"))).not.toMatch(SEEDED);
      await expect(tasks()).toContainText(taskTitle(place(2)));
      await expect.poll(() => drawn(tasks())).not.toMatch(SEEDED);
      await expect.poll(() => drawn(dockRegion(page, "now"))).not.toMatch(SEEDED);
    });

    await test.step("the message box keeps an address as typed", async () => {
      const typed = `Ask ${ONE} about ${CODEX_LOGIN}`;
      await promptInput(page).fill(typed);
      await expect(promptInput(page)).toHaveValue(typed);
      await promptInput(page).fill("");
    });

    await test.step("command search turns anon mode off, and every view draws the names as written", async () => {
      await runCommand(app, page);
      await showCard(page, TITLE);
      await expect(cardBody(page, TITLE).locator("#left")).toHaveText(left(TWO, ONE));
      await expect(shownEntry(page)).toContainText(TITLE);
      await expect(activity()).toContainText(ranLow(TWO));
      await expect(tasks()).toContainText(taskTitle(handle(TWO)));
      const list = await openIntelligence(page);
      await expect.poll(() => drawn(list)).toMatch(SEEDED);
      await page.getByRole("tab", { name: m.panelSettingsAppearance(), exact: true }).click();
      await expect(settingRow(page, "anon-mode").getByRole("switch")).not.toBeChecked();
    });

    await test.step("command search turns it on again, and every view draws the stand-ins again", async () => {
      await runCommand(app, page);
      await expect(settingRow(page, "anon-mode").getByRole("switch")).toBeChecked();
      const list = await openIntelligence(page);
      await expect.poll(() => drawn(list)).not.toMatch(SEEDED);
      await leaveSettings(page);
      await showCard(page, MASKED_TITLE);
      await expect(cardBody(page, MASKED_TITLE).locator("#left")).toHaveText(
        left(place(2), place(1)),
      );
      await expect.poll(() => drawn(activity())).not.toMatch(SEEDED);
      await expect.poll(() => drawn(tasks())).not.toMatch(SEEDED);
    });
  } finally {
    await launched.close();
  }
});

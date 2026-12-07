import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { CLAUDE_MODELS } from "../../src/core/claude/claudeModels";
import {
  modelAddedLead,
  modelAddedNote,
  modelGoneLead,
  modelGoneNote,
} from "../../src/core/routing/modelNews";
import { openDatabase } from "../../src/core/storage/db";
import * as m from "../../src/shared/i18n/messages.generated";
import { levelList } from "../../src/shared/levelWords";
import { CLAUDE_PROVIDER_ID, catalogEntry } from "../../src/shared/providers";
import { scratchDir } from "../helpers/scratchDirs";
import { seedAccountAuth, seedAccountRegistry, seedAccountStore } from "./accountFixtures";
import { expectClaudeConnected, launchSignedInClaude } from "./claudeAccount";
import { launchApp, SHORT_TICK } from "./launch";
import {
  type MockClaudeClientOptions,
  writeClaudeModelListing,
  writeMockClaudeClient,
} from "./mockClaudeClient";
import {
  filterCount,
  levelLane,
  modelsFilterField,
  modelsSection,
  newFilter,
  providerFilter,
  shownPills,
} from "./modelsBoard";
import { regionShot } from "./pictures";
import { feedLine } from "./rails";
import { claudeStarter } from "./starters";
import { focusOn, pressKey, runFromSearch, typeInto } from "./windowKeys";

/**
 * Lean model lists (captain, 2026-09-23; docs/model-lists.md), end to end
 * against the app's real runtime read of a Claude account's catalog - the
 * stand-in client answers the SDK's model list with the current four
 * models and nine older generations, plus what each test adds.
 *
 * The two rules under test are the captain's: nothing waits on a read, and
 * a failed read falls back to the shipped catalog silently. And the lean
 * rule itself: a family's newest generation is a row, the rest of the
 * catalog is reachable by name only, and the news is one line per new
 * generation and one per model that left - never one per catalog id.
 */

const CLAUDE_ACCOUNT = "acct_claude_lean";

const CLAUDE = catalogEntry(CLAUDE_PROVIDER_ID)?.name ?? CLAUDE_PROVIDER_ID;

/** A feed line holding the product's own words, wherever they fall in it. */
const holding = (words: string) => new RegExp(words.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));

/** A Claude row's offering key on the board. */
const rowKey = (id: string) => `${CLAUDE_PROVIDER_ID}/${id}`;

/** The shipped catalog's rows, by offering key: what serves until a read lands, and after one fails. */
const SHIPPED_ROWS = CLAUDE_MODELS.map((model) => rowKey(model.id)).sort();

const MEDIUM_STARTER = claudeStarter("medium");

type Row = { value: string; displayName: string };

// The approved Fable 5.2 update follows the installed 2.1.321 client's listing.
const CLAUDE_CURRENT: Row[] = [
  { value: "claude-fable-5-2", displayName: "Fable 5.2" },
  { value: "claude-fable-5-1", displayName: "Fable 5.1" },
  { value: "claude-opus-5-5", displayName: "Opus 5.5" },
  { value: "claude-sonnet-5-5", displayName: "Sonnet 5.5" },
  { value: "claude-haiku-5-5", displayName: "Haiku 5.5" },
  { value: "claude-haiku-4-5", displayName: "Haiku 4.5" },
  { value: "claude-opus-5", displayName: "Opus 5" },
  { value: "claude-fable-5", displayName: "Fable 5" },
  { value: "claude-opus-4-8", displayName: "Opus 4.8" },
  { value: "claude-opus-4-7", displayName: "Opus 4.7" },
  { value: "claude-opus-4-6", displayName: "Opus 4.6" },
  { value: "claude-sonnet-5", displayName: "Sonnet 5" },
  { value: "claude-sonnet-4-6", displayName: "Sonnet 4.6" },
];

/** A future generation that the shipped list has not named yet. */
const WITH_SONNET_5_6: Row[] = [
  { value: "claude-sonnet-5-6", displayName: "Sonnet 5.6" },
  ...CLAUDE_CURRENT,
];

function seedClaudeAccount(userDataDir: string, enabled = true): void {
  // Vault bookkeeping only; the login lives in HOME/.claude (CD-1=B).
  seedAccountStore(userDataDir, "anthropic-claude", CLAUDE_ACCOUNT, {
    recursive: true,
    mode: 0o700,
  });
  seedAccountRegistry(
    userDataDir,
    [
      {
        id: CLAUDE_ACCOUNT,
        providerId: "anthropic-claude",
        kind: "subscription_oauth",
        label: "Personal Max",
        enabled,
        createdAt: Date.parse("2026-08-03T00:00:00Z"),
      },
    ],
    {},
    { mode: 0o600 },
  );
}

async function openModels(page: Page) {
  if ((await page.getByRole("tab", { name: "Intelligence" }).count()) === 0) {
    await page.getByRole("button", { name: "Settings" }).click();
  }
  await page.getByRole("tab", { name: "Intelligence" }).click();
  const models = modelsSection(page);
  await expect(models).toBeVisible({ timeout: 20_000 });
  const head = models.getByRole("button", { name: /^Models/ });
  if ((await head.getAttribute("aria-expanded")) !== "true") await head.click();
  await expect(head).toHaveAttribute("aria-expanded", "true");
  return models;
}

async function claudeRows(page: Page): Promise<string[]> {
  const keys = await page
    .locator("[data-model-row^='anthropic-claude/']")
    .evaluateAll((rows) => rows.map((row) => row.getAttribute("data-model-row") ?? ""));
  return [...new Set(keys)].sort();
}

function claudeLaunch(
  userDataDir: string,
  options: MockClaudeClientOptions,
  env: Record<string, string> = {},
) {
  return launchSignedInClaude(CLAUDE_ACCOUNT, {
    withMockProvider: true,
    userDataDir,
    env: {
      ...env,
      // Dummy credentials never reach the provider's allowance endpoint.
      INFINITARY_CLAUDE_USAGE_URL: "http://127.0.0.1:9/usage",
      INFINITARY_CLAUDE_CLI: writeMockClaudeClient(join(userDataDir, "claude-stub"), options),
    },
  });
}

test("a catalog read that never answers holds nothing up: the shipped list serves", async () => {
  const userDataDir = scratchDir("infinitary-e2e-");
  seedClaudeAccount(userDataDir);
  const listing = join(userDataDir, "claude-listing.json");
  writeClaudeModelListing(listing, CLAUDE_CURRENT);
  const app = await claudeLaunch(userDataDir, {
    listModelsFile: listing,
    listModelsHangMs: 10 * 60_000,
  });
  try {
    await expectClaudeConnected(app.page, CLAUDE_ACCOUNT);
    // The pool answers from the shipped catalog while the read is out: the
    // read hangs for ten minutes, far past this test's own time, so an
    // answer at all is an answer that did not wait for it.
    const available = await app.page.evaluate(() => window.infinitary.models.available());
    expect(available).toContainEqual({ provider: CLAUDE_PROVIDER_ID, id: MEDIUM_STARTER.id });
    expect(available).not.toContainEqual({ provider: CLAUDE_PROVIDER_ID, id: "claude-sonnet-5" });

    const models = await openModels(app.page);
    await expect(
      models
        .locator('[data-slot-group="medium"]')
        .getByRole("button", { name: MEDIUM_STARTER.name, exact: true }),
    ).toBeVisible();
    expect(await claudeRows(app.page)).toEqual(SHIPPED_ROWS);
  } finally {
    await app.close();
  }
});

test("a Claude account read at runtime: the newest generations, a kept model that left, and a failed read", async () => {
  // One account across three launches: each step reads what the one before
  // it left in the account's catalog and slots. Each launch keeps the minute
  // it had as a test of its own.
  test.setTimeout(3 * 60_000);
  const userDataDir = scratchDir("infinitary-e2e-");
  const listing = join(userDataDir, "claude-listing.json");
  seedClaudeAccount(userDataDir);

  await test.step("lists each family's newest generation, says so once, and leaves the rest by name", async () => {
    writeClaudeModelListing(listing, WITH_SONNET_5_6);
    const app = await claudeLaunch(userDataDir, { listModelsFile: listing });
    try {
      await expectClaudeConnected(app.page, CLAUDE_ACCOUNT);
      // One line for the new generation once the read lands, and none for
      // the nine older ones.
      await expect(feedLine(app.page, modelAddedNote(CLAUDE, "claude-sonnet-5-6", []))).toBeVisible(
        { timeout: 25_000 },
      );
      await expect(feedLine(app.page, holding(modelAddedLead(CLAUDE)))).toHaveCount(1);

      const models = await openModels(app.page);
      await expect(
        models
          .locator('[data-slot-group="off"]')
          .getByRole("button", { name: "Claude Sonnet 5.6", exact: true }),
      ).toBeVisible({ timeout: 25_000 });
      // Five rows for fourteen served ids: each family's newest, plus the
      // Sonnet 5.5 starter it has not replaced yet.
      expect(await claudeRows(app.page)).toEqual(
        [...SHIPPED_ROWS, rowKey("claude-sonnet-5-6")].sort(),
      );

      // An older generation is reachable by name from a slot's picker, and
      // choosing it keeps it listed.
      const low = models.locator('[data-slot-group="low"]');
      await low.getByRole("button", { name: "Add model" }).click();
      const picker = low.getByRole("group", { name: `Add a model to ${levelList(["low"])}` });
      await picker
        .getByRole("textbox", { name: `Find a model to add to ${levelList(["low"])}` })
        .fill("opus 4.8");
      await picker
        .getByRole("button", { name: `Add Claude Opus 4.8 to ${levelList(["low"])}` })
        .click();
      await expect(low.getByRole("button", { name: "Claude Opus 4.8", exact: true })).toBeVisible();
      expect(await claudeRows(app.page)).toContain(rowKey("claude-opus-4-8"));

      await app.page.screenshot({ path: test.info().outputPath("dark-models-lean-claude.png") });
    } finally {
      await app.close();
    }
  });

  await test.step("announces once a kept model a later successful read no longer serves", async () => {
    // Claude drops Opus 4.8 between launches; the person had kept it in low.
    writeClaudeModelListing(
      listing,
      WITH_SONNET_5_6.filter((row) => row.value !== "claude-opus-4-8"),
    );
    const app = await claudeLaunch(userDataDir, { listModelsFile: listing });
    try {
      await expectClaudeConnected(app.page, CLAUDE_ACCOUNT);
      // A model the account no longer serves has no label left to read,
      // so the line names it by id, as the arrival line does.
      await expect(
        feedLine(app.page, modelGoneNote(CLAUDE, "claude-opus-4-8", ["low"])),
      ).toBeVisible({ timeout: 25_000 });
      await expect(feedLine(app.page, holding(modelGoneLead(CLAUDE)))).toHaveCount(1);
    } finally {
      await app.close();
    }
  });

  await test.step("a failed read falls back to the shipped list and says nothing", async () => {
    writeClaudeModelListing(listing, "Authentication required\n");
    const app = await claudeLaunch(userDataDir, { listModelsFile: listing });
    try {
      await expectClaudeConnected(app.page, CLAUDE_ACCOUNT);
      // A failure is not evidence a model left: no line about Sonnet 5.6,
      // once the read has failed. The app logs the failed read before the
      // models and their news follow it (`ServedModels`, as
      // quota-live-sensor.spec.ts waits); a line the core sent then reached
      // the window before the answer to a later read, and two frames after
      // that answer the feed has drawn it.
      await expect
        .poll(() => readFileSync(join(app.diagnosticsDir, "main.stderr.log"), "utf8"), {
          timeout: 25_000,
        })
        .toContain(`[models] ${CLAUDE_PROVIDER_ID} model list unavailable`);
      await app.page.evaluate(async () => {
        await window.infinitary.models.available();
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      });
      await expect(
        feedLine(app.page, modelGoneNote(CLAUDE, "claude-opus-4-8", ["low"])),
      ).toBeVisible();
      await expect(
        feedLine(app.page, holding(`${modelGoneLead(CLAUDE)}claude-sonnet-5-6`)),
      ).toHaveCount(0);

      const models = await openModels(app.page);
      // Shipped: Sonnet 5.6 is not in it, so its row goes; the current
      // four serve on.
      await expect(
        models.getByRole("button", { name: "Claude Sonnet 5.6", exact: true }),
      ).toHaveCount(0, { timeout: 25_000 });
      await expect(
        models
          .locator('[data-slot-group="medium"]')
          .getByRole("button", { name: MEDIUM_STARTER.name, exact: true }),
      ).toBeVisible();
    } finally {
      await app.close();
    }
  });
});

test("an older successful catalog cannot remove the runnable Haiku low starter", async () => {
  const userDataDir = scratchDir("infinitary-e2e-");
  seedClaudeAccount(userDataDir, false);
  const listing = join(userDataDir, "claude-listing.json");
  writeClaudeModelListing(
    listing,
    CLAUDE_CURRENT.filter((row) => row.value !== "claude-haiku-5-5"),
  );
  const app = await claudeLaunch(userDataDir, { listModelsFile: listing, version: "2.1.290" });
  try {
    await expectClaudeConnected(app.page, CLAUDE_ACCOUNT);
    // A successful metadata response is not an exhaustive catalog on this client.
    // The fallback remains available for routing.
    const log: string[] = [];
    app.app.process().stderr?.on("data", (chunk) => log.push(String(chunk)));
    await app.page.evaluate(
      (id) => window.infinitary.accounts.setEnabled(id, true),
      CLAUDE_ACCOUNT,
    );
    await expect.poll(() => log.join("")).toContain("client catalog predates Haiku 5.5");
    expect(await app.page.evaluate(() => window.infinitary.models.available())).toContainEqual({
      provider: "anthropic-claude",
      id: "claude-haiku-5-5",
    });
  } finally {
    await app.close();
  }
});

// INF-8664's approved plan, part 2: opening Settings reads an account's list
// again once its last read is ten periods old, and no read runs a turn.
test("opening Settings reads a list again: a model the account gained since shows in Add model", async () => {
  test.setTimeout(2 * 60_000);
  const userDataDir = scratchDir("infinitary-e2e-");
  seedClaudeAccount(userDataDir);
  const listing = join(userDataDir, "claude-listing.json");
  const reads = join(userDataDir, "claude-list-reads.log");
  const answered = () =>
    existsSync(reads) ? readFileSync(reads, "utf8").split("\n").filter(Boolean) : [];
  const readCount = () => answered().filter((line) => line === "initialize").length;
  writeClaudeModelListing(listing, CLAUDE_CURRENT);
  // SHORT_TICK's two-second period makes the ten periods twenty seconds.
  const app = await claudeLaunch(
    userDataDir,
    { listModelsFile: listing, listModelsLog: reads },
    SHORT_TICK,
  );
  try {
    await expectClaudeConnected(app.page, CLAUDE_ACCOUNT);
    await expect.poll(readCount, { timeout: 25_000 }).toBeGreaterThanOrEqual(1);
    const first = readCount();
    // The account gains a model after its last read, with the app open.
    writeClaudeModelListing(listing, WITH_SONNET_5_6);

    // The person comes back to Settings later: the opening reads the list.
    // Leaving the Intelligence tab and coming back mounts it again.
    await expect(async () => {
      await openModels(app.page);
      await app.page.getByRole("tab", { name: "General", exact: true }).click();
      await openModels(app.page);
      await expect.poll(readCount, { timeout: 3_000 }).toBeGreaterThan(first);
    }).toPass({ timeout: 60_000, intervals: [2_000] });

    const models = await openModels(app.page);
    const low = models.locator('[data-slot-group="low"]');
    await low.getByRole("button", { name: "Add model" }).click();
    const picker = low.getByRole("group", { name: `Add a model to ${levelList(["low"])}` });
    await picker
      .getByRole("textbox", { name: `Find a model to add to ${levelList(["low"])}` })
      .fill("sonnet 5.6");
    await expect(
      picker.getByRole("button", { name: `Add Claude Sonnet 5.6 to ${levelList(["low"])}` }),
    ).toBeVisible({ timeout: 25_000 });
    await regionShot(low, test.info().outputPath("evidence", "settings-open-gained-model.png"));

    // Every read was a model-list read: no catalog session sent a turn.
    expect(answered().filter((line) => line === "message user")).toEqual([]);
  } finally {
    await app.close();
  }
});

// INF-8664's approved plan, part 3: "Check for new models" in an account
// row's menu, with the line "Uses no allowance", reads that account's list
// now and says "Checked just now"; it is reached by keys and from command
// search, and no read runs a turn.
test("Check for new models reads an account's list now, from its row's menu or command search", async () => {
  test.setTimeout(2 * 60_000);
  const userDataDir = scratchDir("infinitary-e2e-");
  seedClaudeAccount(userDataDir);
  const listing = join(userDataDir, "claude-listing.json");
  const reads = join(userDataDir, "claude-list-reads.log");
  const answered = () =>
    existsSync(reads) ? readFileSync(reads, "utf8").split("\n").filter(Boolean) : [];
  const readCount = () => answered().filter((line) => line === "initialize").length;
  writeClaudeModelListing(listing, CLAUDE_CURRENT);
  const app = await claudeLaunch(userDataDir, { listModelsFile: listing, listModelsLog: reads });
  try {
    await expectClaudeConnected(app.page, CLAUDE_ACCOUNT);
    await openModels(app.page);
    await expect.poll(readCount, { timeout: 25_000 }).toBeGreaterThanOrEqual(1);
    // The account gains a model just after Settings opened, inside the ten
    // minutes that keep Settings from reading it again.
    writeClaudeModelListing(listing, WITH_SONNET_5_6);
    const before = readCount();

    const row = app.page.locator(`[data-account-row="${CLAUDE_ACCOUNT}"]`);
    const kebab = row.getByRole("button", {
      name: m.settingsSubscriptionsRowActions({ account: "Personal Max" }),
    });
    await focusOn(kebab);
    await pressKey(kebab, "Enter");
    const item = app.page.getByRole("menuitem", {
      name: new RegExp(m.settingsSubscriptionsMenuCheckModels()),
    });
    await expect(item).toContainText(m.settingsSubscriptionsMenuCheckModelsDetail());
    await focusOn(item);
    await pressKey(item, "Enter");
    const line = app.page.locator(`[data-model-check="${CLAUDE_ACCOUNT}"]`);
    await expect(line).toHaveText(m.settingsSubscriptionsModelCheckDone(), { timeout: 25_000 });
    expect(readCount()).toBe(before + 1);

    const models = await openModels(app.page);
    const low = models.locator('[data-slot-group="low"]');
    await low.getByRole("button", { name: "Add model" }).click();
    const picker = low.getByRole("group", { name: `Add a model to ${levelList(["low"])}` });
    await picker
      .getByRole("textbox", { name: `Find a model to add to ${levelList(["low"])}` })
      .fill("sonnet 5.6");
    await expect(
      picker.getByRole("button", { name: `Add Claude Sonnet 5.6 to ${levelList(["low"])}` }),
    ).toBeVisible({ timeout: 25_000 });

    // From command search, wherever the person is: every such row checks.
    await app.page.getByRole("tab", { name: "General", exact: true }).click();
    // The menu press's line still shows for its minute, so only the read
    // count tells that the command ran.
    await runFromSearch(app.app, app.page, "models.check");
    await expect.poll(readCount, { timeout: 25_000 }).toBeGreaterThanOrEqual(before + 2);

    expect(answered().filter((line) => line === "message user")).toEqual([]);
  } finally {
    await app.close();
  }
});

const GO_ACCOUNT = "acct_go_filter";
const GROK_ACCOUNT = "acct_grok_filter";
const GO = catalogEntry("opencode-go")?.name ?? "opencode-go";
const GROK = catalogEntry("xai")?.name ?? "xai";

/** An OpenCode Go key and a Grok key: two providers' shipped lists on one board. */
function seedTwoKeys(userDataDir: string): void {
  for (const [provider, id] of [
    ["opencode-go", GO_ACCOUNT],
    ["xai", GROK_ACCOUNT],
  ] as const) {
    seedAccountStore(userDataDir, provider, id, { recursive: true, mode: 0o700 });
    seedAccountAuth(userDataDir, provider, id, {
      [provider]: { type: "api_key", key: "disposable-key" },
    });
  }
  seedAccountRegistry(userDataDir, [
    {
      id: GO_ACCOUNT,
      providerId: "opencode-go",
      kind: "api_key",
      label: "Go key",
      enabled: true,
      createdAt: Date.parse("2026-11-20T00:00:00Z"),
    },
    {
      id: GROK_ACCOUNT,
      providerId: "xai",
      kind: "api_key",
      label: "Grok key",
      enabled: true,
      createdAt: Date.parse("2026-11-21T00:00:00Z"),
    },
  ]);
}

/**
 * The OpenCode Go models the install had already met, at their starter
 * levels: as if the provider served only these three when the install
 * first read it. Every other OpenCode Go model it serves now arrived
 * since, so it carries the board's new mark. The Grok key's provider,
 * xai, is met for the first time, so none of its models do.
 */
const GO_MET = {
  "opencode-go/grok-4.7": ["medium"],
  "opencode-go/gpt-6-luna": ["low"],
  "opencode-go/claude-haiku-5-5": ["low"],
};

/** The install's saved model levels, holding only the OpenCode Go models it had met. */
function seedGoMet(userDataDir: string): void {
  const db = openDatabase(userDataDir);
  db.prepare("INSERT INTO settings (key, value) VALUES ('model-slots', ?)").run(
    JSON.stringify({ version: 1, assignments: GO_MET, seen: Object.keys(GO_MET) }),
  );
  db.close();
}

type Pill = Awaited<ReturnType<typeof shownPills>>[number];

/** A pill's lane and key, so the same model in two levels counts in each. */
const placed = (pills: readonly Pill[]) => pills.map((pill) => `${pill.lane} ${pill.key}`).sort();

/** The models among `pills`, each once however many levels hold it. */
const modelCount = (pills: readonly Pill[]) => new Set(pills.map((pill) => pill.key)).size;

/** Whether a word shows on a pill or sits in its key, as a person reads the board. */
const holds = (word: string) => (pill: Pill) =>
  `${pill.words} ${pill.key}`.toLowerCase().includes(word);

// The Models board's filter row narrows a long board down: one row above
// every lane narrows them all, from the keyboard. Command search opens it
// on a folded board, words and a provider narrow it, Clear filter and
// Escape bring the board back, the New pill keeps the models that arrived
// since, a row's Model slots opens it on that row's provider, folding and
// closing Settings forget it, and command search opens it from the main
// window with Settings closed.
test("the Models board's filter narrows every lane, from the keyboard", async () => {
  test.setTimeout(3 * 60_000);
  const userDataDir = scratchDir("infinitary-e2e-");
  seedTwoKeys(userDataDir);
  seedGoMet(userDataDir);
  const app = await launchApp({ userDataDir });
  try {
    const { page } = app;
    const models = await openModels(page);
    await expect(models.locator("[data-slot-group] [data-model-row]").first()).toBeVisible({
      timeout: 30_000,
    });
    const all = await shownPills(models);
    const total = modelCount(all);
    expect(all.some((pill) => pill.key.startsWith("xai/"))).toBe(true);
    expect(all.some((pill) => pill.key.startsWith("opencode-go/"))).toBe(true);
    await expect(filterCount(models)).toHaveText(m.settingsLevelsFilterTotal({ count: total }));

    /**
     * The lanes hold exactly the unfiltered board's pills that `keep`
     * keeps, and a lane the filter emptied says so; returns how many
     * models that leaves.
     */
    const expectShown = async (keep: (pill: Pill) => boolean): Promise<number> => {
      const kept = all.filter(keep);
      await expect.poll(async () => placed(await shownPills(models))).toEqual(placed(kept));
      for (const lane of ["premium", "high", "medium", "low", "off"] as const) {
        const emptied =
          all.some((pill) => pill.lane === lane) && !kept.some((pill) => pill.lane === lane);
        await expect(
          levelLane(models, lane).getByText(m.settingsLevelsFilterNoMatch(), { exact: true }),
        ).toHaveCount(emptied ? 1 : 0);
      }
      const shown = modelCount(kept);
      await expect(filterCount(models)).toHaveText(
        shown === total
          ? m.settingsLevelsFilterTotal({ count: total })
          : m.settingsLevelsFilterShown({ shown: String(shown), total: String(total) }),
      );
      return shown;
    };

    // Command search unfolds a folded board with focus in the field.
    const head = models.getByRole("button", { name: /^Models/ });
    await pressKey(head, "Enter");
    await expect(head).toHaveAttribute("aria-expanded", "false");
    await runFromSearch(app.app, page, "models.filter");
    await expect(head).toHaveAttribute("aria-expanded", "true");
    const field = modelsFilterField(models);
    await expect(field).toBeFocused();

    // Words narrow every lane to the models holding them.
    await typeInto(field, "grok");
    const grok = await expectShown(holds("grok"));
    expect(grok).toBeGreaterThan(0);
    expect(grok).toBeLessThan(total);

    // Space on a provider's pill keeps that provider's models alone.
    const grokPill = providerFilter(models, GROK);
    await pressKey(grokPill, "Space");
    await expect(grokPill).toBeChecked();
    const grokOnly = await expectShown(
      (pill) => holds("grok")(pill) && pill.key.startsWith("xai/"),
    );
    expect(grokOnly).toBeLessThan(grok);

    // Clear filter brings every model back and focus to the field.
    const clear = models.getByRole("button", { name: m.settingsLevelsFilterClear(), exact: true });
    await pressKey(clear, "Enter");
    await expectShown(() => true);
    await expect(field).toBeFocused();
    await expect(field).toHaveValue("");
    await expect(grokPill).not.toBeChecked();
    await expect(clear).toHaveCount(0);

    // Escape in a field holding words takes the words alone: Settings stays.
    await typeInto(field, "flash");
    expect(await expectShown(holds("flash"))).toBeLessThan(total);
    await pressKey(field, "Escape");
    await expect(field).toHaveValue("");
    await expectShown(() => true);
    await expect(page.getByRole("tab", { name: "Intelligence" })).toBeVisible();

    // The New pill keeps exactly the models that arrived since the install
    // met their provider, in a level and in Not in use alike.
    const arrived = (pill: Pill) => pill.key.startsWith("opencode-go/") && !(pill.key in GO_MET);
    expect(new Set(all.filter(arrived).map((pill) => pill.lane))).toEqual(new Set(["high", "off"]));
    const newOnly = newFilter(models);
    await pressKey(newOnly, "Space");
    await expect(newOnly).toBeChecked();
    await expectShown(arrived);
    await pressKey(newOnly, "Space");
    await expect(newOnly).not.toBeChecked();
    await expectShown(() => true);

    // A row's Model slots opens the board on that row's provider alone.
    const kebab = page
      .locator(`[data-account-row="${GO_ACCOUNT}"]`)
      .getByRole("button", { name: m.settingsSubscriptionsRowActions({ account: "Go key" }) });
    await focusOn(kebab);
    await pressKey(kebab, "Enter");
    const slots = page.getByRole("menuitem", {
      name: new RegExp(m.settingsSubscriptionsMenuModelSlots()),
    });
    await focusOn(slots);
    await pressKey(slots, "Enter");
    await expect(providerFilter(models, GO)).toBeChecked();
    expect(await expectShown((pill) => pill.key.startsWith("opencode-go/"))).toBeLessThan(total);

    // Folding the board forgets the filter, words and provider alike: it
    // unfolds whole.
    await focusOn(field);
    await typeInto(field, "flash");
    expect(
      await expectShown((pill) => holds("flash")(pill) && pill.key.startsWith("opencode-go/")),
    ).toBeGreaterThan(0);
    await pressKey(head, "Enter");
    await expect(head).toHaveAttribute("aria-expanded", "false");
    await pressKey(head, "Enter");
    await expect(head).toHaveAttribute("aria-expanded", "true");
    await expect(field).toHaveValue("");
    await expect(providerFilter(models, GO)).not.toBeChecked();
    await expectShown(() => true);

    // Words typed and a provider picked: Escape from the provider's pill
    // leaves Settings with both on.
    const goPill = providerFilter(models, GO);
    await focusOn(field);
    await typeInto(field, "kimi");
    await pressKey(goPill, "Space");
    await expect(goPill).toBeChecked();
    expect(
      await expectShown((pill) => holds("kimi")(pill) && pill.key.startsWith("opencode-go/")),
    ).toBeGreaterThan(0);
    await expect(field).toHaveValue("kimi");
    const intelligence = page.getByRole("tab", { name: "Intelligence" });
    await pressKey(goPill, "Escape");
    await expect(intelligence).toHaveCount(0);

    // From the main window, command search opens Settings on the unfolded
    // board with focus in the field, once the board has drawn, and closing
    // Settings forgot the words and the provider: every model shows.
    await runFromSearch(app.app, page, "models.filter");
    await expect(intelligence).toHaveAttribute("aria-selected", "true");
    await expect(head).toHaveAttribute("aria-expanded", "true");
    await expect(field).toBeFocused();
    await expect(field).toHaveValue("");
    await expect(goPill).not.toBeChecked();
    await expectShown(() => true);

    // Escape in an empty field goes on as before: it leaves Settings.
    await pressKey(field, "Escape");
    await expect(intelligence).toHaveCount(0);
  } finally {
    await app.close();
  }
});

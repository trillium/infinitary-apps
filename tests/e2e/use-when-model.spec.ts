import { expect, test } from "@playwright/test";
import { ModelRules } from "../../src/core/routing/modelRules";
import { Router } from "../../src/core/routing/router";
import { openDatabase } from "../../src/core/storage/db";
import { DecisionStore } from "../../src/core/storage/decisionStore";
import { SettingsStore } from "../../src/core/storage/settingsStore";
import { seedTask } from "../../src/core/tasks/seedTask";
import { TaskService } from "../../src/core/tasks/taskService";
import * as m from "../../src/shared/i18n/messages.generated";
import { scratchDir } from "../helpers/scratchDirs";
import { seedAccountRegistry, seedAccountStore } from "./accountFixtures";
import { launchSignedInClaude } from "./claudeAccount";
import { launchClaudeCrew } from "./claudeCrew";
import type { LaunchedApp } from "./launch";
import { writeMockClaudeClient } from "./mockClaudeClient";
import { SPAWN_PROMPT_MARKER } from "./mockProvider";
import {
  expandDock,
  nowRow,
  openGroup,
  recordCard,
  startedLine,
  taskFact,
  taskKey,
  taskLine,
} from "./rails";
import { starterFor } from "./starters";
import { pressKey } from "./windowKeys";

/**
 * Use when on a model (FORK-223's part model-rules, docs/use-when.md, "On a
 * model"): in the built app, a rule saved through the real main process holds
 * a model now, and the model's panel in Settings, Intelligence, Models says
 * what holds it and why, reached by keys.
 */

test("a model's Use when rule saved in the app holds it and its panel names the rule", async () => {
  test.setTimeout(3 * 60_000);
  let launched: LaunchedApp | undefined;
  try {
    launched = await launchClaudeCrew();
    const { page } = launched;
    const view = () => page.evaluate(() => window.infinitary.models.slots());
    const model = (await view()).models.find((entry) => entry.slots.length > 0);
    if (!model) throw new Error("the app lists no slotted model");
    const key = `${model.provider}/${model.id}`;
    // Hours that open in two hours hold the model now, whatever the clock reads.
    const from = (new Date().getHours() + 2) % 24;
    const to = (from + 1) % 24;
    await page.evaluate(
      ({ k, a, b }) =>
        window.infinitary.models.setUseWhen(k, {
          when: [{ k: "hours", from: a, to: b, days: "every" }],
        }),
      { k: key, a: from, b: to },
    );
    await expect
      .poll(
        async () => (await view()).models.find((entry) => entry.id === model.id)?.useWhenState?.ok,
      )
      .toBe(false);

    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await page.getByRole("tab", { name: "Intelligence", exact: true }).click();
    const pill = page.locator(`[data-model-row="${key}"] button`).first();
    await pressKey(pill, "Enter");
    const line = page.locator("[data-model-use-when]");
    await expect(line).toBeVisible();
    await expect(line.locator("[data-use-when-tag]")).toContainText(/waits for/);
    await pressKey(line.getByRole("button", { name: m.settingsUseWhenModelWhyTitle() }), "Enter");
    await expect(line.locator("[data-use-when-why]")).toContainText("Skipped:");
  } finally {
    await launched?.close();
  }
});

const CLAUDE = { provider: "anthropic-claude", id: starterFor("anthropic-claude", "high") };
const CODEX = { provider: "openai-codex", id: starterFor("openai-codex", "high") };
const CLAUDE_ACCOUNT = "acct_cl_personal";

/**
 * A task routed through the real Router and ModelRules while a rule holds
 * Codex, dispatched on Claude and left in the record the way a start leaves
 * it; the rule opens in two hours, so it holds the model whatever the clock reads.
 */
function startTaskPastHeldModel(userDataDir: string, named: boolean): string {
  const db = openDatabase(userDataDir);
  try {
    const settings = new SettingsStore(db);
    const from = (new Date().getHours() + 2) % 24;
    settings.setModelUseWhen(`${CODEX.provider}/${CODEX.id}`, {
      when: [{ k: "hours", from, to: (from + 1) % 24, days: "every" }],
    });
    const tasks = new TaskService({ db });
    const router = new Router({
      decisions: new DecisionStore(db),
      settings,
      quota: {
        latestModels: () => ({
          generatedAt: new Date().toISOString(),
          models: [
            { provider: "claude", id: CLAUDE.id, label: "Claude", effectivePercentRemaining: 60 },
            { provider: "codex", id: CODEX.id, label: "Codex", effectivePercentRemaining: 60 },
          ],
        }),
        latest: () => undefined,
      } as never,
      availableModels: () => [CLAUDE, CODEX],
      modelRules: new ModelRules({
        rules: () => settings.modelUseWhen(),
        tasks: { listActive: () => [] },
        hereNow: () => false,
        lastHereAt: () => undefined,
        now: () => Date.now(),
      }),
    });
    const id = named ? "named-task" : "compared-task";
    seedTask(tasks, { id, title: id, status: "queued" });
    const routed = router.decide(
      id,
      id,
      {
        kind: "implement",
        basis: "plan",
        basis_verified: true,
        ...(named ? { override_model_id: CLAUDE.id } : {}),
      },
      { placed: { work: [], samples: [], charges: {} } },
    );
    expect(routed?.choice).toEqual(CLAUDE);
    tasks.starts.dispatch(id, {
      workspace: { repoDir: "", worktreeDir: "", branch: "" },
      accountId: CLAUDE_ACCOUNT,
      assignee: "crewmate",
      model: CLAUDE,
    });
    tasks.close(id, { status: "done", reason: "settled", actor: "host" });
    return id;
  } finally {
    db.close();
  }
}

test("a task's Why this model lists the model a rule passed over, and a named task lists none", async () => {
  test.setTimeout(4 * 60_000);
  const userDataDir = scratchDir("infinitary-use-when-why-");
  seedAccountStore(userDataDir, "anthropic-claude", CLAUDE_ACCOUNT, { recursive: true });
  seedAccountRegistry(
    userDataDir,
    [
      {
        id: CLAUDE_ACCOUNT,
        providerId: "anthropic-claude",
        kind: "subscription_oauth",
        label: "Personal",
        enabled: true,
        createdAt: 1,
      },
    ],
    {},
    {},
  );
  const compared = startTaskPastHeldModel(userDataDir, false);
  const named = startTaskPastHeldModel(userDataDir, true);
  const launched = await launchSignedInClaude(CLAUDE_ACCOUNT, {
    withMockProvider: true,
    userDataDir,
    env: {
      INFINITARY_CLAUDE_CLI: writeMockClaudeClient(scratchDir("infinitary-use-when-why-claude-")),
    },
  });
  try {
    await expandDock(launched.page, "now");
    await openGroup(launched.page, "landed");
    for (const [id, listed] of [
      [compared, true],
      [named, false],
    ] as const) {
      const detail = await launched.page.evaluate(
        (taskId) => window.infinitary.tasks.detail(taskId),
        id,
      );
      await pressKey(nowRow(launched.page, detail.key), "Enter");
      const why = taskFact(recordCard(launched.page), "why");
      await pressKey(why.locator("summary"), "Enter");
      const skipped = why.locator("[data-task-why-skipped]");
      if (listed) {
        await expect(skipped.locator("li")).toHaveCount(1);
        await expect(skipped).toContainText(m.uiTaskFactsModelSkipped());
        await expect(skipped.locator("li")).toContainText("Skipped:");
      } else {
        await expect(skipped).toHaveCount(0);
      }
      await launched.page.keyboard.press("Escape");
      await expect(recordCard(launched.page)).toBeHidden();
    }
  } finally {
    await launched.close();
  }
});

test("a task the app starts waits while every slotted model's rule holds it, and starts by itself once one allows it", async () => {
  test.setTimeout(4 * 60_000);
  const launched = await launchClaudeCrew();
  try {
    const { page } = launched;
    const slotted = (await page.evaluate(() => window.infinitary.models.slots())).models
      .filter((entry) => entry.slots.length > 0)
      .map((entry) => `${entry.provider}/${entry.id}`);
    expect(slotted.length).toBeGreaterThan(1);
    // Hours that open in two hours hold a model now, whatever the clock reads.
    const from = (new Date().getHours() + 2) % 24;
    for (const key of slotted)
      await page.evaluate(
        ({ k, a, b }) =>
          window.infinitary.models.setUseWhen(k, {
            when: [{ k: "hours", from: a, to: b, days: "every" }],
          }),
        { k: key, a: from, b: (from + 1) % 24 },
      );
    const title = "count the rivets";
    const input = page.getByRole("textbox", { name: "Task prompt" });
    await expect(input).toBeEnabled({ timeout: 30_000 });
    await input.fill(`${SPAWN_PROMPT_MARKER} ${title}`);
    await input.press("Enter");
    const key = await taskKey(page, title);
    const wait = taskLine(page, key, "progress", "status", "note", "report").filter({
      hasText:
        /Waiting: no model it could use is allowed to run this by its Use when rules until .*It starts by itself then/,
    });
    await expect(wait).toBeVisible({ timeout: 30_000 });

    const allowed = `${CLAUDE.provider}/${CLAUDE.id}`;
    const runsOn = () =>
      page.evaluate(async (needle) => {
        const found: string[] = [];
        const walk = (node: unknown): void => {
          if (!node || typeof node !== "object") return;
          const entry = node as { title?: unknown; model?: unknown };
          if (typeof entry.title === "string" && entry.title.includes(needle))
            found.push(String(entry.model));
          for (const value of Object.values(node)) walk(value);
        };
        walk(await window.infinitary.tasks.board());
        return found;
      }, title);
    expect(await runsOn()).not.toContain(allowed);
    await page.evaluate((key) => window.infinitary.models.setUseWhen(key, null), allowed);
    // No first mate turn is sent: the waiting task starts on the model whose rule opened.
    await expect(startedLine(page, key)).toBeVisible({ timeout: 60_000 });
    await expect.poll(runsOn, { timeout: 60_000 }).toContain(allowed);
  } finally {
    await launched.close();
  }
});

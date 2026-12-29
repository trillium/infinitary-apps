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
import { type LaunchedApp, SHORT_TICK } from "./launch";
import { writeMockClaudeClient } from "./mockClaudeClient";
import { SPAWN_PROMPT_MARKER } from "./mockProvider";
import {
  expandDock,
  noteLines,
  nowRow,
  openGroup,
  recordCard,
  reportLine,
  startedLine,
  taskFact,
  taskKey,
} from "./rails";
import { starterFor } from "./starters";
import { pressKey } from "./windowKeys";

/** Words of a catalog message around its blank, so a spec reads them from their owner. */
const HOLE = "\uE000";
const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const around = (message: string) => message.split(HOLE) as [string, string];

/**
 * Use when on a model (FORK-223's part model-rules, docs/use-when.md, "On a
 * model"): in the built app, a rule saved through the real main process holds
 * a model now, and the model's panel in Settings, Intelligence, Models says
 * what holds it and why, reached by keys; a task's Why this model lists the
 * model a rule passed over; and a task the app starts waits while every
 * model's rule holds it, starts by itself once one allows it, and moves to
 * another model at its next turn once its own is held.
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
    await expect(line.locator("[data-use-when-tag]")).toContainText(
      around(m.settingsUseWhenTagWaitsFor({ time: HOLE }))[0].trim(),
    );
    await pressKey(line.getByRole("button", { name: m.settingsUseWhenModelWhyTitle() }), "Enter");
    await expect(line.locator("[data-use-when-why]")).toContainText(
      around(m.settingsUseWhenWhySkipped({ reason: HOLE }))[0].trim(),
    );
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
    // A named task's record keeps the shape it was routed with, which says it named its model.
    const shape = {
      kind: "implement" as const,
      basis: "plan" as const,
      basis_verified: true,
      ...(named ? { override_model_id: CLAUDE.id } : {}),
    };
    seedTask(tasks, { id, title: id, status: "queued", shape });
    const routed = router.decide(id, id, shape, {
      placed: { work: [], samples: [], charges: {} },
    });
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
        await expect(skipped.locator("li")).toContainText(
          around(m.settingsUseWhenWhySkipped({ reason: HOLE }))[0].trim(),
        );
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

test("a task the app starts waits while every slotted model's rule holds it, starts by itself once one allows it, and moves to another model at its next turn once its own is held", async () => {
  test.setTimeout(4 * 60_000);
  const launched = await launchClaudeCrew({ env: SHORT_TICK });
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
    const [head, tail] = around(m.placeUseWhenWaitModels({ time: HOLE }));
    const wait = noteLines(page, key).filter({
      hasText: new RegExp(`${escaped(head)}.*${escaped(tail)}`),
    });
    await expect(wait).toBeVisible({ timeout: 30_000 });
    // Held, the task has no start line and no model.
    await expect(startedLine(page, key)).toHaveCount(0);

    const modelOf = () =>
      page.evaluate(
        async (id) =>
          (await window.infinitary.tasks.board()).tasks.find((t) => t.key === id)?.model,
        key,
      );
    const hold = (modelKey: string) =>
      page.evaluate(
        ({ k, a, b }) =>
          window.infinitary.models.setUseWhen(k, {
            when: [{ k: "hours", from: a, to: b, days: "every" }],
          }),
        { k: modelKey, a: from, b: (from + 1) % 24 },
      );
    const allowed = `${CLAUDE.provider}/${CLAUDE.id}`;
    await page.evaluate((id) => window.infinitary.models.setUseWhen(id, null), allowed);
    // No first mate turn is sent: the waiting task starts on the model whose rule opened.
    await expect(startedLine(page, key)).toBeVisible({ timeout: 60_000 });
    await expect.poll(modelOf, { timeout: 60_000 }).toBe(allowed);

    // The running task's model is held again and another opens: its next turn moves there.
    const other = slotted.find((id) => id !== allowed && id.startsWith(`${CLAUDE.provider}/`));
    if (!other) throw new Error("no second slotted Claude model");
    // The same level as the running task, so its next conversation may open there.
    await page.evaluate(
      (id) => window.infinitary.models.setSlotMembership(id, "high", true),
      other,
    );
    await page.evaluate((id) => window.infinitary.models.setUseWhen(id, null), other);
    await hold(allowed);
    const taskId = await page.evaluate(
      async (id) => (await window.infinitary.tasks.board()).tasks.find((t) => t.key === id)?.id,
      key,
    );
    if (!taskId) throw new Error("the board lists no such task");
    // A steer sent mid-turn rides that turn; the next turn opens once the task has reported.
    await expect(reportLine(page, key)).toBeVisible({ timeout: 60_000 });
    await page.evaluate(([id, words]) => window.infinitary.task.steer(id, words), [
      taskId,
      "keep going",
    ] as const);
    await expect.poll(modelOf, { timeout: 60_000 }).toBe(other);
  } finally {
    await launched.close();
  }
});

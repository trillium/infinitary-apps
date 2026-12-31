import type { ActionName } from "@shared/actions";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { seedAccountRegistry, seedAccountRoot } from "../../tests/e2e/accountFixtures";
import { fakeHost } from "../../tests/helpers/bootedCore";
import { scratchDir } from "../../tests/helpers/scratchDirs";
import { type Core, startCore } from "./index";
import { createAppTools } from "./pi/appTools";
import { catalogRefreshesSettled } from "./pi/modelRuntime";
import { seedTask } from "./tasks/seedTask";

vi.mock("./utilityQos", async (importOriginal) =>
  (await import("../../tests/helpers/unclampedQos")).unclampedQos(importOriginal),
);

/**
 * The account model rules as the first mate sets them for the captain
 * (docs/fork_account-models.md): through app_change in the whole core, over
 * stand-in Claude accounts in a scratch home. Each change is saved, read back
 * by app_state, kept across a restart and named on one Activity line; each
 * refusal saves nothing and says what passes.
 */

const CLAUDE = "anthropic-claude";
const SHARED = "acct_shared";
const PERSONAL = "acct_personal";
const FABLE_FAMILY = `${CLAUDE}/claude-fable-*`;
const FABLE = { provider: CLAUDE, id: "claude-fable-5-2" };
const OPUS = { provider: CLAUDE, id: "claude-opus-5-6" };

describe("the account model rules, set by the first mate through the whole core", () => {
  let home: string;
  let core: Core;

  const start = async () => {
    core = await startCore(fakeHost(home).host);
  };
  const stop = async () => {
    await core?.dispose();
    await core?.services.workspace.poolSettled();
    await core?.services.workspace.deletionsSettled();
    await catalogRefreshesSettled();
  };

  beforeAll(async () => {
    home = scratchDir("infinitary-account-models-");
    seedAccountRoot(home);
    seedAccountRegistry(home, [
      {
        id: SHARED,
        providerId: CLAUDE,
        kind: "subscription_oauth",
        label: "Shared",
        enabled: true,
        createdAt: 1,
      },
      {
        id: PERSONAL,
        providerId: CLAUDE,
        kind: "subscription_oauth",
        label: "Personal",
        enabled: true,
        createdAt: 2,
      },
      {
        id: "acct_codex",
        providerId: "openai-codex",
        kind: "subscription_oauth",
        label: "Codex",
        enabled: true,
        createdAt: 3,
      },
    ]);
    vi.stubEnv("HOME", home);
    vi.stubEnv("CFFIXED_USER_HOME", home);
    vi.stubEnv("INFINITARY_CLAUDE_CLI", "/nonexistent-test-claude");
    vi.stubEnv("PI_OFFLINE", "1");
    await start();
  }, 60_000);

  afterAll(async () => {
    await stop();
    vi.unstubAllEnvs();
  });

  const tool = (name: "app_change" | "app_state") => {
    const found = createAppTools({
      dispatch: core.dispatch,
      actor: () => ({ kind: "firstmate", wake: "captain" }),
    }).find((each) => each.name === name);
    if (!found) throw new Error(`Missing ${name}`);
    return found;
  };
  const operations = () => core.services.tasks.list().filter((task) => task.kind === "operation");
  /** Runs one action as the captain asked it; answers what it said and the Activity lines it left. */
  const asked = async (action: ActionName, value: Record<string, unknown>) => {
    const before = new Set(operations().map((task) => task.id));
    const answer = await tool("app_change").run({ action, value, evidence: "Please." });
    let ok = true;
    try {
      JSON.parse(answer.text);
    } catch {
      ok = false;
    }
    return {
      ok,
      text: answer.text,
      lines: operations()
        .filter((task) => !before.has(task.id))
        .map((task) => task.title),
    };
  };
  const line = async (action: ActionName) =>
    JSON.parse((await tool("app_state").run({ area: "intelligence" })).text).find(
      (each: { action: string }) => each.action === action,
    ).current;
  const view = () => core.dispatch("inf:accounts:model-rules:read", []);
  let seeded = 0;
  /**
   * Whether the crew, as the home wires it, lets started work on `model`
   * move onto `account`: a task on the other account is asked to move there,
   * and the rules' own refusal is told from every other answer.
   */
  const mayMoveOnto = async (account: string, model: { provider: string; id: string }) => {
    seeded += 1;
    const task = seedTask(core.services.tasks, {
      id: `task-move-${seeded}`,
      title: `Move ${seeded}`,
      status: "idle",
      accountId: account === SHARED ? PERSONAL : SHARED,
      model,
    });
    const answer = await core.services.supervisor.moves.switchAccount(task.id, account);
    core.services.tasks.close(task.id, { status: "dropped", reason: "cancelled", actor: "host" });
    return answer.said.m !== "crewmateSwitchModelRule";
  };

  it("reads no rule and the switch on in a fresh home", async () => {
    expect(await view()).toMatchObject({ on: true, rules: { accounts: {}, only: {} } });
    expect((await view()).accounts.map((row) => [row.key, row.label])).toEqual([
      [SHARED, "Shared"],
      [PERSONAL, "Personal"],
    ]);
    expect(await line("model-account-rules")).toEqual({ enabled: true });
    expect(await mayMoveOnto(PERSONAL, FABLE)).toBe(true);
  });

  it("sets an account's models and a model's one account, reads them back and leaves one Activity line each", async () => {
    const account = await asked("allowed-models", { account: "Shared", models: ["fable"] });
    expect(account.ok, account.text).toBe(true);
    expect(account.lines).toEqual(["account Shared runs only claude-fable-*"]);
    const only = await asked("model-only-on", { model: "fable", accounts: [{ account: SHARED }] });
    expect(only.ok, only.text).toBe(true);
    expect(only.lines).toEqual(["claude-fable-* runs on only Shared"]);
    const read = await line("allowed-models");
    expect(read.only).toEqual({ [FABLE_FAMILY]: [SHARED] });
    expect(read.accounts).toEqual([
      expect.objectContaining({
        key: SHARED,
        label: "Shared",
        models: [FABLE_FAMILY],
        onlyHere: [FABLE_FAMILY],
        keptOut: expect.arrayContaining([OPUS.id, "claude-sonnet-5-6", "claude-haiku-5-5"]),
      }),
      expect.objectContaining({ key: PERSONAL, models: null, keptOut: [FABLE.id] }),
    ]);
    // The crew obeys them at once.
    expect(await mayMoveOnto(SHARED, FABLE)).toBe(true);
    expect(await mayMoveOnto(SHARED, OPUS)).toBe(false);
    expect(await mayMoveOnto(PERSONAL, FABLE)).toBe(false);
    expect(await mayMoveOnto(PERSONAL, OPUS)).toBe(true);
  });

  it("keeps the rules across a restart", async () => {
    const before = await view();
    await stop();
    await start();
    expect(await view()).toEqual(before);
    expect(await mayMoveOnto(PERSONAL, FABLE)).toBe(false);
  }, 60_000);

  it("refuses what it cannot name, in words that say what passes, and saves nothing", async () => {
    const before = await view();
    const unknown = await asked("allowed-models", { account: "nobody", models: ["fable"] });
    expect(unknown.ok).toBe(false);
    expect(unknown.text).toContain('No account on this computer is named "nobody"');
    expect(unknown.text).toContain("Name one of its Claude accounts by login email, name or id");
    const other = await asked("allowed-models", { account: "Codex", models: ["fable"] });
    expect(other.text).toContain("model rules cover Claude accounts only");
    const model = await asked("allowed-models", { account: "Personal", models: ["gpt-9"] });
    expect(model.text).toContain('No model here is named "gpt-9"');
    expect(model.text).toContain("It passes with a model id, a family such as claude-fable-*");
    const lock = await asked("model-only-on", {
      model: "opus",
      accounts: [{ account: "nobody" }],
    });
    expect(lock.text).toContain('No account on this computer is named "nobody"');
    for (const refused of [unknown, other, model, lock]) expect(refused.lines).toEqual([]);
    expect(await view()).toEqual(before);
  });

  it("refuses a rule that would forbid the account and model the first mate answers on", async () => {
    core.services.settings.setFirstmateModel(FABLE);
    core.services.settings.setFirstmateAccount(SHARED);
    try {
      const before = await view();
      const refused = await asked("allowed-models", { account: "Shared", models: ["opus"] });
      expect(refused.ok).toBe(false);
      expect(refused.text).toContain("Your first mate answers with claude-fable-5-2 on Shared");
      expect(refused.text).toContain("which this rule would forbid. Nothing changed.");
      expect(await view()).toEqual(before);
    } finally {
      core.services.settings.setFirstmateAccount(null);
      core.services.settings.setFirstmateModel(null);
    }
  });

  it("stops applying the rules while the switch is off, keeps them saved, and applies them again", async () => {
    const off = await asked("model-account-rules", { enabled: false });
    expect(off.lines).toEqual(["account model rules off"]);
    expect(await line("model-account-rules")).toEqual({ enabled: false });
    expect((await view()).rules.only).toEqual({ [FABLE_FAMILY]: [SHARED] });
    expect(await mayMoveOnto(PERSONAL, FABLE)).toBe(true);
    expect(await mayMoveOnto(SHARED, OPUS)).toBe(true);
    const on = await asked("model-account-rules", { enabled: true });
    expect(on.lines).toEqual(["account model rules on"]);
    expect(await mayMoveOnto(PERSONAL, FABLE)).toBe(false);
    expect(await mayMoveOnto(SHARED, OPUS)).toBe(false);
  });

  it("clears each rule with null, so every account runs every model again", async () => {
    const account = await asked("allowed-models", { account: SHARED, models: null });
    expect(account.lines).toEqual(["account Shared runs every model it serves"]);
    const only = await asked("model-only-on", { model: "claude-fable-*", accounts: null });
    expect(only.lines).toEqual(["claude-fable-* runs on any account"]);
    expect(await view()).toMatchObject({ rules: { accounts: {}, only: {} } });
    expect(await mayMoveOnto(PERSONAL, FABLE)).toBe(true);
    expect(await mayMoveOnto(SHARED, OPUS)).toBe(true);
  });
});

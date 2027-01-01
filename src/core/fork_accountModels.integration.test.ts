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
  // The stand-in accounts' sign-in cards come up whenever their checks end, each with a row that waits
  // on the captain: no change left it.
  const operations = () =>
    core.services.tasks
      .list()
      .filter((task) => task.kind === "operation" && task.gate?.kind !== "captain");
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
    JSON.parse((await tool("app_state").run({ action })).text).current;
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
      // With the rules off the same change is saved, and the view names the seat it would forbid.
      await asked("model-account-rules", { enabled: false });
      const saved = await asked("allowed-models", { account: "Shared", models: ["opus"] });
      expect(saved.ok, saved.text).toBe(true);
      expect((await view()).seatKept).toEqual({ account: "Shared", model: expect.any(String) });
      const on = await asked("model-account-rules", { enabled: true });
      expect(on.ok).toBe(false);
      expect(on.text).toContain("which this rule would forbid. Nothing changed.");
      await asked("allowed-models", { account: "Shared", models: ["fable"] });
      expect((await view()).seatKept).toBeUndefined();
      expect((await asked("model-account-rules", { enabled: true })).ok).toBe(true);
      expect(await view()).toEqual(before);
    } finally {
      core.services.settings.setFirstmateAccount(null);
      core.services.settings.setFirstmateModel(null);
    }
  });

  it("refuses a clear that matches no saved rule, and names an older rule a new one leaves in force", async () => {
    const before = await view();
    // The saved rule names the family; a clear that names one of its models removes nothing.
    const missed = await asked("model-only-on", { model: "claude-fable-5-2", accounts: null });
    expect(missed.ok).toBe(false);
    expect(missed.text).toContain("No rule is saved for claude-fable-5-2 itself");
    expect(missed.text).toContain(
      "These saved rules cover it and still hold: claude-fable-* stays kept to Shared.",
    );
    expect(missed.lines).toEqual([]);
    const none = await asked("allowed-models", { account: "Personal", models: null });
    expect(none.ok).toBe(false);
    expect(none.text).toContain("Personal has no models rule, so there was nothing to clear.");
    expect(none.text).toContain("What still limits it: claude-fable-* stays kept to Shared");
    expect(await view()).toEqual(before);
    // A rule for one model beside the family's: the answer and the Activity line name the one that stands.
    const beside = await asked("model-only-on", {
      model: "claude-fable-5-2",
      accounts: [{ account: "Shared" }],
    });
    expect(beside.ok, beside.text).toBe(true);
    expect(JSON.parse(beside.text)).toMatchObject({
      answer: { also: "claude-fable-* stays kept to Shared" },
    });
    // An Activity line is cut to its title's length, after the rule that stands is named.
    expect(beside.lines).toEqual([
      expect.stringMatching(/^claude-fable-5-2 runs on only Shared; claude-fable-\* stays kept/),
    ]);
    const cleared = await asked("model-only-on", { model: "claude-fable-5-2", accounts: null });
    expect(cleared.ok, cleared.text).toBe(true);
    expect(JSON.parse(cleared.text)).toMatchObject({
      answer: {
        runsOn: "the accounts its other rules name",
        also: "claude-fable-* stays kept to Shared",
      },
    });
    expect(cleared.lines).toEqual([
      expect.stringMatching(/^claude-fable-5-2 runs on the accounts its other rules name/),
    ]);
    expect(await view()).toEqual(before);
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

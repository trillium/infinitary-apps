import type { AccountModelRules } from "@shared/fork_accountModels";
import { CLAUDE_PROVIDER_ID } from "@shared/providers";
import { describe, expect, it } from "vitest";
import { modelLimitsOf } from "../../../tests/helpers/fork_launchFleet";
import { taskRuleCheck } from "../computers/fork_accountChoice";
import type { AccountSelectorOptions } from "../routing/accountRouter";
import { RuledAccountSelector } from "../routing/fork_ruledAccountSelector";
import { ruleHoldWait, searchChoiceThere, startLimit, switchLimit } from "./fork_accountModelGates";

/**
 * The account model rules where the crew meets them beside the account pick
 * (docs/fork_account-models.md): a move between accounts, a start, a waiting
 * reopen's words, and a search on a computer that runs work. Each reads the
 * real rules through the real selector. The first mate's seat has its own
 * file (`fork_ruledFlagship.test.ts`).
 */

const CLAUDE = CLAUDE_PROVIDER_ID;
const FABLE = { provider: CLAUDE, id: "claude-fable-5-2" };
const OPUS = { provider: CLAUDE, id: "claude-opus-5-6" };
const FABLE_FAMILY = `${CLAUDE}/claude-fable-*`;
/** The captain's first use: `shared` runs Fable and nothing else, and only it runs Fable. */
const FIRST_USE: AccountModelRules = {
  accounts: { shared: [FABLE_FAMILY] },
  only: { [FABLE_FAMILY]: ["shared"] },
};

describe("a move, a start and a wait under the account model rules", () => {
  /** The home's selector over two Claude accounts and the rules, with each task's model as its record names it. */
  const crew = (models: Record<string, typeof FABLE>, rules: AccountModelRules = FIRST_USE) => {
    const limits = modelLimitsOf(rules);
    const options: AccountSelectorOptions = {
      pool: {
        list: () =>
          ["personal", "shared"].map((id) => ({
            id,
            providerId: CLAUDE,
            label: id,
            enabled: true,
          })),
        pinnedAccount: () => undefined,
        connectedSync: () => true,
        withheldReason: () => undefined,
        markSelected: () => {},
      },
      quota: { latest: () => undefined },
      flagshipAccountId: () => null,
      decisions: { recordAccount: () => 0, latestRouting: () => undefined } as never,
    };
    const home = RuledAccountSelector.over(
      {
        rules: () => limits.rules(),
        key: () => limits.key(),
        taskModel: (taskId) => models[taskId],
      },
      null,
      options,
    );
    const there = RuledAccountSelector.over(
      { rules: () => limits.rules(), key: () => limits.key() },
      "mini",
      options,
    );
    return {
      rulesAllowTask: taskRuleCheck({ at: (deviceId) => (deviceId === null ? home : there) }),
    };
  };

  it("refuses moving work onto an account that may not run the model it runs on", () => {
    const accounts = crew({ "on-opus": OPUS, "on-fable": FABLE });
    expect(switchLimit(accounts, { id: "on-opus" }, "shared")).toBe("crewmateSwitchModelRule");
    expect(switchLimit(accounts, { id: "on-fable" }, "personal")).toBe("crewmateSwitchModelRule");
    expect(switchLimit(accounts, { id: "on-fable" }, "shared")).toBeUndefined();
    expect(switchLimit(accounts, { id: "on-opus" }, "personal")).toBeUndefined();
    // A task asked onto one account is told so first, as before.
    expect(
      switchLimit(accounts, { id: "on-opus", shape: { account_ask: "personal" } }, "shared"),
    ).toBe("crewmateSwitchAskedAccount");
  });

  it("lets running work go when a rule now keeps its account from its model", () => {
    const { rulesAllowTask } = crew({ "on-opus": OPUS, "on-fable": FABLE });
    expect(rulesAllowTask("shared", "on-opus")).toBe(false);
    expect(rulesAllowTask("personal", "on-fable")).toBe(false);
    expect(rulesAllowTask("shared", "on-fable")).toBe(true);
    expect(rulesAllowTask("personal", "on-opus")).toBe(true);
    // A task with no model on record yet is held by nothing.
    expect(rulesAllowTask("personal", "unrouted")).toBe(true);
  });

  /** The task record a start reads: `t1` runs on the first mate's computer, `t-mini` on the Mac mini. */
  const tasks = {
    get: (taskId: string) => ({ deviceId: taskId === "t-mini" ? "mini" : null }),
  };

  it("opens nothing on an account the rules keep from the start's model", () => {
    const options = { accounts: crew({}), tasks };
    expect(startLimit(options, "t1", "shared", FABLE)).toBeUndefined();
    expect(startLimit(options, "t1", "personal", OPUS)).toBeUndefined();
    expect(startLimit(options, "t1", "shared", OPUS)).toContain(
      "may run only claude-fable-* by its models rule",
    );
    expect(startLimit(options, "t1", "personal", FABLE)).toContain(
      "claude-fable-* is kept to other accounts by its rule",
    );
    // A start that names no model breaks no rule.
    expect(startLimit(options, "t1", "shared", undefined)).toBeUndefined();
  });

  it("leaves no computer to bind its own account for a model a rule could keep from it", () => {
    const options = { accounts: crew({}), tasks };
    // Fable is kept to named accounts, and the Mac mini would choose by itself.
    expect(startLimit(options, "t-mini", undefined, FABLE)).toContain(
      "no account that may run it serves where the task runs now",
    );
    // Opus is kept from no account there, so its own choice breaks no rule.
    expect(startLimit(options, "t-mini", undefined, OPUS)).toBeUndefined();
    // An account of that computer is read by its key there: `shared` on it is another account.
    expect(startLimit(options, "t-mini", "shared", FABLE)).toContain(
      "claude-fable-* is kept to other accounts by its rule",
    );
    const listed = {
      accounts: crew({}, { accounts: { "x@mini": [FABLE_FAMILY] }, only: {} }),
      tasks,
    };
    expect(startLimit(listed, "t-mini", undefined, OPUS)).toContain("did not start");
    expect(startLimit(listed, "t-mini", "x", FABLE)).toBeUndefined();
    // That rule is the Mac mini's account's alone: a start elsewhere reads none of it.
    expect(startLimit(listed, "t1", undefined, OPUS)).toBeUndefined();
    // A model of another provider, which none of those accounts could be bound for, is kept from nothing.
    const other = { provider: "my-provider", id: "my-model" };
    expect(startLimit(listed, "t-mini", undefined, other)).toBeUndefined();
    expect(startLimit(options, "t1", undefined, other)).toBeUndefined();
  });

  it("keeps a task's asked account and model ahead of the rules, in the words they had", () => {
    const options = {
      accounts: crew({}),
      tasks: { get: () => ({ deviceId: null, shape: { account_ask: "personal" } }) },
    };
    expect(startLimit(options, "t1", "shared", FABLE)).toContain("asked to run on one account");
  });

  it("answers a work computer's Claude search off while a rule could keep one of its accounts from the row's model", async () => {
    const HAIKU = { provider: CLAUDE, id: "claude-haiku-5-5" };
    const answer = (model?: typeof FABLE) =>
      Promise.resolve({
        choice: { claude: true, codex: true },
        models: model ? { claude: model } : {},
      });
    const first = crew({});
    // No rule names Haiku or an account of the Mac mini, so its own choice breaks none.
    expect((await searchChoiceThere(first, { machineId: "mini" }, answer(HAIKU))).choice).toEqual({
      claude: true,
      codex: true,
    });
    // Fable is kept to named accounts, and the Mac mini would bind one of its own.
    expect((await searchChoiceThere(first, { machineId: "mini" }, answer(FABLE))).choice).toEqual({
      claude: false,
      codex: true,
    });
    // An account there with a list takes no search on a model the list leaves out, or on one nobody named.
    const listed = crew({}, { accounts: { "x@mini": [FABLE_FAMILY] }, only: {} });
    expect(
      (await searchChoiceThere(listed, { machineId: "mini" }, answer(HAIKU))).choice.claude,
    ).toBe(false);
    expect((await searchChoiceThere(listed, { machineId: "mini" }, answer())).choice.claude).toBe(
      false,
    );
    // A Claude crewmate's own row searches on its own account and model, which its turns already obey.
    expect(
      (await searchChoiceThere(listed, { machineId: "mini", model: OPUS }, answer(HAIKU))).choice
        .claude,
    ).toBe(true);
    // Another computer's rule is not this one's.
    expect(
      (await searchChoiceThere(listed, { machineId: "other" }, answer(HAIKU))).choice.claude,
    ).toBe(true);
  });

  it("says the rules' own wait for a reopen they hold, and Use when's for its own", () => {
    expect(ruleHoldWait({ accountModels: FABLE.id }, 0)).toMatchObject({
      kind: "model",
      words: expect.stringContaining(`no account allowed to run ${FABLE.id} can take this now`),
      said: { m: "placeModelRuleWait" },
    });
    expect(ruleHoldWait({ spent: true }, 0).said).toMatchObject({ m: "placeUseWhenWaitSpent" });
  });
});

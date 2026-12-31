import type { AccountModelRules } from "@shared/fork_accountModels";
import { CLAUDE_PROVIDER_ID } from "@shared/providers";
import { describe, expect, it } from "vitest";
import { modelLimitsOf } from "../../../tests/helpers/fork_launchFleet";
import { taskRuleCheck } from "../computers/fork_accountChoice";
import type { ModelRuntime } from "../pi/types";
import type { AccountSelectorOptions } from "../routing/accountRouter";
import { accountModelLimits } from "../routing/fork_accountModelLimits";
import { RuledAccountSelector } from "../routing/fork_ruledAccountSelector";
import { Flagship, type FlagshipVaultView } from "./flagship";
import { ruleHoldWait, seatRules, startLimit, switchLimit } from "./fork_accountModelGates";

/**
 * The account model rules where the crew meets them beside the account pick
 * (docs/fork_account-models.md): the first mate's own seat, a move between
 * accounts, a start, and a waiting reopen's words. Each reads the real rules
 * through the real selector or seat.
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

/** A settings store's part the rules and the seat read: the rules' rows and the first mate's model and account. */
function settingsOf(seat: { account: string | null; model: typeof FABLE | null }) {
  const kept = new Map<string, unknown>();
  const store = {
    has: (key: string) => kept.has(key),
    get: (key: string) => kept.get(key),
    set: (key: string, value: unknown) => void kept.set(key, value),
    remove: (key: string) => void kept.delete(key),
    keys: () => [...kept.keys()],
  };
  return {
    prefixed: () => store,
    getFirstmateModel: () => seat.model,
    getFirstmateAccount: () => seat.account,
    setFirstmateAccount: (accountId: string | null) => {
      seat.account = accountId;
    },
  };
}

function vaultOf(ids: readonly string[]): FlagshipVaultView {
  const accounts = ids.map((id) => ({ id, providerId: CLAUDE, label: id, enabled: true }));
  return {
    list: (providerId?: string) =>
      accounts.filter((account) => !providerId || account.providerId === providerId),
    get: (accountId) => accounts.find((account) => account.id === accountId),
    connectedSync: () => true,
    servesSync: () => true,
    withheldReason: () => undefined,
    withheldDetail: () => undefined,
    keepsGoingOnCredits: () => false,
    cutOff: () => undefined,
    tryAgain: () => false,
    runtimeFor: async () => ({}) as ModelRuntime,
    binding: () => ({ via: "own-folder" }),
  };
}

describe("the first mate's seat under the account model rules", () => {
  const seatOf = (seat: { account: string | null; model: typeof FABLE | null }) => {
    const settings = settingsOf(seat);
    accountModelLimits(settings as never).save(FIRST_USE);
    const flagship = new Flagship({
      vault: vaultOf(["personal", "shared"]),
      settings,
      quota: { latest: () => undefined },
      baseRuntime: {} as ModelRuntime,
      rulesAllow: seatRules({ ruleVerdict: () => ({ ok: true }) }, settings as never),
    });
    return { flagship, settings };
  };

  it("takes only an account the rules let run the first mate's model", () => {
    const fable = seatOf({ account: null, model: FABLE });
    expect(fable.flagship.isEligible("shared")).toBe(true);
    expect(fable.flagship.isEligible("personal")).toBe(false);
    expect(fable.flagship.deriveForProvider(CLAUDE)).toBe("shared");
    expect(fable.flagship.ineligibilityReason("personal")).toBe(
      "personal cannot run your first mate.",
    );
    const opus = seatOf({ account: null, model: OPUS });
    expect(opus.flagship.isEligible("shared")).toBe(false);
    expect(opus.flagship.deriveForProvider(CLAUDE)).toBe("personal");
  });

  it("moves a seat pinned to an account the rules keep from its model onto one they allow", () => {
    const { flagship, settings } = seatOf({ account: "personal", model: FABLE });
    expect(flagship.resolveAccountId(CLAUDE)).toBe("shared");
    expect(settings.getFirstmateAccount()).toBe("shared");
  });

  it("reads no rule while the switch is off or the first mate's model is chosen for it", () => {
    const off = seatOf({ account: null, model: FABLE });
    accountModelLimits(off.settings as never).setOn(false);
    expect(off.flagship.isEligible("personal")).toBe(true);
    const unnamed = seatOf({ account: null, model: null });
    expect(unnamed.flagship.isEligible("personal")).toBe(true);
    expect(unnamed.flagship.isEligible("shared")).toBe(true);
  });
});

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

  it("says the rules' own wait for a reopen they hold, and Use when's for its own", () => {
    expect(ruleHoldWait({ accountModels: FABLE.id }, 0)).toMatchObject({
      kind: "model",
      words: expect.stringContaining(`no account allowed to run ${FABLE.id} can take this now`),
      said: { m: "placeModelRuleWait" },
    });
    expect(ruleHoldWait({ spent: true }, 0).said).toMatchObject({ m: "placeUseWhenWaitSpent" });
  });
});

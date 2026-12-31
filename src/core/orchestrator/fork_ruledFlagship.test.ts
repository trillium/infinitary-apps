import type { AccountModelRules } from "@shared/fork_accountModels";
import { CLAUDE_PROVIDER_ID } from "@shared/providers";
import { describe, expect, it } from "vitest";
import {
  type FakeSession,
  fakeClockEachTest,
  fakeSession,
  setup,
  tick,
} from "../../../tests/helpers/firstmateHarness";
import type { ModelRuntime } from "../pi/types";
import { accountModelLimits } from "../routing/fork_accountModelLimits";
import type { SessionSpec } from "../session/session";
import type { AccountDecisionInput } from "../storage/decisionStore";
import { Flagship, type FlagshipVaultView } from "./flagship";
import { seatRules } from "./fork_accountModelGates";
import {
  pickedSeatAccount,
  seatAccountFor,
  seatRefusal,
  seatRuns,
  seatUnderRules,
} from "./fork_ruledFlagship";

/**
 * The first mate's seat under the account model rules
 * (docs/fork_account-models.md): which account it stands on for its model,
 * for a model being picked before it is saved, and what a refusal says.
 * Each case reads the real rules through the real seat.
 */

fakeClockEachTest();

const CLAUDE = CLAUDE_PROVIDER_ID;
const FABLE = { provider: CLAUDE, id: "claude-fable-5-2" };
const OPUS = { provider: CLAUDE, id: "claude-opus-5-6" };
const SONNET = { provider: CLAUDE, id: "claude-sonnet-5-6" };
const CODEX = { provider: "openai-codex", id: "gpt-5.5" };
const FABLE_FAMILY = `${CLAUDE}/claude-fable-*`;
const OPUS_FAMILY = `${CLAUDE}/claude-opus-*`;
type Model = typeof FABLE;
/** The captain's first use: `shared` runs Fable and nothing else, and only it runs Fable. */
const FIRST_USE: AccountModelRules = {
  accounts: { shared: [FABLE_FAMILY] },
  only: { [FABLE_FAMILY]: ["shared"] },
};
/** Every Claude account has a list of its own. */
const EACH_LISTED: AccountModelRules = {
  accounts: { shared: [FABLE_FAMILY], personal: [OPUS_FAMILY] },
  only: {},
};

/** A settings store's part the rules and the seat read: the rules' rows and the first mate's model and account. */
function settingsOf(seat: { account: string | null; model: Model | null }) {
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

function vaultOf(ids: readonly string[], paused: readonly string[]): FlagshipVaultView {
  const accounts = ids.map((id) => ({
    id,
    providerId: CLAUDE,
    label: id,
    enabled: !paused.includes(id),
  }));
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

/** The real seat over two Claude accounts, `personal` and `shared`, under the rules given. */
function seatOf(
  seat: { account: string | null; model: Model | null },
  rules: AccountModelRules = FIRST_USE,
  paused: readonly string[] = [],
) {
  const settings = settingsOf(seat);
  accountModelLimits(settings as never).save(rules);
  const flagship = seatUnderRules(
    {
      vault: vaultOf(["personal", "shared"], paused),
      settings,
      quota: { latest: () => undefined },
      baseRuntime: {} as ModelRuntime,
    },
    seatRules({ ruleVerdict: () => ({ ok: true }) }, settings as never),
  );
  return { flagship, settings, seat };
}

describe("the account the first mate's seat stands on", () => {
  it("takes only an account the rules let run the first mate's model", () => {
    const fable = seatOf({ account: null, model: FABLE });
    expect(fable.flagship.isEligible("shared")).toBe(true);
    expect(fable.flagship.isEligible("personal")).toBe(false);
    expect(fable.flagship.deriveForProvider(CLAUDE)).toBe("shared");
    const opus = seatOf({ account: null, model: OPUS });
    expect(opus.flagship.isEligible("shared")).toBe(false);
    expect(opus.flagship.deriveForProvider(CLAUDE)).toBe("personal");
  });

  it("moves a seat pinned to an account the rules keep from its model onto one they allow", () => {
    const { flagship, settings } = seatOf({ account: "personal", model: FABLE });
    expect(flagship.resolveAccountId(CLAUDE)).toBe("shared");
    expect(settings.getFirstmateAccount()).toBe("shared");
  });

  it("reads no rule while the switch is off or no model is saved yet", () => {
    const off = seatOf({ account: null, model: FABLE });
    accountModelLimits(off.settings as never).setOn(false);
    expect(off.flagship.isEligible("personal")).toBe(true);
    const unnamed = seatOf({ account: null, model: null });
    expect(unnamed.flagship.isEligible("personal")).toBe(true);
    expect(unnamed.flagship.isEligible("shared")).toBe(true);
  });

  it("fails an attach the rules alone leave no account for in words that name the rule", async () => {
    // The first mate runs Fable, its one account is paused, and another account is signed in.
    const { flagship } = seatOf({ account: "shared", model: FABLE }, FIRST_USE, ["shared"]);
    await expect(flagship.resolveBinding(CLAUDE)).rejects.toThrow(
      "The account model rules leave your first mate no account to run Claude Fable 5.2 on: personal is not one of the accounts the rules keep Claude Fable models to (shared).",
    );
    // With no account signed in at all, the words stay upstream's.
    const none = seatOf({ account: "shared", model: FABLE }, FIRST_USE, ["personal", "shared"]);
    await expect(none.flagship.resolveBinding(CLAUDE)).rejects.toThrow("Claude is not connected.");
    // An account that may run the model binds as before.
    const open = seatOf({ account: null, model: FABLE });
    expect(await open.flagship.resolveBinding(CLAUDE)).toMatchObject({ accountId: "shared" });
  });

  it("says which rule keeps a pinned account from the first mate's model, and what passes", () => {
    const { flagship } = seatOf({ account: "shared", model: FABLE }, FIRST_USE, ["shared"]);
    expect(flagship.ineligibilityReason("personal")).toBe(
      "personal is not one of the accounts the rules keep Claude Fable models to (shared), so it cannot run your first mate on Claude Fable 5.2. Pick an account the account model rules let run Claude Fable 5.2, change your first mate's model to one personal may run first, or change the rules.",
    );
    // A fact that withholds the account says itself, as it does under no rule.
    expect(flagship.ineligibilityReason("shared")).toBe("shared is paused.");
    const listed = seatOf({ account: null, model: OPUS });
    expect(listed.flagship.ineligibilityReason("shared")).toMatch(
      /^shared runs only Claude Fable models, so it cannot run your first mate on Claude Opus 5\.6\./,
    );
    expect(listed.flagship.ineligibilityReason("personal")).toBeUndefined();
  });
});

describe("a model being picked for the first mate", () => {
  it("is judged itself, not the model saved before it", () => {
    // The first mate answers on another provider's model, and every Claude account has a list.
    const { flagship } = seatOf({ account: null, model: CODEX }, EACH_LISTED);
    expect(flagship.servesFirstmate(CLAUDE)).toBe(true);
    expect(flagship.isEligible("shared")).toBe(true);
    expect(pickedSeatAccount(flagship, OPUS)).toBe("personal");
    expect(pickedSeatAccount(flagship, FABLE)).toBe("shared");
  });

  it("takes the account that may run it while the saved model's one account is paused", () => {
    const { flagship } = seatOf({ account: "shared", model: FABLE }, FIRST_USE, ["shared"]);
    expect(flagship.servesFirstmate(CLAUDE)).toBe(true);
    expect(pickedSeatAccount(flagship, OPUS)).toBe("personal");
  });

  it("is refused before anything is saved when the rules alone leave it no account, naming each rule", () => {
    const kept = seatOf({ account: "personal", model: OPUS }, FIRST_USE, ["shared"]);
    expect(() => pickedSeatAccount(kept.flagship, FABLE)).toThrow(
      "The account model rules leave your first mate no account to run Claude Fable 5.2 on: personal is not one of the accounts the rules keep Claude Fable models to (shared). Pick a model one of these accounts may run, or change the rules.",
    );
    expect(kept.seat).toEqual({ account: "personal", model: OPUS });
    const listed = seatOf({ account: null, model: CODEX }, EACH_LISTED);
    expect(seatRefusal(listed.flagship, SONNET)).toContain(
      "no account to run Claude Sonnet 5.6 on: personal runs only Claude Opus models; shared runs only Claude Fable models.",
    );
    // A model kept to an account of another computer names no account this computer does not list.
    const elsewhere = seatOf(
      { account: null, model: CODEX },
      { accounts: {}, only: { [FABLE_FAMILY]: ["shared@mini"] } },
    );
    expect(seatRefusal(elsewhere.flagship, FABLE)).toContain(
      "personal is not one of the accounts the rules keep Claude Fable models to; shared is not one of the accounts the rules keep Claude Fable models to.",
    );
    // A rule saved for one model names it as the catalog does; an id stays only for a model the catalog does not name.
    const exact = seatOf(
      { account: null, model: CODEX },
      { accounts: { personal: [`${CLAUDE}/claude-opus-5-6`], shared: [FABLE_FAMILY] }, only: {} },
    );
    expect(seatRefusal(exact.flagship, { provider: CLAUDE, id: "claude-next-9" })).toContain(
      "no account to run claude-next-9 on: personal runs only Claude Opus 5.6; shared runs only Claude Fable models.",
    );
  });

  it("is left to upstream's own words when no account would serve whatever the rules said", () => {
    const { flagship } = seatOf({ account: null, model: OPUS }, FIRST_USE, ["personal", "shared"]);
    expect(seatRefusal(flagship, FABLE)).toBeUndefined();
    expect(pickedSeatAccount(flagship, FABLE)).toBeUndefined();
  });

  it("keeps a move on the seat's own account only while that account may run the named model", () => {
    const { flagship } = seatOf({ account: "personal", model: OPUS });
    expect(seatAccountFor(flagship, SONNET, "personal")).toBe("personal");
    expect(seatAccountFor(flagship, FABLE, "personal")).toBe("shared");
  });

  it("offers an automatic pick no model the rules alone leave no account for", () => {
    const { flagship } = seatOf({ account: "personal", model: OPUS }, FIRST_USE, ["shared"]);
    expect(seatRuns(flagship, FABLE)).toBe(false);
    expect(seatRuns(flagship, OPUS)).toBe(true);
    // With every account paused the rules are not why, so the pick stays upstream's.
    const none = seatOf({ account: null, model: OPUS }, FIRST_USE, ["personal", "shared"]);
    expect(seatRuns(none.flagship, FABLE)).toBe(true);
    const upstream = new Flagship({
      vault: vaultOf(["personal", "shared"], []),
      settings: settingsOf({ account: null, model: OPUS }),
      quota: { latest: () => undefined },
      baseRuntime: {} as ModelRuntime,
    });
    expect(seatRuns(upstream, FABLE)).toBe(true);
    expect(seatAccountFor(upstream, FABLE, "personal")).toBe("personal");
  });
});

describe("the first mate's own seat, on a pick in Settings and a move's card", () => {
  /** The first mate on two Claude accounts under the captain's first use, each seat answering for its model. */
  const firstmate = (model: Model, paused: readonly string[] = []) => {
    const opened: { spec: SessionSpec; session: FakeSession }[] = [];
    const ledger: AccountDecisionInput[] = [];
    const t = setup({
      availableModels: () => [FABLE, OPUS],
      flagship: (settings) =>
        seatUnderRules(
          {
            vault: vaultOf(["personal", "shared"], paused),
            settings,
            quota: { latest: () => undefined },
            baseRuntime: {} as ModelRuntime,
            decisions: { recordAccount: (input) => ledger.push(input) },
          },
          seatRules({ ruleVerdict: () => ({ ok: true }) }, settings),
        ),
      claudeSeat: async (spec) => {
        const session = fakeSession(spec.model);
        opened.push({ spec, session });
        return session;
      },
    });
    accountModelLimits(t.settings).save(FIRST_USE);
    t.settings.setFirstmateModel(model);
    const answer = async (text: string) => {
      const session = opened.at(-1)?.session;
      session?.emitTurnEnd(text);
      session?.resolveNextPrompt();
      await tick();
    };
    return { ...t, opened, ledger, answer };
  };

  it("moves to the account the rules let run a picked model, and tells its first turn", async () => {
    const t = firstmate(FABLE);
    await t.agent.converse("first");
    expect(t.agent.boundAccount()).toBe("shared");
    await t.answer("Answered on Fable.");

    await t.agent.applyModelSetting(OPUS);
    expect(t.settings.getFirstmateAccount()).toBe("personal");
    expect(t.ledger.at(-1)).toMatchObject({
      accountId: "personal",
      reasons: ["seat pinned", "the captain picked Claude (claude-opus-5-6) in Settings"],
    });
    expect(t.opened[1]?.spec.binding).toMatchObject({ backend: "claude", accountId: "personal" });
    await t.agent.converse("second");
    await tick();
    expect(t.opened[1]?.session.prompts[0]).toContain("Your seat moved on the captain's word");
  });

  it("refuses a picked model the rules leave no account for, and stays where it is", async () => {
    const t = firstmate(OPUS, ["shared"]);
    await t.agent.converse("first");
    expect(t.agent.boundAccount()).toBe("personal");
    await t.answer("Answered on Opus.");

    await expect(t.agent.applyModelSetting(FABLE)).rejects.toThrow(
      "The account model rules leave your first mate no account to run Claude Fable 5.2 on: personal is not one of the accounts the rules keep Claude Fable models to (shared). Pick a model one of these accounts may run, or change the rules.",
    );
    expect(t.settings.getFirstmateModel()).toEqual(OPUS);
    expect(t.settings.getFirstmateAccount()).toBe("personal");
    expect(t.opened).toHaveLength(1);
  });

  it("refuses a move's card onto such a model in the same words, and moves onto one an account may run", async () => {
    const t = firstmate(OPUS, ["shared"]);
    await t.agent.converse("first");
    await t.answer("Answered on Opus.");
    const { seat } = t.agent as unknown as {
      seat: { moveFlagship(target: string): Promise<void> };
    };

    await seat.moveFlagship(`${CLAUDE}/${FABLE.id}`);
    expect(t.settings.getFirstmateModel()).toEqual(OPUS);
    expect(t.opened).toHaveLength(1);
    await tick();
    const card = t.cards().find((entry) => entry.id === "card-fm-turn-failure");
    expect(card?.body).toContain(
      "The account model rules leave your first mate no account to run Claude Fable 5.2 on: personal is not one of the accounts the rules keep Claude Fable models to (shared).",
    );
  });

  it("takes a move's card to the account that may run its model", async () => {
    const t = firstmate(OPUS);
    await t.agent.converse("first");
    expect(t.agent.boundAccount()).toBe("personal");
    await t.answer("Answered on Opus.");
    const { seat } = t.agent as unknown as {
      seat: { moveFlagship(target: string): Promise<void> };
    };

    // A named model of the provider the seat is on keeps its account, unless a rule keeps that account from it.
    await seat.moveFlagship(`${CLAUDE}/${FABLE.id}`);
    expect(t.settings.getFirstmateModel()).toEqual(FABLE);
    expect(t.settings.getFirstmateAccount()).toBe("shared");
    expect(t.opened[1]?.spec.binding).toMatchObject({ backend: "claude", accountId: "shared" });
  });
});

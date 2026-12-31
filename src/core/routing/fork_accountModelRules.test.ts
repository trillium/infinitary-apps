import type { AccountModelRules } from "@shared/fork_accountModels";
import { describe, expect, it } from "vitest";
import { modelLimitsOf } from "../../../tests/helpers/fork_launchFleet";
import {
  AccountModelRuleChanges,
  ModelRuleRefused,
  type RuleAccount,
} from "./fork_accountModelRules";

/**
 * Setting the account model rules in a person's words
 * (docs/fork_account-models.md): an account by its id, name or login email, a
 * model by its id, name, family or one family word. Every refusal saves
 * nothing and says what passes.
 */

const CLAUDE = "anthropic-claude";
const KNOWN = [
  { provider: CLAUDE, id: "claude-fable-5-2", name: "Claude Fable 5.2" },
  { provider: CLAUDE, id: "claude-opus-5-6", name: "Claude Opus 5.6" },
  { provider: CLAUDE, id: "claude-opus-5-5", name: "Claude Opus 5.5" },
  { provider: CLAUDE, id: "claude-sonnet-5-6", name: "Claude Sonnet 5.6" },
];
const FABLE_FAMILY = `${CLAUDE}/claude-fable-*`;

function account(id: string, extra: Partial<RuleAccount> = {}): RuleAccount {
  return { id, providerId: CLAUDE, label: id, ...extra };
}

const HOME = [
  account("acct_shared", { label: "Shared", login: "shared@example.com" }),
  account("acct_one", { label: "Personal", login: "one@example.com" }),
  account("acct_codex", { providerId: "openai-codex", label: "Codex" }),
];
const MINI = [account("acct_shared", { label: "Shared", login: "shared@example.com" })];

function changes(
  rules?: AccountModelRules,
  seat?: { accountId: string; model: { provider: string; id: string } },
) {
  const limits = modelLimitsOf(rules);
  const made = new AccountModelRuleChanges({
    limits,
    // As the computer port answers: the first mate's own computer, the Mac mini, and one that has said nothing.
    at: (deviceId) =>
      ({
        home: { accounts: HOME },
        mini: { accounts: MINI, who: "Mac mini", where: "on Mac mini" },
      })[deviceId ?? "home"] ?? { accounts: undefined, who: "Mac Studio", where: "on Mac Studio" },
    devices: () => ["mini"],
    known: (providerId) => (providerId === CLAUDE ? KNOWN : []),
    seat: () => seat,
  });
  return { made, limits };
}

const refusal = (run: () => unknown): string => {
  try {
    run();
  } catch (caught) {
    if (caught instanceof ModelRuleRefused) return caught.message;
    throw caught;
  }
  throw new Error("It was not refused.");
};

describe("setting which models an account may run", () => {
  it("names the account by its login email, its name or its id, and a model by a family word", () => {
    for (const name of ["shared@example.com", "Shared", "shared", "acct_shared"]) {
      const { made, limits } = changes();
      const saved = made.setAccount({ account: name, models: ["fable"] });
      expect(limits.saved().accounts).toEqual({ acct_shared: [FABLE_FAMILY] });
      expect(saved).toMatchObject({ named: "Shared", now: "only claude-fable-*" });
    }
  });

  it("reads one family word as every generation of that family", () => {
    const { made, limits } = changes();
    made.setAccount({ account: "Shared", models: ["opus"] });
    expect(limits.saved().accounts.acct_shared).toEqual([`${CLAUDE}/claude-opus-*`]);
  });

  it("names a model by its id, its key, its name or its family", () => {
    const { made, limits } = changes();
    made.setAccount({
      account: "Shared",
      models: [
        "claude-opus-5-6",
        `${CLAUDE}/claude-sonnet-5-6`,
        "Claude Opus 5.5",
        "claude-fable-*",
        // Named twice, saved once.
        "fable",
      ],
    });
    expect(limits.saved().accounts.acct_shared).toEqual([
      `${CLAUDE}/claude-opus-5-6`,
      `${CLAUDE}/claude-sonnet-5-6`,
      `${CLAUDE}/claude-opus-5-5`,
      FABLE_FAMILY,
    ]);
  });

  it("keeps a computer's account by its own key there", () => {
    const { made, limits } = changes();
    const saved = made.setAccount({ account: "Shared", models: ["fable"], deviceId: "mini" });
    expect(limits.saved().accounts).toEqual({ "acct_shared@mini": [FABLE_FAMILY] });
    expect(saved.named).toBe("Shared on Mac mini");
  });

  it("lets the account run every model again with null, and clears a rule left for a removed account by its key", () => {
    const { made, limits } = changes({
      accounts: {
        acct_shared: [FABLE_FAMILY],
        acct_one: [FABLE_FAMILY],
        "acct_shared@mini": [FABLE_FAMILY],
        "gone@mini": [FABLE_FAMILY],
      },
      only: {},
    });
    expect(made.setAccount({ account: "Shared", models: null })).toMatchObject({
      named: "Shared",
      now: "every model it serves",
    });
    // Named by its id, it is still said by its name.
    expect(made.setAccount({ account: "acct_one", models: null }).named).toBe("Personal");
    expect(made.setAccount({ account: "acct_shared", models: null, deviceId: "mini" }).named).toBe(
      "Shared on Mac mini",
    );
    expect(made.setAccount({ account: "gone@mini", models: null }).named).toBe("gone@mini");
    expect(limits.saved().accounts).toEqual({});
  });

  it("refuses a clear for an account with no list, and says what still limits it", () => {
    const rules = { accounts: {}, only: { [FABLE_FAMILY]: ["acct_shared"] } };
    const { made, limits } = changes(rules);
    expect(refusal(() => made.setAccount({ account: "Personal", models: null }))).toBe(
      "Personal has no models rule, so there was nothing to clear. Nothing changed. What still limits it: claude-fable-* stays kept to Shared; model-only-on changes those.",
    );
    expect(refusal(() => made.setAccount({ account: "Shared", models: null }))).toBe(
      "Shared has no models rule, so there was nothing to clear. Nothing changed. No rule limits it.",
    );
    expect(limits.saved()).toEqual(rules);
  });

  it("says which models another rule still keeps from an account whose list is cleared or set", () => {
    const { made } = changes({
      accounts: { acct_one: [`${CLAUDE}/claude-opus-*`] },
      only: { [FABLE_FAMILY]: ["acct_shared"] },
    });
    // Listing a model that is kept to another account does not let this one run it.
    expect(made.setAccount({ account: "Personal", models: ["fable", "opus"] })).toMatchObject({
      now: "only claude-fable-*, claude-opus-*",
      also: "claude-fable-* stays kept to Shared",
    });
    expect(made.setAccount({ account: "Personal", models: ["opus"] }).also).toBeUndefined();
    expect(made.setAccount({ account: "Personal", models: null })).toMatchObject({
      now: "every model it serves that no other rule keeps from it",
      also: "claude-fable-* stays kept to Shared",
    });
  });

  it("refuses what it cannot name, saves nothing and says what passes", () => {
    const { made, limits } = changes();
    expect(refusal(() => made.setAccount({ account: "nobody", models: ["fable"] }))).toMatch(
      /No account on this computer is named "nobody"\. Nothing changed\. Name one of its Claude accounts.*Shared <shared@example\.com> \[id acct_shared\]/,
    );
    expect(refusal(() => made.setAccount({ account: "Codex", models: ["fable"] }))).toMatch(
      /is not a Claude account, and model rules cover Claude accounts only\. Nothing changed\./,
    );
    expect(refusal(() => made.setAccount({ account: "Shared", models: ["gpt-9"] }))).toMatch(
      /No model here is named "gpt-9"\. Nothing changed\. It passes with a model id.*Known: claude-fable-5-2/,
    );
    expect(refusal(() => made.setAccount({ account: "Shared", models: ["5"] }))).toMatch(
      /names more than one family of models \(claude-fable-5-\*, claude-opus-5-\*, claude-sonnet-5-\*\)\. Nothing changed\. Pass one of them\./,
    );
    expect(refusal(() => made.setAccount({ account: "Shared", models: ["gemini-*"] }))).toMatch(
      /No model here starts with "gemini-"\. Nothing changed\./,
    );
    expect(
      refusal(() => made.setAccount({ account: "Shared", models: ["fable"], deviceId: "ultra" })),
    ).toMatch(/has not said which accounts it has.*Nothing changed\./);
    expect(limits.saved()).toEqual({ accounts: {}, only: {} });
  });
});

describe("keeping a model to the accounts named", () => {
  it("saves the family with each account's key, on this computer and another", () => {
    const { made, limits } = changes();
    const saved = made.setOnly({
      model: "fable",
      accounts: [{ account: "shared@example.com" }, { account: "Shared", deviceId: "mini" }],
    });
    expect(limits.saved().only).toEqual({ [FABLE_FAMILY]: ["acct_shared", "acct_shared@mini"] });
    expect(saved).toMatchObject({
      named: "claude-fable-*",
      now: "only Shared, Shared on Mac mini",
    });
  });

  it("lets every account run it again with null", () => {
    const { made, limits } = changes({ accounts: {}, only: { [FABLE_FAMILY]: ["acct_shared"] } });
    expect(made.setOnly({ model: "fable", accounts: null })).toMatchObject({
      named: "claude-fable-*",
      now: "any account",
    });
    expect(limits.saved().only).toEqual({});
  });

  it("refuses a clear that matches no saved rule, and lists the saved rules that cover the model", () => {
    const FABLE_52 = `${CLAUDE}/claude-fable-5-2`;
    // The saved rule names one model, and the clear names its family.
    const one = changes({ accounts: {}, only: { [FABLE_52]: ["acct_shared"] } });
    expect(refusal(() => one.made.setOnly({ model: "fable", accounts: null }))).toBe(
      "No rule is saved for claude-fable-* itself, so there was nothing to clear. Nothing changed. These saved rules cover it and still hold: claude-fable-5-2 stays kept to Shared. Clear one by passing its model exactly as written here.",
    );
    expect(one.limits.saved().only).toEqual({ [FABLE_52]: ["acct_shared"] });
    // Passed as written there, it is cleared.
    expect(one.made.setOnly({ model: "claude-fable-5-2", accounts: null })).toMatchObject({
      named: "claude-fable-5-2",
      now: "any account",
    });
    expect(one.limits.saved().only).toEqual({});
    // The reverse: the saved rule names the family, and the clear names one model of it.
    const family = changes({ accounts: {}, only: { [FABLE_FAMILY]: ["acct_shared"] } });
    expect(
      refusal(() => family.made.setOnly({ model: "claude-fable-5-2", accounts: null })),
    ).toContain("These saved rules cover it and still hold: claude-fable-* stays kept to Shared.");
    expect(refusal(() => family.made.setOnly({ model: "opus", accounts: null }))).toBe(
      "No rule is saved for claude-opus-* itself, so there was nothing to clear. Nothing changed. No saved rule keeps it to named accounts.",
    );
    expect(family.limits.saved().only).toEqual({ [FABLE_FAMILY]: ["acct_shared"] });
  });

  it("names another saved rule that still covers the model when one is set or cleared", () => {
    const FABLE_52 = `${CLAUDE}/claude-fable-5-2`;
    const { made, limits } = changes({ accounts: {}, only: { [FABLE_52]: ["acct_one"] } });
    // Both rules hold, so claude-fable-5-2 runs on no account: the answer says the older one stands.
    expect(made.setOnly({ model: "fable", accounts: [{ account: "Shared" }] })).toMatchObject({
      named: "claude-fable-*",
      now: "only Shared",
      also: "claude-fable-5-2 stays kept to Personal",
    });
    expect(made.setOnly({ model: "fable", accounts: null })).toMatchObject({
      now: "the accounts its other rules name",
      also: "claude-fable-5-2 stays kept to Personal",
    });
    expect(limits.saved().only).toEqual({ [FABLE_52]: ["acct_one"] });
    // A rule for another family is no part of this one's answer.
    expect(made.setOnly({ model: "opus", accounts: [{ account: "Shared" }] }).also).toBeUndefined();
  });

  it("refuses an account it cannot name and saves nothing", () => {
    const { made, limits } = changes();
    expect(
      refusal(() => made.setOnly({ model: "fable", accounts: [{ account: "nobody" }] })),
    ).toMatch(/No account on this computer is named "nobody"/);
    expect(limits.saved().only).toEqual({});
  });
});

describe("the first mate's own seat", () => {
  const seat = { accountId: "acct_shared", model: { provider: CLAUDE, id: "claude-opus-5-6" } };

  it("refuses a rule that would forbid the account and model the first mate answers on", () => {
    const { made, limits } = changes(undefined, seat);
    expect(refusal(() => made.setAccount({ account: "Shared", models: ["fable"] }))).toMatch(
      /Your first mate answers with claude-opus-5-6 on Shared.*which this rule would forbid\. Nothing changed\. It passes once the first mate's model \(firstmate-model\) or account \(firstmate-account\)/,
    );
    expect(
      refusal(() => made.setOnly({ model: "opus", accounts: [{ account: "Personal" }] })),
    ).toMatch(/which this rule would forbid/);
    expect(limits.saved()).toEqual({ accounts: {}, only: {} });
    // A rule that leaves the seat alone is saved.
    made.setAccount({ account: "Shared", models: ["opus", "fable"] });
    expect(limits.saved().accounts.acct_shared).toHaveLength(2);
  });

  it("refuses turning the rules on while the saved ones would forbid the seat, and saves a rule while they are off", () => {
    const { made, limits } = changes(undefined, seat);
    expect(made.setOn(false)).toBe(false);
    made.setAccount({ account: "Shared", models: ["fable"] });
    expect(limits.saved().accounts).toEqual({ acct_shared: [FABLE_FAMILY] });
    expect(refusal(() => made.setOn(true))).toMatch(/which this rule would forbid/);
    expect(limits.on()).toBe(false);
  });
});

describe("reading the rules back", () => {
  it("lists each Claude account with its rule, what only it runs and what is kept from it", () => {
    const { made, limits } = changes({
      accounts: { acct_shared: [FABLE_FAMILY] },
      only: { [FABLE_FAMILY]: ["acct_shared"] },
    });
    const view = made.view();
    expect(view.on).toBe(true);
    expect(view.accounts).toEqual([
      {
        key: "acct_shared",
        label: "Shared",
        login: "shared@example.com",
        models: [FABLE_FAMILY],
        onlyHere: [FABLE_FAMILY],
        sharedHere: [],
        keptOut: ["claude-opus-5-6", "claude-opus-5-5", "claude-sonnet-5-6"],
      },
      {
        key: "acct_one",
        label: "Personal",
        login: "one@example.com",
        onlyHere: [],
        sharedHere: [],
        keptOut: ["claude-fable-5-2"],
      },
      {
        key: "acct_shared@mini",
        label: "Shared",
        login: "shared@example.com",
        where: "on Mac mini",
        onlyHere: [],
        sharedHere: [],
        keptOut: ["claude-fable-5-2"],
      },
    ]);
    expect(view.seatKept).toBeUndefined();
    // Off, the saved rules stay and nothing is kept from any account.
    limits.setOn(false);
    const off = made.view();
    expect(off.rules).toEqual(view.rules);
    expect(off.accounts.map((row) => row.keptOut)).toEqual([[], [], []]);
  });

  it("says a model is one account's alone only while no other account is named for it", () => {
    const { made } = changes({
      accounts: {},
      only: {
        [FABLE_FAMILY]: ["acct_shared", "acct_shared@mini"],
        [`${CLAUDE}/claude-opus-5-6`]: ["acct_one"],
      },
    });
    const rows = Object.fromEntries(made.view().accounts.map((row) => [row.key, row]));
    // One login on two computers: neither is the only account that runs Fable.
    expect(rows.acct_shared).toMatchObject({ onlyHere: [], sharedHere: [FABLE_FAMILY] });
    expect(rows["acct_shared@mini"]).toMatchObject({ onlyHere: [], sharedHere: [FABLE_FAMILY] });
    expect(rows.acct_one).toMatchObject({
      onlyHere: [`${CLAUDE}/claude-opus-5-6`],
      sharedHere: [],
    });
  });

  it("counts a model for the accounts whose own list lets them run it, whatever accounts it is kept to", () => {
    const { made } = changes({
      accounts: { acct_one: [`${CLAUDE}/claude-opus-*`] },
      only: { [FABLE_FAMILY]: ["acct_shared", "acct_one"] },
    });
    const rows = Object.fromEntries(made.view().accounts.map((row) => [row.key, row]));
    // Fable is kept to both, and Personal's own list keeps it from Fable: Shared alone runs it.
    expect(rows.acct_shared).toMatchObject({ onlyHere: [FABLE_FAMILY], sharedHere: [] });
    expect(rows.acct_one).toMatchObject({ onlyHere: [], sharedHere: [] });
  });

  it("names the first mate's seat while the saved rules would keep its account from its model", () => {
    const seat = { accountId: "acct_shared", model: { provider: CLAUDE, id: "claude-opus-5-6" } };
    const { made } = changes(undefined, seat);
    made.setOn(false);
    made.setAccount({ account: "Shared", models: ["fable"] });
    // As a person names them: the account by its name, the model by its catalog name.
    expect(made.view().seatKept).toEqual({ account: "Shared", model: "Claude Opus 5.6" });
    made.setAccount({ account: "Shared", models: ["fable", "opus"] });
    expect(made.view().seatKept).toBeUndefined();
  });
});

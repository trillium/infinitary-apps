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
        keptOut: ["claude-opus-5-6", "claude-opus-5-5", "claude-sonnet-5-6"],
      },
      {
        key: "acct_one",
        label: "Personal",
        login: "one@example.com",
        onlyHere: [],
        keptOut: ["claude-fable-5-2"],
      },
      {
        key: "acct_shared@mini",
        label: "Shared",
        login: "shared@example.com",
        where: "on Mac mini",
        onlyHere: [],
        keptOut: ["claude-fable-5-2"],
      },
    ]);
    // Off, the saved rules stay and nothing is kept from any account.
    limits.setOn(false);
    const off = made.view();
    expect(off.rules).toEqual(view.rules);
    expect(off.accounts.map((row) => row.keptOut)).toEqual([[], [], []]);
  });
});

import { describe, expect, it } from "vitest";
import {
  type AccountModelRules,
  accountMayRun,
  accountModelRulesSchema,
  modelPattern,
  modelRuleReason,
  patternNames,
  patternsOverlap,
  rulesKey,
} from "./fork_accountModels";
import { accountModelsLines } from "./fork_accountModelsActions";

const CLAUDE = "anthropic-claude";
const fable = { provider: CLAUDE, id: "claude-fable-5-2" };
const opus = { provider: CLAUDE, id: "claude-opus-5-6" };
const sonnet = { provider: CLAUDE, id: "claude-sonnet-5-6" };
const FABLE_FAMILY = `${CLAUDE}/claude-fable-*`;

describe("the account model rules", () => {
  it("lets every account run every model while no rule is saved", () => {
    const none: AccountModelRules = { accounts: {}, only: {} };
    for (const model of [fable, opus, sonnet])
      expect(accountMayRun(none, "acct_a", model)).toEqual({ ok: true });
  });

  it("keeps an account to the models its own list names, and says which", () => {
    const rules: AccountModelRules = { accounts: { acct_a: [FABLE_FAMILY] }, only: {} };
    expect(accountMayRun(rules, "acct_a", fable)).toEqual({ ok: true });
    expect(accountMayRun(rules, "acct_a", opus)).toEqual({
      ok: false,
      by: "account",
      models: [FABLE_FAMILY],
    });
    // Another account has no list, so the rule says nothing of it.
    expect(accountMayRun(rules, "acct_b", opus)).toEqual({ ok: true });
    expect(accountMayRun(rules, "acct_b", fable)).toEqual({ ok: true });
  });

  it("keeps a model to the accounts it names, on every other account", () => {
    const rules: AccountModelRules = { accounts: {}, only: { [FABLE_FAMILY]: ["acct_a"] } };
    expect(accountMayRun(rules, "acct_a", fable)).toEqual({ ok: true });
    expect(accountMayRun(rules, "acct_b", fable)).toEqual({
      ok: false,
      by: "model",
      model: FABLE_FAMILY,
      on: ["acct_a"],
    });
    expect(accountMayRun(rules, "acct_b", opus)).toEqual({ ok: true });
  });

  it("reads a computer's account by its own key, never the home account with the same id", () => {
    const rules: AccountModelRules = {
      accounts: {},
      only: { [FABLE_FAMILY]: ["acct_a@dev-1"] },
    };
    expect(accountMayRun(rules, "acct_a@dev-1", fable).ok).toBe(true);
    expect(accountMayRun(rules, "acct_a", fable).ok).toBe(false);
  });

  it("names a family by the start of its id, so the next generation is covered", () => {
    expect(patternNames(FABLE_FAMILY, { provider: CLAUDE, id: "claude-fable-6" })).toBe(true);
    expect(patternNames(FABLE_FAMILY, opus)).toBe(false);
    // An exact id names that one model only.
    expect(patternNames(`${CLAUDE}/claude-fable-5-2`, fable)).toBe(true);
    expect(
      patternNames(`${CLAUDE}/claude-fable-5-2`, { provider: CLAUDE, id: "claude-fable-6" }),
    ).toBe(false);
    // Another provider's model of the same id is another model.
    expect(patternNames(FABLE_FAMILY, { provider: "openrouter", id: "claude-fable-5-2" })).toBe(
      false,
    );
  });

  it("reads a model named by its allowance provider as the served one", () => {
    expect(modelPattern("claude", "claude-fable-5-2")).toBe(`${CLAUDE}/claude-fable-5-2`);
    expect(patternNames(FABLE_FAMILY, { provider: "claude", id: "claude-fable-5-2" })).toBe(true);
  });

  it("says why an account was passed over without naming the other account", () => {
    expect(modelRuleReason({ ok: false, by: "account", models: [FABLE_FAMILY] })).toBe(
      "its models rule lists only claude-fable-*",
    );
    expect(modelRuleReason({ ok: false, by: "model", model: FABLE_FAMILY, on: ["acct_a"] })).toBe(
      "claude-fable-* is kept to another account",
    );
  });

  it("reads the same rules as the same key whatever order they were saved in", () => {
    const one: AccountModelRules = {
      accounts: { acct_a: [FABLE_FAMILY, `${CLAUDE}/claude-opus-5-6`], acct_b: [FABLE_FAMILY] },
      only: {},
    };
    const other: AccountModelRules = {
      accounts: { acct_b: [FABLE_FAMILY], acct_a: [`${CLAUDE}/claude-opus-5-6`, FABLE_FAMILY] },
      only: {},
    };
    expect(rulesKey(one)).toBe(rulesKey(other));
    expect(rulesKey(one)).not.toBe(rulesKey({ accounts: { acct_a: [FABLE_FAMILY] }, only: {} }));
  });

  it("refuses a saved rule that names no model, a bare id or a family in the middle of an id", () => {
    const parse = (accounts: Record<string, string[]>) =>
      accountModelRulesSchema.safeParse({ accounts, only: {} }).success;
    expect(parse({ acct_a: [FABLE_FAMILY] })).toBe(true);
    expect(parse({ acct_a: [] })).toBe(false);
    expect(parse({ acct_a: ["claude-fable-5-2"] })).toBe(false);
    expect(parse({ acct_a: [`${CLAUDE}/claude-*-5`] })).toBe(false);
  });

  it("says two saved models overlap when one model could be named by both", () => {
    const one = `${CLAUDE}/claude-fable-5-2`;
    // A family and one of its models, either way round.
    expect(patternsOverlap(FABLE_FAMILY, one)).toBe(true);
    expect(patternsOverlap(one, FABLE_FAMILY)).toBe(true);
    // A family and a narrower one inside it.
    expect(patternsOverlap(`${CLAUDE}/claude-*`, FABLE_FAMILY)).toBe(true);
    expect(patternsOverlap(one, one)).toBe(true);
    // Another family, another model, and the same id under another provider.
    expect(patternsOverlap(FABLE_FAMILY, `${CLAUDE}/claude-opus-*`)).toBe(false);
    expect(patternsOverlap(one, `${CLAUDE}/claude-fable-5-1`)).toBe(false);
    expect(patternsOverlap(FABLE_FAMILY, "openrouter/claude-fable-5-2")).toBe(false);
  });

  it("reads an answer that is not the rules as nothing read, so the area's one read still answers", () => {
    const read = accountModelsLines["allowed-models"].readValue;
    for (const answer of [true, null, undefined, "no rules here", { on: true }])
      expect(read(answer)).toEqual({});
    expect(
      read({
        on: true,
        rules: { accounts: {}, only: { [FABLE_FAMILY]: ["shared"] } },
        accounts: [],
      }),
    ).toEqual({ on: true, accounts: [], only: { [FABLE_FAMILY]: ["shared"] } });
    expect(accountModelsLines["model-only-on"].readValue(true)).toEqual({});
  });
});

import type { AccountUseWhenMap } from "@shared/accountUseWhen";
import type { AccountModelRulesView } from "@shared/fork_accountModels";
import { panelAccountRulesSchema } from "@shared/fork_accountRules";
import { describe, expect, it } from "vitest";
import { type OwnClaudeAccount, panelAccountRules } from "./fork_panelAccountRules";

/**
 * The ask (PERS-74, part read-account-rules): a panel reading `claude.rules`
 * sees each Claude account's Use when rule and, while the switch is on, its
 * model rules, with the computer its sign-in is on, and never a login email,
 * an account id or a token. The accounts below are the captain's: Claude M
 * only when they say, Claude 2 runs only Fable, and one sign-in on a computer
 * that runs work.
 */

const M_ID = "acct-m-91f3";
const TWO_ID = "acct-two-07c2";
const MINI = "3b1d2a64-mini";
const OWN: OwnClaudeAccount[] = [
  { id: M_ID, label: "claude-m@example.com", identity: "claude-m@example.com" },
  { id: TWO_ID, label: "two@example.com", identity: "two@example.com" },
];

const view = (on: boolean): AccountModelRulesView => ({
  on,
  rules: {
    accounts: { [TWO_ID]: ["anthropic-claude/claude-fable-*"] },
    only: { "anthropic-claude/claude-fable-*": [TWO_ID, `remote-1@${MINI}`] },
  },
  accounts: [
    {
      key: M_ID,
      label: "claude-m@example.com",
      login: "claude-m@example.com",
      onlyHere: [],
      sharedHere: [],
      keptOut: ["claude-fable-5-2"],
    },
    {
      key: TWO_ID,
      label: "two@example.com",
      login: "two@example.com",
      models: ["anthropic-claude/claude-fable-*"],
      onlyHere: [],
      sharedHere: ["anthropic-claude/claude-fable-*"],
      keptOut: ["claude-opus-5-6"],
    },
    {
      key: `remote-1@${MINI}`,
      label: "remote@example.com",
      login: "remote@example.com",
      where: "on Studio",
      onlyHere: [],
      sharedHere: ["anthropic-claude/claude-fable-*"],
      keptOut: [],
    },
  ],
});

const useWhen: AccountUseWhenMap = {
  [M_ID]: { use: "say", when: [] },
  [`remote-1@${MINI}`]: {
    use: "rules",
    when: [
      { k: "hours", from: 9, to: 17, days: "weekdays" },
      { k: "keep", pct: 20 },
    ],
  },
};

describe("panelAccountRules", () => {
  it("gives each account its Use when rule and model rules, named as quota.snapshot names it", () => {
    const read = panelAccountRules({ view: view(true), useWhen, own: OWN });
    expect(read).toStrictEqual({
      modelRulesOn: true,
      accounts: [
        {
          accountLabel: "Account 1",
          useWhen: { use: "say", when: [] },
          modelRules: { neverRuns: ["claude-fable-5-2"] },
        },
        {
          accountLabel: "Account 2",
          useWhen: { use: "rules", when: [] },
          modelRules: {
            runsOnly: ["claude-fable-*"],
            oneOfTheAccountsThatRun: ["claude-fable-*"],
          },
        },
        {
          accountLabel: "Account 3",
          where: "on Studio",
          useWhen: {
            use: "rules",
            when: [
              { k: "hours", from: 9, to: 17, days: "weekdays" },
              { k: "keep", pct: 20 },
            ],
          },
          modelRules: { oneOfTheAccountsThatRun: ["claude-fable-*"] },
        },
      ],
    });
    expect(panelAccountRulesSchema.safeParse(read).success).toBe(true);
  });

  it("leaves model rules out while the switch is off, and keeps Use when", () => {
    const read = panelAccountRules({ view: view(false), useWhen, own: OWN });
    expect(read.modelRulesOn).toBe(false);
    expect(read.accounts.map((row) => "modelRules" in row)).toEqual([false, false, false]);
    expect(read.accounts[0]?.useWhen).toEqual({ use: "say", when: [] });
  });

  it("never carries a login, an account id or key, or the computer's id", () => {
    const text = JSON.stringify(panelAccountRules({ view: view(true), useWhen, own: OWN }));
    for (const secret of ["example.com", M_ID, TWO_ID, "remote-1", MINI, "acct-"])
      expect(text).not.toContain(secret);
  });

  it("names a sign-in with no email by nothing, and one with an email by the next place", () => {
    const base = view(true);
    const read = panelAccountRules({
      view: {
        ...base,
        accounts: [
          ...base.accounts,
          {
            key: `remote-2@${MINI}`,
            label: "Personal",
            where: "on Studio",
            onlyHere: [],
            sharedHere: [],
            keptOut: [],
          },
        ],
      },
      useWhen,
      own: OWN,
    });
    expect(read.accounts[2]?.accountLabel).toBe("Account 3");
    expect(read.accounts[3]).not.toHaveProperty("accountLabel");
    expect(read.accounts[3]?.where).toBe("on Studio");
  });

  it("names one login the same on two computers and keeps each computer's rules apart", () => {
    const base = view(true);
    const read = panelAccountRules({
      view: {
        ...base,
        accounts: [
          ...base.accounts,
          {
            key: `work-2@${MINI}`,
            label: "Work",
            login: "two@example.com",
            where: "on Studio",
            models: ["anthropic-claude/claude-opus-*"],
            onlyHere: [],
            sharedHere: [],
            keptOut: [],
          },
        ],
      },
      useWhen: { ...useWhen, [`work-2@${MINI}`]: { use: "say", when: [] } },
      own: OWN,
    });
    const [here, there] = [read.accounts[1], read.accounts[3]];
    expect([here?.accountLabel, there?.accountLabel]).toEqual(["Account 2", "Account 2"]);
    expect(here).not.toHaveProperty("where");
    expect(there).toMatchObject({
      where: "on Studio",
      useWhen: { use: "say" },
      modelRules: { runsOnly: ["claude-opus-*"] },
    });
    expect(here).toMatchObject({
      useWhen: { use: "rules" },
      modelRules: { runsOnly: ["claude-fable-*"] },
    });
  });
});

import type { ActionName } from "@shared/actions";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { seedAccountRegistry, seedAccountRoot } from "../../tests/e2e/accountFixtures";
import { fakeHost } from "../../tests/helpers/bootedCore";
import { scratchDir } from "../../tests/helpers/scratchDirs";
import { type Core, startCore } from "./index";
import { createAppTools } from "./pi/appTools";
import { catalogRefreshesSettled } from "./pi/modelRuntime";

vi.mock("./utilityQos", async (importOriginal) =>
  (await import("../../tests/helpers/unclampedQos")).unclampedQos(importOriginal),
);

/**
 * PERS-74, part read-account-rules: the home answers a panel's `claude.rules`
 * from the saved rules themselves, over stand-in Claude accounts in a scratch
 * home whose labels are sign-in emails, as a real Claude account's is. A
 * change to either kind of rule is in the next answer, and no answer holds a
 * login, an id or a token.
 */

const CLAUDE = "anthropic-claude";
const M = "acct_claude_m";
const TWO = "acct_claude_two";

describe("the account rules a panel reads, through the whole core", () => {
  let home: string;
  let core: Core;

  beforeAll(async () => {
    home = scratchDir("infinitary-account-rules-panel-");
    seedAccountRoot(home);
    seedAccountRegistry(home, [
      {
        id: M,
        providerId: CLAUDE,
        kind: "subscription_oauth",
        label: "claude-m@example.com",
        enabled: true,
        createdAt: 1,
      },
      {
        id: TWO,
        providerId: CLAUDE,
        kind: "subscription_oauth",
        label: "claude-two@example.com",
        enabled: true,
        createdAt: 2,
      },
    ]);
    vi.stubEnv("HOME", home);
    vi.stubEnv("CFFIXED_USER_HOME", home);
    vi.stubEnv("INFINITARY_CLAUDE_CLI", "/nonexistent-test-claude");
    vi.stubEnv("PI_OFFLINE", "1");
    core = await startCore(fakeHost(home).host);
  }, 60_000);

  afterAll(async () => {
    await core?.dispose();
    await core?.services.workspace.poolSettled();
    await core?.services.workspace.deletionsSettled();
    await catalogRefreshesSettled();
    vi.unstubAllEnvs();
  });

  const asked = async (action: ActionName, value: Record<string, unknown>) => {
    const tool = createAppTools({
      dispatch: core.dispatch,
      actor: () => ({ kind: "firstmate", wake: "captain" }),
    }).find((each) => each.name === "app_change");
    if (!tool) throw new Error("Missing app_change");
    const answer = await tool.run({ action, value, evidence: "Please." });
    expect(() => JSON.parse(answer.text), answer.text).not.toThrow();
  };
  const read = () => core.dispatch("inf:models:rules:panel", []);

  it("starts with every account on By the rules and no model rule", async () => {
    expect(await read()).toEqual({
      modelRulesOn: true,
      accounts: [
        { accountLabel: "Account 1", useWhen: { use: "rules", when: [] }, modelRules: {} },
        { accountLabel: "Account 2", useWhen: { use: "rules", when: [] }, modelRules: {} },
      ],
    });
  });

  it("shows a Use when rule and a model rule once set, and a change to either", async () => {
    await asked("account-use-when", { accountId: M, rule: { use: "say", when: [] } });
    await asked("allowed-models", { account: TWO, models: ["fable"] });
    const first = await read();
    expect(first.accounts[0]).toMatchObject({ useWhen: { use: "say", when: [] } });
    expect(first.accounts[1]).toMatchObject({
      useWhen: { use: "rules", when: [] },
      modelRules: { runsOnly: ["claude-fable-*"] },
    });
    await asked("account-use-when", {
      accountId: M,
      rule: { use: "rules", when: [{ k: "keep", pct: 30 }] },
    });
    await asked("allowed-models", { account: TWO, models: ["opus"] });
    const changed = await read();
    expect(changed.accounts[0]?.useWhen).toEqual({ use: "rules", when: [{ k: "keep", pct: 30 }] });
    expect(changed.accounts[1]?.modelRules?.runsOnly).toEqual(["claude-opus-*"]);
  });

  it("tells an open panel of a Use when save and of a model rule, so it reads again", async () => {
    const heard: string[] = [];
    const off = core.events.subscribe((channel) => {
      if (channel === "inf:models:changed") heard.push(channel);
    });
    try {
      await asked("account-use-when", { accountId: M, rule: { use: "say", when: [] } });
      expect(heard).toHaveLength(1);
      await asked("allowed-models", { account: TWO, models: ["fable"] });
      expect(heard).toHaveLength(2);
    } finally {
      off();
    }
  });

  it("drops the model rules while the switch is off and brings them back when it is on", async () => {
    await asked("model-account-rules", { enabled: false });
    const off = await read();
    expect(off.modelRulesOn).toBe(false);
    expect(off.accounts.every((row) => row.modelRules === undefined)).toBe(true);
    await asked("model-account-rules", { enabled: true });
    expect((await read()).accounts[1]?.modelRules?.runsOnly).toEqual(["claude-opus-*"]);
  });

  it("never carries a login, an account id or a token", async () => {
    const text = JSON.stringify(await read());
    for (const private_ of ["example.com", M, TWO, "acct_", "token"])
      expect(text).not.toContain(private_);
  });
});

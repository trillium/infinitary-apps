import { ACTIONS } from "@shared/actions";
import { describe, expect, it } from "vitest";
import { accountUseWhenSource } from "../routing/accountUseWhenSource";
import { openInMemoryDatabase } from "./db";
import { SettingsStore } from "./settingsStore";

/** FORK-223 part rules-engine: rules are kept at the home by account key, for every computer's accounts. */
describe("saved Use when", () => {
  it("keeps one account's rule apart from another's, a computer's by its key", () => {
    const settings = new SettingsStore(openInMemoryDatabase());
    const night = {
      use: "rules" as const,
      when: [{ k: "hours" as const, from: 23, to: 7, days: "every" as const }],
    };
    settings.setAccountUseWhen("acct_a", night);
    settings.setAccountUseWhen("acct_b@device-1", { use: "say", when: [] });
    expect(settings.accountUseWhen()).toEqual({
      acct_a: night,
      "acct_b@device-1": { use: "say", when: [] },
    });
    settings.setAccountUseWhen("acct_a", null);
    expect(Object.keys(settings.accountUseWhen())).toEqual(["acct_b@device-1"]);
  });

  it("leaves out one rule it cannot read and keeps the others", () => {
    const db = openInMemoryDatabase();
    const settings = new SettingsStore(db);
    db.prepare("INSERT INTO settings (key, value) VALUES (?, ?)").run(
      "account-use-when",
      JSON.stringify({
        good: { use: "say", when: [] },
        future: { use: "rules", when: [{ k: "moon" }] },
      }),
    );
    expect(settings.accountUseWhen()).toEqual({ good: { use: "say", when: [] } });
  });

  it("keeps a Prefer's end and a stretch's first reading by account key", () => {
    const settings = new SettingsStore(openInMemoryDatabase());
    settings.setPreferEnd("acct_a", 1_000);
    settings.setPreferEnd("acct_b", 2_000);
    settings.setPreferEnd("acct_a", null);
    expect(settings.preferEnds()).toEqual({ acct_b: 2_000 });
    settings.setStretchBaseline("acct_a", { stretch: 5, left: 80 });
    expect(settings.stretchBaselines()).toEqual({ acct_a: { stretch: 5, left: 80 } });
  });

  it("counts the agents a record holds on an account of this Mac or a computer, leaving out the asking task and a task waiting on the captain", () => {
    const settings = new SettingsStore(openInMemoryDatabase());
    const task = (id: string, accountId: string | null, deviceId: string | null, wait = false) => ({
      id,
      accountId,
      deviceId,
      delivery: wait ? { captainWait: { at: 1, kind: "question" } } : undefined,
    });
    const source = accountUseWhenSource(
      settings,
      () => undefined,
      () => 0,
      {
        listActive: () =>
          [
            task("t-home", "acct_a", null),
            task("t-asking", "acct_a", null),
            task("t-waiting", "acct_a", null, true),
            task("t-there", "acct_a", "device-1"),
            task("t-none", null, null),
            // A Switch or a move leaves no account on the record of a task there; the computer's own report names it.
            task("t-moved", null, "device-1"),
          ] as never,
      },
      (deviceId, taskId) =>
        taskId.startsWith("t-") && taskId !== "t-none" ? `acct_a@${deviceId}` : undefined,
    );
    expect(source.agentsOn("acct_a", "t-asking")).toBe(1);
    expect(source.agentsOn("acct_a")).toBe(2);
    expect(source.agentsOn("acct_a@device-1")).toBe(2);
    expect(source.agentsOn("acct_a@device-1", "t-moved")).toBe(1);
  });
});

/** The Activity line names the account by its label, and a computer's account with where it is (docs/use-when.md). */
describe("Use when's Activity line", () => {
  const line = ACTIONS["account-use-when"];
  const trail = (answer: object, rule: object | null) =>
    line.trailOf?.(["acct_a", rule], { ok: true, ...answer }, undefined);

  it("names a computer's account by label and where the computer is", () => {
    const said = trail({ label: "Spare", where: "on Mac mini" }, null);
    expect(said).toEqual({ accountId: "Spare on Mac mini", rule: null });
    expect(line.done?.(said as never)).toBe("account Spare on Mac mini used by the rules, always");
  });

  it("names this Mac's account by its label alone", () => {
    expect(trail({ label: "Work" }, { use: "say", when: [] })).toEqual({
      accountId: "Work",
      rule: { use: "say", when: [] },
    });
  });
});

/** A model's rule save writes its own Activity line from the request, since the answer is the slots view (docs/use-when.md, "On a model"). */
describe("A model's Use when Activity line", () => {
  const line = ACTIONS["model-use-when"];
  const key = "anthropic-claude/claude-opus-5-5";
  const rule = { when: [{ k: "hours" as const, from: 22, to: 6, days: "every" as const }] };

  it("names the model and says it is used by its rule", () => {
    const said = line.trailOf?.([key, rule], { slots: [] }, undefined);
    expect(said).toEqual({ key, rule });
    expect(line.done?.(said as never)).toBe(`${key} used by its rule`);
  });

  it("says always when the rule is cleared", () => {
    const said = line.trailOf?.([key, null], { slots: [] }, undefined);
    expect(line.done?.(said as never)).toBe(`${key} used always`);
  });
});

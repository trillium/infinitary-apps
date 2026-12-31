import type { AccountModelRulesView } from "@shared/fork_accountModels";
import * as m from "@shared/i18n/messages.generated";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AccountModelRulesList, switchRules } from "./fork_AccountModelRules";

/**
 * The account model rules' row in Settings (docs/fork_account-models.md, "In
 * Settings"): what each account's line says, and the words the window shows
 * when its switch is refused.
 */

const CLAUDE = "anthropic-claude";
const FABLE_FAMILY = `${CLAUDE}/claude-fable-*`;
const OPUS = `${CLAUDE}/claude-opus-5-6`;

const row = (key: string, label: string, more: Partial<AccountModelRulesView["accounts"][0]>) => ({
  key,
  label,
  onlyHere: [],
  sharedHere: [],
  keptOut: [],
  ...more,
});

const view = (more: Partial<AccountModelRulesView> = {}): AccountModelRulesView => ({
  on: true,
  rules: { accounts: {}, only: {} },
  accounts: [],
  ...more,
});

describe("each account's line under the switch", () => {
  const html = renderToStaticMarkup(
    <AccountModelRulesList
      view={view({
        accounts: [
          row("shared", "Shared", { models: [FABLE_FAMILY], sharedHere: [FABLE_FAMILY] }),
          row("mini", "Shared", { where: "on Mac mini", sharedHere: [FABLE_FAMILY] }),
          row("personal", "Personal", { onlyHere: [OPUS], keptOut: ["claude-fable-5-2"] }),
          row("untouched", "Spare", {}),
        ],
      })}
    />,
  );
  const line = (key: string) =>
    html.match(new RegExp(`<div data-account-models-line="${key}">.*?</div>`))?.[0] ?? "";

  it("says a model is one account's alone only while no other account is named for it", () => {
    expect(line("personal")).toContain(`${m.settingsAccountModelsOnlyHere()} `);
    expect(line("personal")).not.toContain(m.settingsAccountModelsSharedHere());
    // One login on two computers: each line says the model is shared.
    for (const key of ["shared", "mini"]) {
      expect(line(key)).toContain(`${m.settingsAccountModelsSharedHere()} `);
      expect(line(key)).not.toContain(m.settingsAccountModelsOnlyHere());
    }
    expect(line("mini")).toContain("on Mac mini");
    expect(line("untouched")).toBe("");
  });

  it("draws the saved models in the code font, never as plain words", () => {
    const inCodeFont = (models: string) =>
      renderToStaticMarkup(<span style={{ fontFamily: "var(--font-mono)" }}>{models}</span>);
    expect(line("shared")).toContain(inCodeFont("claude-fable-*"));
    expect(line("personal")).toContain(inCodeFont("claude-opus-5-6"));
    expect(line("personal")).toContain(inCodeFont("claude-fable-5-2"));
  });

  it("draws no line while the rules are off", () => {
    const off = renderToStaticMarkup(
      <AccountModelRulesList
        view={view({ on: false, accounts: [row("shared", "Shared", { models: [FABLE_FAMILY] })] })}
      />,
    );
    expect(off).toBe("");
  });
});

describe("turning the switch on while the saved rules would keep the first mate from its model", () => {
  // The home's refusal is written for a first mate's tool call: ids and action names.
  const toolAnswer = new Error(
    "Your first mate answers with claude-opus-5-6 on Shared <s@example.com> [id acct_1], which this rule would forbid. Nothing changed. It passes once the first mate's model (firstmate-model) or account (firstmate-account) is one the rule allows.",
  );
  const accounts = (seatKept?: AccountModelRulesView["seatKept"]) => ({
    setModelRulesOn: async (): Promise<AccountModelRulesView> => {
      throw toolAnswer;
    },
    modelRules: async () => view({ on: false, ...(seatKept ? { seatKept } : {}) }),
  });

  it("says why in the window's own words, naming the account and the model as a person does", async () => {
    const kept = { account: "Shared", model: "Claude Opus 5.6" };
    const refusal = await switchRules(accounts(kept), true).catch((caught: Error) => caught);
    expect(refusal).toBeInstanceOf(Error);
    const words = (refusal as Error).message;
    expect(words).toBe(m.settingsAccountModelRulesSeatKept(kept));
    expect(words).toContain("Shared");
    expect(words).toContain("Claude Opus 5.6");
    for (const machine of ["acct_1", "firstmate-model", "firstmate-account", "claude-opus-5-6"])
      expect(words).not.toContain(machine);
  });

  it("keeps a failure that is not the seat's as it came, and answers the view when the switch is taken", async () => {
    await expect(switchRules(accounts(), true)).rejects.toBe(toolAnswer);
    // Off is never the seat's refusal, whatever the view names.
    await expect(
      switchRules(accounts({ account: "Shared", model: "Claude Opus 5.6" }), false),
    ).rejects.toBe(toolAnswer);
    const on = view({ on: true });
    expect(
      await switchRules({ setModelRulesOn: async () => on, modelRules: async () => on }, true),
    ).toBe(on);
  });
});

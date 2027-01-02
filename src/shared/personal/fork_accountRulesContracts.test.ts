import { describe, expect, expectTypeOf, it } from "vitest";
import { type PanelAccountRulesView, panelAccountRulesSchema } from "../fork_accountRules";
import type { PanelAccountRules } from "./contracts";

/**
 * PERS-74, part read-account-rules: the panel's hand-written type and the
 * home's schema are one shape, so a condition or list added to the Use when
 * schema cannot reach a panel while its types deny it.
 */
describe("the panel type of claude.rules", () => {
  it("is the schema's own shape, and a value of it passes the schema", () => {
    expectTypeOf<PanelAccountRulesView>().toEqualTypeOf<PanelAccountRules>();
    const read: PanelAccountRules = {
      modelRulesOn: true,
      accounts: [
        {
          accountLabel: "Account 2",
          where: "on Studio",
          useWhen: { use: "rules", when: [{ k: "hours", from: 9, to: 17, days: "weekdays" }] },
          modelRules: { runsOnly: ["claude-fable-*"] },
        },
      ],
    };
    expect(panelAccountRulesSchema.parse(read)).toEqual(read);
  });
});

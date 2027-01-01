import { describe, expectTypeOf, it } from "vitest";
import type { PanelAccountRulesView } from "../fork_accountRules";
import type { PanelAccountRules } from "./contracts";

/**
 * PERS-74, part read-account-rules: the panel's hand-written type and the
 * home's schema are one shape, so a condition or list added to the Use when
 * schema cannot reach a panel while its types deny it.
 */
describe("the panel type of claude.rules", () => {
  it("is the schema's own shape", () => {
    expectTypeOf<PanelAccountRulesView>().toEqualTypeOf<PanelAccountRules>();
  });
});

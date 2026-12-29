import { DECISION_REASON_ENGLISH, DECISION_REASONS } from "@shared/fork_decisionHandle";
import { describe, expect, it } from "vitest";
import { decisionCardsBriefLine } from "./automaticChoice";
import {
  type DecisionCardFacts,
  decisionReasonRefusal,
  isDecisionCard,
} from "./fork_decisionReason";

// The captain's approved plan for Just handle it (INA-482): a decision card on such a task names one of six reasons, and a consent, merge, browser hand-off or validation card needs none.
const ordinary: DecisionCardFacts = {
  actions: [{}, {}],
  consent: false,
  handoff: false,
  other: false,
};

describe("a decision card under Just handle it", () => {
  it("is refused without a reason, saying to decide and record the choice instead", () => {
    const refusal = decisionReasonRefusal(ordinary);
    expect(refusal).toContain("decide it yourself");
    expect(refusal).toContain("decided entry");
    for (const reason of DECISION_REASONS) expect(refusal).toContain(reason);
  });

  it("passes with one of the six reasons", () => {
    for (const reason of DECISION_REASONS)
      expect(decisionReasonRefusal({ ...ordinary, reason })).toBeUndefined();
  });

  it("asks nothing of a consent, a merge, a hand-off, a validation question, a plan or a note", () => {
    const exempt: DecisionCardFacts[] = [
      { ...ordinary, consent: true },
      { ...ordinary, handoff: true },
      { ...ordinary, other: true },
      { ...ordinary, actions: [{}, { effect: { kind: "merge" } }] },
      { ...ordinary, actions: [{ care: true }] },
      { ...ordinary, actions: [{ passes: ["x"] }] },
      { ...ordinary, actions: [{ sendDraft: {} }] },
      { ...ordinary, actions: [] },
    ];
    for (const card of exempt) {
      expect(isDecisionCard(card)).toBe(false);
      expect(decisionReasonRefusal(card)).toBeUndefined();
    }
  });
});

describe("the served rule for Just handle it", () => {
  it("names the six reasons and the recorded decided entry in the crewmate's brief", () => {
    const line = decisionCardsBriefLine("handle", "task");
    expect(line).toContain("Just handle it (this task's own setting)");
    for (const reason of DECISION_REASONS) expect(line).toContain(DECISION_REASON_ENGLISH[reason]);
    expect(line).toContain("decided entry");
    expect(line).toContain("one early card");
    expect(line).toContain("never their consent");
  });

  // INA-482, part decided-list: a reply changes a call, and the report and merge card fold the list.
  it("tells the crewmate a reply in its Crewmate tab changes a call and to fold the list under Decided for you", () => {
    const line = decisionCardsBriefLine("handle", "task");
    expect(line).toContain("replying in your Crewmate tab");
    expect(line).toContain("under the same question");
    expect(line).toContain("as a Decided for you paragraph of lines");
    expect(line).toContain("free section titled Decided for you");
    expect(line).toContain("naming no app screen, tab or setting");
  });

  it("tells a crewmate on any other setting nothing of the list", () => {
    for (const value of ["ask", "recommend", "choose"] as const)
      expect(decisionCardsBriefLine(value, "task")).not.toContain("Decided for you");
  });
});

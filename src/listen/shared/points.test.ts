import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { modelText, outlinePoints } from "./points";

// The captain's ask for Infinitary Listen (docs/listen.md): "a summary of
// each generalized point the card is trying to make", built by the app from
// the card. Data: INF-16's accepted-plan card as the first mate kept it.

const PLAN = JSON.parse(readFileSync("tests/fixtures/accepted-plan/inf64.json", "utf8")) as {
  title: string;
  body: string;
};

describe("outlinePoints", () => {
  it("speaks the card's lead, then the first sentence under each heading", () => {
    expect(outlinePoints(PLAN.body)).toEqual([
      "Yes. INF-16 splits into six pieces under the plan's split rule, not one change and not the plan's eight.",
      "Six pieces, and what each one needs first: It cannot be one change, for one reason: the work reaches you through three separate gates.",
      "What I changed from the plan's eight: Three of the plan's eight pieces failed the rule, and the drawing lights them.",
      'One question: when does your Mac show "+ A phone"?: The plan put "+ A phone", the code to scan, in the first Mac piece.',
    ]);
  });
});

describe("modelText", () => {
  it("gives the model the card's outline, its figures and question by name, the folded details last and the buttons", () => {
    const text = modelText(PLAN, ["Save and defer", "Abandon", "Start the next step"]);
    const lines = text.split("\n");
    expect(lines[0]).toBe(`Title: ${PLAN.title}`);
    expect(lines).toContain("## Six pieces, and what each one needs first");
    expect(lines).toContain(
      '[Question: When does your Mac show "+ A phone" with its code to scan?]',
    );
    expect(lines.filter((line) => line.startsWith("[Figure: "))).toHaveLength(3);
    const folded = lines.indexOf("Folded details:");
    expect(folded).toBeGreaterThan(lines.findLastIndex((line) => line.startsWith("## ")));
    expect(lines[folded + 1]).toMatch(/^Evidence and exact names: The rule:/);
    expect(lines.at(-1)).toBe(
      "Buttons (the app reads these itself): Save and defer; Abandon; Start the next step",
    );
    expect(text).not.toContain("<");
  });
});

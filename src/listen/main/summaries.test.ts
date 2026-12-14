import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { outlinePoints } from "../shared/points";
import { type Condense, pointsFromAnswer, Summaries } from "./summaries";

// The captain's ask for Infinitary Listen (docs/listen.md, "What it says"):
// the app condenses each card into its points itself, "so that we don't have
// to have the agents do extra steps", on first open, and keeps them. The
// journey shows a kept card is never condensed twice; these are the edges.
// Data: INF-16's accepted-plan card as the first mate kept it.

const PLAN = JSON.parse(readFileSync("tests/fixtures/accepted-plan/inf64.json", "utf8")) as {
  title: string;
  body: string;
};
const BUTTONS = ["Save and defer", "Abandon", "Start the next step"];
const POINTS = [
  "The phone work splits into six pieces, because it reaches you through three separate gates.",
  "The last piece puts the app in the App Store and waits for counsel and the public pages.",
];

/** A condenser that answers `points` and counts how often it was asked, and in which language. */
function counted(points: string[] | undefined) {
  const asked: string[] = [];
  const condense: Condense = (_text, language) => {
    asked.push(language);
    return Promise.resolve(points);
  };
  return { asked, condense };
}

describe("Summaries", () => {
  it("condenses a card once when it is opened twice before the client answers", async () => {
    const { asked, condense } = counted(POINTS);
    const summaries = new Summaries(join(scratchDir("listen-kept-"), "summaries.json"), condense);
    const both = await Promise.all([
      summaries.pointsOf(PLAN, BUTTONS, "en"),
      summaries.pointsOf(PLAN, BUTTONS, "en"),
    ]);
    expect(both).toEqual([
      { points: POINTS, source: "model" },
      { points: POINTS, source: "model" },
    ]);
    expect(asked).toEqual(["en"]);
  });

  it("condenses a card again for another language", async () => {
    const { asked, condense } = counted(POINTS);
    const summaries = new Summaries(join(scratchDir("listen-kept-"), "summaries.json"), condense);
    await summaries.pointsOf(PLAN, BUTTONS, "en");
    await summaries.pointsOf(PLAN, BUTTONS, "de");
    expect(asked).toEqual(["en", "de"]);
  });

  it("speaks the card's outline when the client fails, asking again only after Listen restarts", async () => {
    const file = join(scratchDir("listen-kept-"), "summaries.json");
    const { asked, condense } = counted(undefined);
    const summaries = new Summaries(file, condense);
    const outline = { points: outlinePoints(PLAN.body), source: "outline" };
    expect(await summaries.pointsOf(PLAN, BUTTONS, "en")).toEqual(outline);
    expect(await summaries.pointsOf(PLAN, BUTTONS, "en")).toEqual(outline);
    expect(asked).toEqual(["en"]);
    await new Summaries(file, condense).pointsOf(PLAN, BUTTONS, "en");
    expect(asked).toEqual(["en", "en"]);
  });
});

describe("pointsFromAnswer", () => {
  it("reads the points from a model's fenced JSON, each on one line, six at most", () => {
    const seven = Array.from({ length: 7 }, (_, at) => `Point ${at + 1},\n  said   aloud.`);
    const answer = `Here are the points:\n\`\`\`json\n${JSON.stringify({ points: seven })}\n\`\`\``;
    expect(pointsFromAnswer(answer)).toEqual([
      "Point 1, said aloud.",
      "Point 2, said aloud.",
      "Point 3, said aloud.",
      "Point 4, said aloud.",
      "Point 5, said aloud.",
      "Point 6, said aloud.",
    ]);
  });

  it("finds no points in an answer without them", () => {
    expect(pointsFromAnswer("I cannot condense this card.")).toBeUndefined();
    expect(pointsFromAnswer('{"points": []}')).toBeUndefined();
  });
});

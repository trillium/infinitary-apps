import { readFileSync, writeFileSync } from "node:fs";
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

describe("Summaries, paging through cards", () => {
  // FORK-580's review: each card brought to the front started its own client
  // at once, so saying next through a stack started one client per card.
  const card = (n: number) => ({ title: `${PLAN.title} ${n}`, body: PLAN.body });

  it("condenses one card at a time, the card shown now next, and a card paged past not at all", async () => {
    const asked: string[] = [];
    const answers: ((points: string[]) => void)[] = [];
    const condense: Condense = (text) => {
      asked.push(text.split("\n")[0] ?? "");
      return new Promise((resolve) => answers.push(resolve));
    };
    const summaries = new Summaries(join(scratchDir("listen-kept-"), "summaries.json"), condense);
    const first = summaries.pointsOf(card(1), BUTTONS, "en");
    const passed = summaries.pointsOf(card(2), BUTTONS, "en");
    const shown = summaries.pointsOf(card(3), BUTTONS, "en");
    expect(asked).toHaveLength(1);
    expect(await passed).toEqual({ points: outlinePoints(PLAN.body), source: "outline" });
    answers[0]?.(POINTS);
    expect(await first).toEqual({ points: POINTS, source: "model" });
    await expect.poll(() => asked.length).toBe(2);
    expect(asked[1]).toContain(card(3).title);
    answers[1]?.(POINTS);
    expect(await shown).toEqual({ points: POINTS, source: "model" });
    expect(asked).toHaveLength(2);
  });

  it("still answers the points when its folder cannot be written", async () => {
    const blocked = join(scratchDir("listen-kept-"), "a-file");
    writeFileSync(blocked, "");
    const { condense } = counted(POINTS);
    const summaries = new Summaries(join(blocked, "summaries.json"), condense);
    expect(await summaries.pointsOf(PLAN, BUTTONS, "en")).toEqual({
      points: POINTS,
      source: "model",
    });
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

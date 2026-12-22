import { currentLanguage, setCurrentLanguage } from "@shared/i18n/current";
import { afterEach, describe, expect, it } from "vitest";
import { catalogWords, heardOf } from "./spoken";

// The captain answers Infinitary Listen by voice, through their own
// dictation typing into Listen's field (docs/listen.md, "Answering by
// voice"): "and then maybe the choices. And then all of those things are
// done by audio." The choices are INF-16's accepted-plan card's buttons.

const CHOICES = ["Save and defer", "Abandon", "Start the next step"];
const english = currentLanguage();

afterEach(() => {
  setCurrentLanguage(english);
});

describe("heardOf", () => {
  it("reads a pick by digit, number word, ordinal or the choice's own words, as dictation types them", () => {
    const words = catalogWords();
    const picks = (text: string) => heardOf(text, CHOICES, words);
    expect(picks("2.")).toEqual({ kind: "picks", picks: [1] });
    expect(picks("Number three")).toEqual({ kind: "picks", picks: [2] });
    expect(picks("The first one")).toEqual({ kind: "picks", picks: [0] });
    expect(picks("Start the next step.")).toEqual({ kind: "picks", picks: [2] });
    expect(picks("Start next step")).toEqual({ kind: "picks", picks: [2] });
    expect(picks("abandon")).toEqual({ kind: "picks", picks: [1] });
    expect(picks("4")).toEqual({ kind: "unheard" });
  });

  it("hears a command, unless a choice says those same words", () => {
    const words = catalogWords();
    expect(heardOf("Yes.", CHOICES, words)).toEqual({ kind: "command", command: "yes" });
    expect(heardOf("Stop", CHOICES, words)).toEqual({ kind: "command", command: "stop" });
    expect(heardOf("Next", ["Back", "Next"], words)).toEqual({ kind: "picks", picks: [1] });
  });

  it("guesses nothing between two choices the words fit equally", () => {
    const words = catalogWords();
    expect(heardOf("keep", ["Keep the page", "Keep the site"], words)).toEqual({
      kind: "unheard",
    });
  });

  it("reads a pick said with a counter written against its digit, and Arabic's own digits", () => {
    // Listen's words are English only (docs/i18n.md), so the counter 番 of a Japanese pick is given here.
    const counted = { ...catalogWords(), filler: ["番"] };
    expect(heardOf("2番", CHOICES, counted)).toEqual({ kind: "picks", picks: [1] });
    expect(heardOf("٣", CHOICES, catalogWords())).toEqual({ kind: "picks", picks: [2] });
  });
});

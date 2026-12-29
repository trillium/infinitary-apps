import * as m from "@shared/i18n/messages.generated";
import { describe, expect, it } from "vitest";
import { afterSend, begin, type Dialogue, hear } from "./dialogue";
import { catalogWords } from "./spoken";
import { type ListenCard, NOTE_DONE_BUTTON } from "./view";

// The captain's ask for Infinitary Listen (docs/listen.md, "Answering by
// voice"): "and then maybe the choices. And then all of those things are
// done by audio." A spoken answer sends what the window's own click sends,
// and only after a yes. The card is INF-16's accepted-plan card as Listen
// reads it: its question about the phone's code and its three buttons.

const OPTION_A =
  "a: with piece 2, so you scan from your first build; people on the alpha see it before they can get the app";
const OPTION_B = "b: with piece 6, the App Store; until then you paste the link once per phone";

const PLAN: ListenCard = {
  id: "card-plan",
  title: "INF-16 splits into six pieces",
  version: { offerId: "offer-1" },
  questions: [
    {
      name: "phonecode",
      legend: 'When does your Mac show "+ A phone" with its code to scan?',
      kind: "radio",
      required: false,
      multiple: false,
      writeIn: true,
      options: [
        { value: "piece2", label: OPTION_A, recommended: false },
        { value: "piece6", label: OPTION_B, recommended: true },
      ],
    },
  ],
  choices: [
    { id: "save-defer", label: "Save and defer", isDefault: false, windowOnly: false },
    { id: "abandon", label: "Abandon", isDefault: false, windowOnly: false },
    { id: "start-next", label: "Start the next step", isDefault: true, windowOnly: false },
  ],
};

/** The plan card's question as a card marks it required. */
const REQUIRED: ListenCard = {
  ...PLAN,
  questions: PLAN.questions.map((question) => ({ ...question, required: true })),
};

/** Says each line in turn, returning the last turn and every press sent. */
function talk(card: ListenCard, ...said: string[]) {
  const words = catalogWords();
  let dialogue: Dialogue = begin(card);
  let last = { dialogue, say: [] as string[] };
  const sent = [];
  for (const text of said) {
    const turn = hear(dialogue, text, words);
    dialogue = turn.dialogue;
    last = turn;
    if (turn.send) sent.push(turn.send);
  }
  return { last, sent };
}

describe("a card's spoken exchange", () => {
  it("asks a required question before the suggested choice, then sends both after a yes", () => {
    const early = talk(REQUIRED, "start the next step");
    expect(early.sent).toEqual([]);
    expect(early.last.say[0]).toBe(m.listenSaysFirstAnswer());
    const { last, sent } = talk(REQUIRED, "start the next step", "two", "start the next step");
    expect(sent).toEqual([]);
    expect(last.say).toEqual([m.listenSaysConfirm({ label: "Start the next step" })]);
    expect(talk(REQUIRED, "start the next step", "two", "start the next step", "yes").sent).toEqual(
      [
        {
          cardId: "card-plan",
          version: { offerId: "offer-1" },
          buttonId: "start-next",
          answers: [{ name: "phonecode", values: ["piece6"] }],
        },
      ],
    );
  });

  it("takes back a choice on no, and leaves a skipped optional question to the card", () => {
    const backed = talk(PLAN, "skip", "abandon", "no");
    expect(backed.sent).toEqual([]);
    expect(backed.last.say[0]).toBe(m.listenSaysChoices());
    expect(talk(PLAN, "skip", "abandon", "yes").sent).toEqual([
      { cardId: "card-plan", version: { offerId: "offer-1" }, buttonId: "abandon", answers: [] },
    ]);
  });

  it("takes the captain's own words for a Something else answer", () => {
    const { sent } = talk(PLAN, "only after TestFlight works", "start the next step", "yes");
    expect(sent[0]?.answers).toEqual([
      { name: "phonecode", values: [], written: "only after TestFlight works" },
    ]);
  });

  it("names a button only the window presses and never sends it", () => {
    const card: ListenCard = {
      ...PLAN,
      questions: [],
      choices: [
        { id: "open-settings", label: "Open Settings", isDefault: false, windowOnly: true },
        ...PLAN.choices,
      ],
    };
    const { last, sent } = talk(card, "open settings", "yes");
    expect(sent).toEqual([]);
    expect(talk(card, "open settings").last.say).toEqual([
      m.listenSaysWindowOnly({ label: "Open Settings" }),
    ]);
    expect(last.say).toEqual([m.listenSaysUnheard({ words: "yes" })]);
  });

  it("sends a note's Got it at once, and waits for a yes before a Done that closes its task", () => {
    const note = (label: string, closesTask: boolean): ListenCard => ({
      ...PLAN,
      questions: [],
      choices: [],
      note: { label, closesTask },
    });
    expect(talk(note("Got it", false), "got it").sent).toEqual([
      {
        cardId: "card-plan",
        version: { offerId: "offer-1" },
        buttonId: NOTE_DONE_BUTTON,
        answers: [],
      },
    ]);
    expect(talk(note("Done", true), "done").sent).toEqual([]);
    expect(talk(note("Done", true), "done", "yes").sent.map((one) => one.buttonId)).toEqual([
      NOTE_DONE_BUTTON,
    ]);
  });

  it("says why a press was refused and offers the choices again", () => {
    const { last } = talk(PLAN, "skip", "abandon", "yes");
    const turn = afterSend(last.dialogue, { refusal: "This card changed." });
    expect(turn.say.slice(0, 2)).toEqual([
      m.listenSaysRefused({ reason: "This card changed." }),
      m.listenSaysChoices(),
    ]);
    expect(turn.dialogue.stage).toEqual({ at: "choices" });
  });
});

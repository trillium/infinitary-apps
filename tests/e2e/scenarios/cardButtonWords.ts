import type { Scenario } from "../mockProvider";
import { dataUrl, INLINE_PICTURE } from "../pictureFixtures";

/**
 * The cards of the journey that says a button's label (FORK-1454): an approval
 * card with a required question, the same card redrawn, a note, and a card whose two buttons read the same. Each is put
 * up by one captain turn that names it.
 */
export const CARD_WORDS_PROMPT = "show the card for saying buttons: ";

const approval = (ask: string) => ({
  id: "words-approval",
  title: "Connect the calendar",
  body: `<p>${ask}</p><fieldset data-inf-options-only><legend>Which calendars?</legend><label><input type="radio" name="calendars" value="work" required> Work only</label><label><input type="radio" name="calendars" value="all"> All of them</label></fieldset>`,
  actions: [
    { id: "task", label: "Allow for this task", default: true },
    { id: "once", label: "Only this time" },
    { id: "no", label: "Not now" },
  ],
});

// Two buttons that read the same, and a picture that opens the viewer, a dialog over the card.
const twins = {
  id: "words-twins",
  title: "Two ways to keep it",
  body: `<p>Which copy stays?</p><img src="${dataUrl(INLINE_PICTURE)}" alt="${INLINE_PICTURE.alt}">`,
  actions: [
    { id: "old", label: "Keep it", default: true },
    { id: "new", label: "Keep it" },
  ],
};

const CARDS = {
  twins,
  approval: approval("May I read your calendar?"),
  redraw: approval("May I read your calendar for this week?"),
  note: {
    id: "words-note",
    title: "The export is ready",
    body: "<p>I saved it beside the report.</p>",
  },
};

export const cardButtonWords: Scenario =
  () =>
  ({ isFirstmate, wantsStream, latestUserTail, hasToolResults }) => {
    if (!isFirstmate || !wantsStream || hasToolResults) return undefined;
    const named = Object.entries(CARDS).find(([name]) =>
      latestUserTail.includes(`${CARD_WORDS_PROMPT}${name}`),
    );
    return named ? { calls: [{ name: "emit_card", args: named[1] }] } : undefined;
  };

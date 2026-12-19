import type { ActionLine } from "./actions";
import { type CardPressValue, cardPressValueSchema, splitCardVersion } from "./cardPress";

export const cardPressLines = {
  // A click on a card's declared button, run on the captain's typed words
  // (primitives/cards-and-consent.md, "A press from the captain's words").
  "card-press": {
    area: "general",
    tier: "yours",
    change: "inf:cards:act",
    current: "inf:app:healthcheck",
    value: cardPressValueSchema,
    alwaysTrail: true,
    unqueued: true,
    trailOnWords: true,
    // i18n-exempt: served to the first mate, a model, never shown
    line: "Press a declared button on an open card as the captain's click, on their typed or dictated words you cite with from (turn, a card's id, crewmate-tab, or standing with task). Give value card, version (the card's <revision>/<lifecycle>, as cards prints it), button, and answers by question name as the window's footer sends them. It presses merge, discard, kept and standing writes, allows, validation approvals, required actions, integration approvals (Always allow, Allow for this task, Only this time, Not now), a browser take-over, danger buttons and the app's and connectors' buttons. A connected program's words press only with its answer ability and the ticks the button's consents need. An answer you write in words (a Something else row, anything_else or a free-text field) must be quoted from the captain's cited words. A press on a card read at another version presses nothing and answers with the card as it is now. A danger or discard button reads back first. A Secrets approval still asks the home's own system confirmation. A button that goes with typed fields or an administrator's password refuses, and the card is brought to the front instead.",
    toRequest: (value) => {
      const v = value as CardPressValue;
      const version = splitCardVersion(v.version);
      return [
        v.card,
        v.button,
        "chrome",
        v.resolved && v.resolved.length > 0 ? { answers: v.resolved } : null,
        { id: `words-${crypto.randomUUID()}`, ...version },
      ];
    },
    trailOf: (args, result) =>
      (result as { refusal?: string } | null)?.refusal
        ? null
        : { card: args[0] as string, button: args[1] as string },
    answers: (result) => {
      const done = result as { refusal?: string; effect?: { target?: string } } | null;
      return done?.refusal
        ? { refused: done.refusal }
        : { pressed: true, ...(done?.effect?.target ? { opens: done.effect.target } : {}) };
    },
    readValue: () => ({}),
    // i18n-exempt: activity trail line, served in English
    done: (v) => `pressed ${v.button ?? "a button"} on ${v.card ? `"${v.card}"` : "a card"}`,
  },
} as const satisfies Record<string, ActionLine>;

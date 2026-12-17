import type { Scenario } from "../mockProvider";
import { calledTool, sinceLastUser } from "../providerRequest";

/**
 * The stand-in first mate of the card page journey (docs/card-pages.md): it
 * puts up a consent and a step only the captain can do, and gathers the cards
 * the captain's words name onto one page with `gather_cards`. Hermetic
 * replay, not a claim that a live model chooses these calls.
 */
export const CARD_PAGE_ASK = "card page journey: put up the consent and the step";
export const CARD_PAGE_GATHER = "card page journey: gather";

export const CONSENT_TITLE = "Allow a read of the release notes?";
export const CONSENT_YES = "Allow the read";
export const STEP_TITLE = "Turn on the release reminder";
export const STEP_DONE = "I turned it on";
export const GATHERED_TITLE = "Everything waiting on you";
/** A one-pixel PNG, so the page has a picture to draw inline. */
const PICTURE =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

export const cardPagesFirstmate: Scenario =
  () =>
  ({ body, isFirstmate, wantsStream }) => {
    if (!isFirstmate || !wantsStream) return undefined;
    const { user, results } = sinceLastUser(body);
    const gathered = user.match(/card page journey: gather ([\w:.,-]+)/);
    if (gathered) {
      if (calledTool(body, "gather_cards") && results.length) return { text: "Gathered." };
      return {
        calls: [
          {
            name: "gather_cards",
            args: { card_ids: (gathered[1] ?? "").split(","), title: GATHERED_TITLE },
          },
        ],
      };
    }
    if (!user.includes(CARD_PAGE_ASK)) return undefined;
    if (results.length) return { text: "Both are up." };
    return {
      calls: [
        {
          name: "emit_card",
          args: {
            id: "page-consent",
            title: CONSENT_TITLE,
            body: `<p>I would read the notes once.</p><img src="${PICTURE}" alt="The release notes">`,
            actions: [
              { id: "yes", label: CONSENT_YES, default: true },
              { id: "no", label: "Not now", declines: true },
            ],
            allows: { action: "yes", covers: "Read the release notes once." },
          },
        },
        {
          name: "emit_card",
          args: {
            id: "page-step",
            title: "A step for you",
            body: "<p>One step is yours.</p>",
            required_actions: [
              {
                id: "release-reminder",
                target: "your calendar",
                title: STEP_TITLE,
                consequence: "The release has no reminder until it is on.",
                instructions: ["Turn the reminder on."],
                whyOnlyYou: "It is your calendar.",
                criterion: "The reminder is on.",
                prerequisites: [],
                completion: { kind: "manual", label: STEP_DONE },
              },
            ],
          },
        },
      ],
    };
  };

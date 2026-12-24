import { said, saidMark } from "@shared/i18n/said";
import { TERMINAL_STEP_OP } from "@shared/terminalStep";
import { afterEach, describe, expect, it } from "vitest";
import { CardCommandsHome, setCardCommandsHome } from "../terminalStep/cardCommandsHome";
import { terminalReadsOf } from "./connection";
import { CARD_COMMANDS_ANYWHERE, terminalStepFor } from "./terminalStepCompatibility";

// FORK-1293's approved plan: with the switch on, every view that lists
// card-commands-anywhere shows Run on <computer>. The native iPhone and
// Android apps list it and not terminal-step, so a phone must read the step.

const STUDIO = { id: "dev-studio", name: "Studio", opens: true, connected: true, current: true };

function homeWith(on: boolean): void {
  setCardCommandsHome(
    new CardCommandsHome({
      saved: () => ({ on, terminals: {} }),
      save: () => {},
      computers: () => [STUDIO],
      isHome: () => false,
      localInstalled: () => ["wezterm"],
      ask: async () => [],
    }),
  );
}

const PHONE = {
  device: { id: "phone-1", kind: "view" as const },
  // The phones' hello: the card commands change without terminal-step.
  changes: ["paired-secret-copy", CARD_COMMANDS_ANYWHERE],
  phone: true,
};

const cards = [
  {
    id: "card-step",
    body: saidMark(said("cardRequiredActionTerminalWhere", { computers: "Studio" }), "p"),
    actions: [
      { id: "defer", label: "Not now" },
      {
        id: "run-in-terminal",
        label: "Run in Terminal",
        effect: {
          kind: "host",
          op: TERMINAL_STEP_OP,
          arg: JSON.stringify({ task: "task-1", generation: 1, on: ["dev-studio"] }),
        },
      },
    ],
  },
];

afterEach(() => setCardCommandsHome(undefined));

describe("a native phone's view of a step that declares a command", () => {
  it("shows Run on the computer and says the command runs at once, with the switch on", () => {
    homeWith(true);
    const [card] = terminalStepFor(cards, terminalReadsOf(PHONE)) as typeof cards;
    expect(card?.actions.map((action) => action.label)).toEqual(["Not now", "Run on Studio"]);
    expect(card?.body).toContain("runs at once");
    expect(card?.body).not.toContain("press Return");
  });

  it("keeps today's step with the switch off: no Run, no promise of a Return", () => {
    homeWith(false);
    const [card] = terminalStepFor(cards, terminalReadsOf(PHONE)) as typeof cards;
    expect(card?.actions.map((action) => action.id)).toEqual(["defer"]);
  });
});

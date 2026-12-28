import { said, saidMark } from "@shared/i18n/said";
import { TERMINAL_STEP_OP } from "@shared/terminalStep";
import { afterEach, describe, expect, it } from "vitest";
import { CardCommandsHome, setCardCommandsHome } from "../terminalStep/fork_cardCommandsHome";
import { terminalReadsOf } from "./connection";
import { CARD_COMMANDS_ANYWHERE, terminalStepFor } from "./terminalStepCompatibility";

// FORK-1293's approved plan: with the switch on, every view that lists
// card-commands-anywhere shows Run on <computer>. The native iPhone and
// Android apps list it and not terminal-step, so a phone must read the step.

const STUDIO = { id: "dev-studio", name: "Studio", opens: true, connected: true, current: true };

const BUILD_BOX = {
  id: "dev-build",
  name: "Build box",
  opens: true,
  connected: true,
  current: true,
};

function homeWith(
  on: boolean,
  computers = [STUDIO],
  terminals: Record<string, "herdr" | "wezterm" | "iterm" | "system"> = { "dev-studio": "wezterm" },
): void {
  setCardCommandsHome(
    new CardCommandsHome({
      saved: () => ({ on, terminals }),
      save: () => {},
      computers: () => computers,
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

function stepCard(on: string[]) {
  const [card] = cards;
  return [
    {
      ...card,
      actions: card!.actions.map((action) =>
        "effect" in action
          ? {
              ...action,
              effect: {
                ...(action as { effect: object }).effect,
                arg: JSON.stringify({ task: "task-1", generation: 1, on }),
              },
            }
          : action,
      ),
    },
  ];
}

describe("a native phone's view of a step that declares a command", () => {
  it("shows Run on the computer and says the command runs at once, with the switch on", () => {
    homeWith(true);
    const [card] = terminalStepFor(cards, terminalReadsOf(PHONE)) as typeof cards;
    expect(card?.actions.map((action) => action.label)).toEqual(["Not now", "Run on Studio"]);
    expect(card?.body).toContain("Runs at once in WezTerm on Studio");
    expect(card?.body).not.toContain("press Return");
  });

  it("keeps today's step with the switch off: no Run, no promise of a Return", () => {
    homeWith(false);
    const [card] = terminalStepFor(cards, terminalReadsOf(PHONE)) as typeof cards;
    expect(card?.actions.map((action) => action.id)).toEqual(["defer"]);
  });

  it("names the one computer the button names and its terminal, however many the step names", () => {
    homeWith(true, [STUDIO, { ...BUILD_BOX, connected: true }], {
      "dev-studio": "wezterm",
      "dev-build": "iterm",
    });
    const [card] = terminalStepFor(
      stepCard(["dev-studio", "dev-build"]),
      terminalReadsOf(PHONE),
    ) as typeof cards;
    expect(card?.actions.map((action) => action.label)).toContain("Run on Studio");
    expect(card?.body).toContain("Runs at once in WezTerm on Studio");
    expect(card?.body).not.toContain("Build box");
  });

  it("follows the pick to the next connected computer, with its own terminal", () => {
    homeWith(true, [{ ...STUDIO, connected: false }, BUILD_BOX], { "dev-build": "system" });
    const [card] = terminalStepFor(
      stepCard(["dev-studio", "dev-build"]),
      terminalReadsOf(PHONE),
    ) as typeof cards;
    expect(card?.actions.map((action) => action.label)).toContain("Run on Build box");
    expect(card?.body).toContain("Runs at once in the system's own terminal on Build box");
  });

  it("names Herdr, the fork's default, when the person picked no terminal", () => {
    homeWith(true, [STUDIO], {});
    const [card] = terminalStepFor(cards, terminalReadsOf(PHONE)) as typeof cards;
    expect(card?.body).toContain("Runs at once in Herdr on Studio");
  });

  // FORK-1951 on macbook: iTerm2 shows its own "OK to run <file>?" dialog for an opened script until it is answered with Don't ask again, so the card must not promise it runs at once.
  it("says plainly that iTerm may ask once before it runs, and does not say at once", () => {
    homeWith(true, [STUDIO], { "dev-studio": "iterm" });
    const [card] = terminalStepFor(cards, terminalReadsOf(PHONE)) as typeof cards;
    expect(card?.body).toContain("Runs in iTerm on Studio with no Return");
    expect(card?.body).toContain("OK to run this file?");
    expect(card?.body).not.toContain("Runs at once");
  });
});

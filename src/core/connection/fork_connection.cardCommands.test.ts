import { type Card, cardSchema } from "@shared/cards";
import { said, saidMark } from "@shared/i18n/said";
import { TERMINAL_STEP_OP } from "@shared/terminalStep";
import { afterEach, describe, expect, it } from "vitest";
import { connectClient } from "../../../tests/helpers/connectionClient";
import { home as wireHome } from "../../../tests/helpers/connectionHome";
import { CardCommandsHome, setCardCommandsHome } from "../terminalStep/fork_cardCommandsHome";
import { terminalReadsOf } from "./connection";
import { CONTRACT_CHANGES } from "./contractChanges";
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

type Terminals = Record<string, "herdr" | "wezterm" | "iterm" | "system">;

/** `on`, `computers` and `terminals` as values, or as functions where a test changes them between pushes. */
function homeWith(
  on: boolean | (() => boolean),
  computers: (typeof STUDIO)[] | (() => (typeof STUDIO)[]) = [STUDIO],
  terminals: Terminals | (() => Terminals) = { "dev-studio": "wezterm" },
): void {
  const now = <T>(value: T | (() => T)): T =>
    typeof value === "function" ? (value as () => T)() : value;
  setCardCommandsHome(
    new CardCommandsHome({
      saved: () => ({ on: now(on), terminals: now(terminals) }),
      save: () => {},
      computers: () => now(computers),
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
  const card = cards[0] as (typeof cards)[number];
  return [
    {
      ...card,
      actions: card.actions.map((action) =>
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

// Review of the change on v0.8.25: a view that reads only the changed cards
// (docs/connection.md, "Changed cards") kept Run on <computer> as first drawn
// when that computer left, the switch turned or a terminal was picked, since
// no card's own text changes then. The press reads the computers as they are
// now, so the button named one computer and ran the command on another.
describe("an open step card in a window sent only the cards that changed", () => {
  const listed = (card: object): Card =>
    cardSchema.parse({
      title: "Restart the tide gauge",
      author: "firstmate",
      priority: 15,
      meta: "First mate",
      status: "ready",
      createdAt: 1000,
      lifecycleId: "tide-gauge-life",
      offerId: "tide-gauge-offer",
      seen: false,
      ...card,
    });
  const openStep = (): Card[] => [listed(stepCard(["dev-studio", "dev-build"])[0] as object)];
  const drawn = (push: { payload: unknown }) => {
    const [card] = push.payload as Card[];
    return { labels: card?.actions.map((action) => action.label), body: card?.body };
  };

  /**
   * One window that lists every contract change, sent `cards` once and the
   * same cards again after `change`: what it then holds of each push, and
   * the channel each crossed on.
   */
  async function redrawnAfter(change: () => void, cards: () => Card[] = openStep) {
    const at = await wireHome();
    const window = await connectClient(await at.join(), { changes: CONTRACT_CHANGES.names });
    at.events.emit("inf:cards", cards());
    const first = drawn(await window.push((push) => push.seq === 1));
    change();
    // The core composes every card anew for each push; these are the same cards.
    at.events.emit("inf:cards", cards());
    const second = drawn(await window.push((push) => push.seq === 2));
    return { first, second, crossed: window.frames.map((frame) => frame.channel) };
  }

  it("names the next connected computer once the one its button named leaves", async () => {
    let computers = [STUDIO, BUILD_BOX];
    homeWith(true, () => computers, { "dev-studio": "wezterm", "dev-build": "system" });
    const { first, second } = await redrawnAfter(() => {
      computers = [{ ...STUDIO, connected: false }, BUILD_BOX];
    });
    expect(first.labels).toEqual(["Not now", "Run on Studio"]);
    expect(first.body).toContain("Runs at once in WezTerm on Studio");
    expect(second.labels).toEqual(["Not now", "Run on Build box"]);
    expect(second.body).toContain("Runs at once in the system's own terminal on Build box");
  });

  it("names the newly picked terminal", async () => {
    let terminals: Terminals = { "dev-studio": "wezterm" };
    homeWith(true, [STUDIO, BUILD_BOX], () => terminals);
    const { first, second } = await redrawnAfter(() => {
      terminals = { "dev-studio": "system" };
    });
    expect(first.body).toContain("Runs at once in WezTerm on Studio");
    expect(second.body).toContain("Runs at once in the system's own terminal on Studio");
  });

  it("takes Run on away once the switch is turned off", async () => {
    let on = true;
    homeWith(() => on, [STUDIO, BUILD_BOX]);
    const { first, second } = await redrawnAfter(() => {
      on = false;
    });
    expect(first.labels).toEqual(["Not now", "Run on Studio"]);
    expect(second.labels).toEqual(["Not now"]);
  });

  // The whole list is the exception: about 94 open cards weigh 2.4 MB (docs/connection.md, "Changed cards").
  it("is still sent as changed cards alone while the computers, switch and terminals stand", async () => {
    homeWith(true, [STUDIO, BUILD_BOX]);
    const { second, crossed } = await redrawnAfter(() => {});
    expect(second.labels).toEqual(["Not now", "Run on Studio"]);
    expect(crossed).toEqual(["inf:cards", "inf:cards:delta"]);
  });

  it("leaves a list with no step as changed cards alone when a computer leaves", async () => {
    let computers = [STUDIO, BUILD_BOX];
    homeWith(true, () => computers);
    const { crossed } = await redrawnAfter(
      () => {
        computers = [{ ...STUDIO, connected: false }, BUILD_BOX];
      },
      () => [listed({ id: "card-tide", body: "<p>The tide turns at six.</p>", actions: [] })],
    );
    expect(crossed).toEqual(["inf:cards", "inf:cards:delta"]);
  });
});

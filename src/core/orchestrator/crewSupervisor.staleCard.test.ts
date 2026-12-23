import type { Card } from "@shared/cards";
import { describe, expect, it } from "vitest";
import { CrewSupervisor } from "./crewSupervisor";

/**
 * Who hears of a card the stale check ended (docs/stale-cards.md, "What it
 * does"): a crewmate's author is steered with the wake, the first mate is
 * told as an operation, and a task that closed meanwhile is told nothing.
 */
const FACT = { kind: "captain-wrote", at: Date.UTC(2026, 11, 22, 9, 11) } as const;
const CARD = {
  id: "card-204",
  taskId: "dotfiles-204",
  author: "crewmate",
  title: "Take mini0 out of the runner pool?",
  seen: true,
} as Card;

function supervisor(closed = false) {
  const steered: string[] = [];
  const noted: string[] = [];
  const record = {
    id: "dotfiles-204",
    title: "Take mini0 out of the pool",
    status: closed ? "done" : "active",
    closedAt: closed ? 1 : null,
  };
  const self = {
    options: { tasks: { get: () => record } },
    steer: { steerInternal: async (id: string) => void steered.push(id) },
    hooks: { notifyOp: (wake: { facts: { kind: string } }) => void noted.push(wake.facts.kind) },
  };
  const call = (card: Card) =>
    CrewSupervisor.prototype.cardNoLongerApplies.call(self as never, card, FACT);
  return { call, steered, noted };
}

describe("the wake for a card the stale check ended", () => {
  it("steers a crewmate's author and tells nobody else", () => {
    const s = supervisor();
    s.call(CARD);
    expect(s.steered).toEqual(["dotfiles-204"]);
    expect(s.noted).toEqual([]);
  });

  it("tells the first mate, as an operation, when it wrote the card", () => {
    const s = supervisor();
    s.call({ ...CARD, author: "firstmate", taskId: undefined });
    expect(s.noted).toEqual(["card-no-longer-applies"]);
    expect(s.steered).toEqual([]);
  });

  it("tells a task that closed meanwhile nothing", () => {
    const s = supervisor(true);
    s.call(CARD);
    expect(s.steered).toEqual([]);
  });
});

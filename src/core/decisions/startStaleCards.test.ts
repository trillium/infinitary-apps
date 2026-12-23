import type { Card } from "@shared/cards";
import type { DecisionAnswer } from "@shared/decisions";
import { afterEach, describe, expect, it, vi } from "vitest";
import { setup } from "../../../tests/helpers/cardServiceHarness";
import type { CrewSupervisor } from "../orchestrator/crewSupervisor";
import type { Ticker } from "../orchestrator/ticker";
import { seedTask } from "../tasks/seedTask";
import type { DecisionModels } from "./decisionModel";
import { startStaleCards } from "./startStaleCards";

/**
 * What the check reads from the record when it runs at home
 * (docs/stale-cards.md, "The facts"): the captain's words count against the
 * task they are attached to when the pass runs, a note's Got it is no choice,
 * and a use that is off reads nothing. The card is dotfiles-204's of Dec 22.
 */
const DECISION = {
  title: "Take mini0 out of the runner pool?",
  body: "<p>Check after merge that the first CI job goes to m1studio1?</p>",
  actions: [
    { id: "keep", label: "Keep it held" },
    { id: "accept", label: "Accept: check after merge", default: true },
  ],
};
const OVERTAKEN = {
  value: "overtaken",
  outcome: "answered",
  by: "test",
  version: "t",
} as DecisionAnswer;

function home(options: { allowed?: boolean; seedCard?: boolean } = {}) {
  let clock = 1_000;
  const f = setup(undefined, () => clock);
  const cards = f.make();
  seedTask(f.tasks, { id: "dotfiles-204", title: "Take mini0 out of the pool", status: "running" });
  seedTask(f.tasks, { id: "dotfiles-300", title: "Another job", status: "running" });
  // A test that must list another card first holds the seeded one back and emits it itself.
  const id =
    options.seedCard === false ? "" : cards.emitCrewmateCard("dotfiles-204", DECISION, "m");
  if (options.seedCard !== false)
    cards.closeOut({ kind: "crewmate", taskId: "dotfiles-204" }, "idle");
  const asked: Record<string, unknown>[] = [];
  const woken: string[] = [];
  const supervisor = {
    cards,
    cardNoLongerApplies: (card: Card) => woken.push(card.id),
  } as unknown as CrewSupervisor;
  const models = {
    allowsUse: () => options.allowed ?? true,
    decide: async (_caller: unknown, state: { facts: Record<string, unknown> }) => {
      asked.push(state.facts);
      return { applies: OVERTAKEN };
    },
  } as unknown as DecisionModels;
  const ticker = { now: () => clock, register: () => () => {} } as unknown as Ticker;
  const listAsks = vi.spyOn(f.tasks.capture, "listAsks");
  const started = startStaleCards({
    db: f.db,
    tasks: f.tasks,
    cards: f.cardStore,
    supervisor,
    models,
    drafts: { of: () => ({ words: "", answers: [], notes: [] }) as never },
    ticker,
  });
  const say = (askId: string, attachTo?: string, hint?: string) => {
    clock += 60_000;
    f.tasks.capture.openAsk({ id: askId, text: "Leave mini0 in", hintTaskId: hint ?? null });
    if (attachTo) f.tasks.capture.attachAsk(askId, attachTo, "host:fallback");
  };
  const tick = (ms: number) => {
    clock += ms;
  };
  const setClock = (at: number) => {
    clock = at;
  };
  return {
    ...f,
    cards,
    id,
    asked,
    woken,
    started,
    listAsks,
    say,
    tick,
    setClock,
    clockNow: () => clock,
  };
}

describe("the check at home", () => {
  afterEach(() => vi.restoreAllMocks());

  it("counts the captain's message against the task it is attached to when the pass runs", async () => {
    const h = home();
    h.say("ask-1", "dotfiles-204");
    await h.started.check.run();
    expect(h.asked).toHaveLength(1);
    expect(String(h.asked[0]?.facts_that_moved)).toContain(
      "the captain wrote a message about the same task or project",
    );
    expect(h.woken).toEqual([h.id]);
  });

  it("ignores a message that is only hinted at the card's task", async () => {
    const h = home();
    h.say("ask-2", undefined, "dotfiles-204");
    await h.started.check.run();
    expect(h.asked).toEqual([]);
  });

  it("reads nothing, not even the saved messages, while the use is off", async () => {
    const h = home({ allowed: false });
    h.say("ask-3", "dotfiles-204");
    await h.started.check.run();
    expect(h.asked).toEqual([]);
    expect(h.listAsks).not.toHaveBeenCalled();
  });

  it("counts the captain's pick of another card's own button on the same task, and not their dismissal of it", async () => {
    const dismissed = home();
    const other = dismissed.cards.emitCrewmateCard(
      "dotfiles-204",
      { ...DECISION, title: "A second question" },
      "m",
    );
    dismissed.cards.closeOut({ kind: "crewmate", taskId: "dotfiles-204" }, "idle");
    expect(dismissed.cards.has(dismissed.id)).toBe(true);
    dismissed.cards.resolve(dismissed.cards.stale.get(other) as Card, "close", "close");
    await dismissed.started.check.run();
    expect(dismissed.asked).toEqual([]);

    const picked = home();
    const second = picked.cards.emitCrewmateCard(
      "dotfiles-204",
      { ...DECISION, title: "A second question" },
      "m",
    );
    picked.cards.closeOut({ kind: "crewmate", taskId: "dotfiles-204" }, "idle");
    picked.cards.resolve(picked.cards.stale.get(second) as Card, "keep", "keep");
    await picked.started.check.run();
    expect(String(picked.asked[0]?.facts_that_moved)).toContain(
      "the captain chose a button on another card of scratch-1",
    );
  });

  it("counts a pick of a card on another task of the same project, and names that task", async () => {
    const h = home();
    const other = h.cards.emitCrewmateCard(
      "dotfiles-300",
      { ...DECISION, title: "Another job's question" },
      "m",
    );
    h.cards.closeOut({ kind: "crewmate", taskId: "dotfiles-300" }, "idle");
    h.cards.resolve(h.cards.stale.get(other) as Card, "keep", "keep");
    await h.started.check.run();
    expect(String(h.asked[0]?.facts_that_moved)).toContain(
      "the captain chose a button on another card of scratch-2",
    );
  });

  it("shows a pick to an older card listed after a newer one, which the pick came before", async () => {
    const h = home({ seedCard: false });
    // The store stamps a pick with Date.now(), so it follows the harness clock to land between the two revisions.
    vi.spyOn(Date, "now").mockImplementation(() => h.clockNow());
    // The newer card is emitted first so the stack lists it first, then the clock goes back for the older one.
    h.setClock(121_000);
    seedTask(h.tasks, { id: "dotfiles-400", title: "A newer job", status: "running" });
    h.cards.emitCrewmateCard("dotfiles-400", { ...DECISION, title: "Newer card" }, "m");
    h.cards.closeOut({ kind: "crewmate", taskId: "dotfiles-400" }, "idle");
    h.setClock(1_000);
    h.cards.emitCrewmateCard("dotfiles-204", DECISION, "m");
    h.cards.closeOut({ kind: "crewmate", taskId: "dotfiles-204" }, "idle");
    h.setClock(61_000);
    const other = h.cards.emitCrewmateCard(
      "dotfiles-300",
      { ...DECISION, title: "Another job's question" },
      "m",
    );
    h.cards.closeOut({ kind: "crewmate", taskId: "dotfiles-300" }, "idle");
    h.cards.resolve(h.cards.stale.get(other) as Card, "keep", "keep");
    h.setClock(130_000);
    await h.started.check.run();
    const byTitle = new Map(
      h.asked.map((facts) => [facts.card_title, String(facts.facts_that_moved)]),
    );
    expect(byTitle.get(DECISION.title)).toContain("the captain chose a button on another card");
    // The pick came before the newer card's own words, so nothing moved behind it and nothing was asked.
    expect(byTitle.has("Newer card")).toBe(false);
  });

  it("shows the model the captain's words from hours before the card first showed", async () => {
    const h = home({ seedCard: false });
    h.say("early-words", "dotfiles-204");
    h.setClock(h.clockNow() + 2 * 60 * 60_000);
    h.cards.emitCrewmateCard("dotfiles-204", DECISION, "m");
    h.cards.closeOut({ kind: "crewmate", taskId: "dotfiles-204" }, "idle");
    await h.started.check.run();
    expect(String(h.asked[0]?.facts_that_moved)).toContain(
      'the captain wrote a message about the same task or project at 1970-01-01T00:01:01.000Z: "Leave mini0 in"',
    );
  });

  it("names the other card and the button the captain chose", async () => {
    const h = home();
    const other = h.cards.emitCrewmateCard(
      "dotfiles-300",
      { ...DECISION, title: "Another job's question" },
      "m",
    );
    h.cards.closeOut({ kind: "crewmate", taskId: "dotfiles-300" }, "idle");
    h.cards.resolve(h.cards.stale.get(other) as Card, "keep", "keep");
    await h.started.check.run();
    expect(String(h.asked[0]?.facts_that_moved)).toContain(
      String.raw`the card \"Another job's question\", button \"Keep it held\"`,
    );
  });

  it("asks nothing after a restart over the same record, since the asks are kept in it", async () => {
    const h = home();
    h.say("ask-restart", "dotfiles-204");
    await h.started.check.run();
    expect(h.asked).toHaveLength(1);
    const before = h.asked.length;
    const restarted = startStaleCards({
      db: h.db,
      tasks: h.tasks,
      cards: h.cardStore,
      supervisor: {
        cards: h.cards,
        cardNoLongerApplies: () => undefined,
      } as unknown as CrewSupervisor,
      models: {
        allowsUse: () => true,
        decide: async (_c: unknown, state: { facts: Record<string, unknown> }) => {
          h.asked.push(state.facts);
          return { applies: OVERTAKEN };
        },
      } as unknown as DecisionModels,
      drafts: { of: () => ({ words: "", answers: [], notes: [] }) as never },
      ticker: { now: () => 1_000_000, register: () => () => {} } as unknown as Ticker,
    });
    await restarted.check.run();
    expect(h.asked).toHaveLength(before);
  });
});

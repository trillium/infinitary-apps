import type { Card } from "@shared/cards";
import type { DecisionAnswer } from "@shared/decisions";
import type { StaleFact } from "@shared/staleCards";
import { describe, expect, it } from "vitest";
import type { StaleAsked } from "../storage/staleCardAsks";
import {
  STALE_ASK_EVERY_MS,
  STALE_ASKS_PER_PASS,
  StaleCardCheck,
  type StaleCheckSeams,
  staleCardState,
  staleCardText,
} from "./staleCardCheck";

/**
 * The check's rules (docs/stale-cards.md, "The question" and "What it does"):
 * one bounded question per card, at most once an hour and only after a fact
 * moved; only an answered `overtaken` ends a card; the abstention marks it;
 * a card the captain is typing in, a revision made while the model read and
 * a use that is off are left alone. The card is dotfiles-204's of Dec 22.
 */
const NOW = new Date(2026, 11, 23, 10, 0).getTime();
const WROTE: StaleFact = { kind: "captain-wrote", at: new Date(2026, 11, 22, 1, 11).getTime() };

function card(id = "card-204", patch: Partial<Card> = {}): Card {
  return {
    id,
    taskId: "t-204",
    author: "crewmate",
    priority: 2,
    title: "Take mini0 out of the runner pool?",
    meta: "",
    body: "<p>Check after merge that the first CI job goes to m1studio1?</p>",
    actions: [
      { id: "keep", label: "Keep it held" },
      { id: "accept", label: "Accept: check after merge" },
    ],
    status: "ready",
    createdAt: NOW - 86_400_000,
    offerId: `offer-${id}`,
    ...patch,
  };
}

const answer = (value: string, outcome: DecisionAnswer["outcome"] = "answered"): DecisionAnswer =>
  ({ value, outcome, by: "test", version: "stale1-test" }) as DecisionAnswer;

function harness(
  options: {
    cards?: { card: Card; facts: StaleFact[] }[];
    answers?: (call: number) => DecisionAnswer;
    allowed?: boolean;
    typing?: (id: string) => boolean;
    revise?: (id: string) => Card | undefined;
    /** The memory a restart keeps; a second check built on the same one is the restarted app. */
    kept?: Map<string, StaleAsked>;
  } = {},
) {
  const kept = options.kept ?? new Map<string, StaleAsked>();
  const clock = { t: NOW };
  const log: string[] = [];
  const asked: Parameters<StaleCheckSeams["decide"]>[1][] = [];
  const candidates = options.cards ?? [{ card: card(), facts: [WROTE] }];
  const seams: StaleCheckSeams = {
    now: () => clock.t,
    allowsUse: () => options.allowed ?? true,
    decide: async (_caller, state) => {
      asked.push(state);
      return { applies: options.answers?.(asked.length) ?? answer("current") };
    },
    candidates: () => candidates,
    typing: options.typing ?? (() => false),
    current: (id) => options.revise?.(id) ?? candidates.find((entry) => entry.card.id === id)?.card,
    end: (c, fact) => (log.push(`end ${c.id} ${fact.kind}`), { kept: true }),
    mark: (c, fact) => (log.push(`mark ${c.id} ${fact.kind}`), true),
    wake: (c, fact, shown) => log.push(`wake ${c.id} ${fact.kind} ${shown ? "shown" : "unseen"}`),
    asks: {
      get: (id) => kept.get(id),
      set: (id, asked) => void kept.set(id, asked),
      ids: () => [...kept.keys()],
      delete: (id) => void kept.delete(id),
    },
  };
  return { check: new StaleCardCheck(seams), clock, log, asked };
}

describe("what the check does with an answer", () => {
  it("ends the card and wakes its author once when the model answers overtaken", async () => {
    const f = harness({ answers: () => answer("overtaken") });
    await f.check.run();
    expect(f.log).toEqual(["end card-204 captain-wrote", "wake card-204 captain-wrote shown"]);
  });

  it("marks the card, and ends nothing, when the model abstains", async () => {
    const f = harness({ answers: () => answer("unclear", "abstained") });
    await f.check.run();
    expect(f.log).toEqual(["mark card-204 captain-wrote"]);
  });

  it("marks the card when the model answers unclear as an option of its own", async () => {
    const f = harness({ answers: () => answer("unclear") });
    await f.check.run();
    expect(f.log).toEqual(["mark card-204 captain-wrote"]);
  });

  it("changes nothing on current, or when the call failed", async () => {
    const current = harness({ answers: () => answer("current") });
    await current.check.run();
    const failed = harness({ answers: () => answer("unclear", "failed") });
    await failed.check.run();
    expect([...current.log, ...failed.log]).toEqual([]);
  });

  it("names the newest fact on the card's line", async () => {
    const closed: StaleFact = { kind: "task-closed", at: WROTE.at + 60_000 };
    const f = harness({
      cards: [{ card: card(), facts: [WROTE, closed] }],
      answers: () => answer("overtaken"),
    });
    await f.check.run();
    expect(f.log[0]).toBe("end card-204 task-closed");
  });
});

describe("when the check asks", () => {
  it("asks nothing while the use is off", async () => {
    const f = harness({ allowed: false, answers: () => answer("overtaken") });
    await f.check.run();
    expect(f.asked).toEqual([]);
    expect(f.log).toEqual([]);
  });

  it("asks nothing about a card no fact moved behind", async () => {
    const f = harness({ cards: [{ card: card(), facts: [] }] });
    await f.check.run();
    expect(f.asked).toEqual([]);
  });

  it("leaves a card the captain is typing in", async () => {
    const f = harness({ typing: () => true, answers: () => answer("overtaken") });
    await f.check.run();
    expect(f.asked).toEqual([]);
    expect(f.log).toEqual([]);
  });

  it("asks about the same facts once, and again only after an hour with a new fact", async () => {
    const entry = { card: card(), facts: [WROTE] as StaleFact[] };
    const f = harness({ cards: [entry] });
    await f.check.run();
    await f.check.run();
    expect(f.asked).toHaveLength(1);
    // A new fact inside the hour waits for the hour.
    entry.facts = [WROTE, { kind: "task-closed", at: NOW - 1_000 }];
    f.clock.t += STALE_ASK_EVERY_MS - 1;
    await f.check.run();
    expect(f.asked).toHaveLength(1);
    f.clock.t += 1;
    await f.check.run();
    expect(f.asked).toHaveLength(2);
  });

  it("waits the hour after a failed call, then asks again, since a failure answers nothing", async () => {
    const f = harness({
      answers: (call) => (call === 1 ? answer("unclear", "failed") : answer("current")),
    });
    await f.check.run();
    await f.check.run();
    expect(f.asked).toHaveLength(1);
    f.clock.t += STALE_ASK_EVERY_MS;
    await f.check.run();
    expect(f.asked).toHaveLength(2);
  });

  it("asks nothing again about the same facts after a restart", async () => {
    const kept = new Map<string, StaleAsked>();
    const before = harness({ kept });
    await before.check.run();
    expect(before.asked).toHaveLength(1);
    const restarted = harness({ kept });
    await restarted.check.run();
    expect(restarted.asked).toEqual([]);
  });

  it("asks at most a handful of cards in one pass and the rest on the next", async () => {
    const many = Array.from({ length: STALE_ASKS_PER_PASS + 3 }, (_, at) => ({
      card: card(`card-${at}`),
      facts: [WROTE],
    }));
    const f = harness({ cards: many });
    expect(await f.check.run()).toBe(STALE_ASKS_PER_PASS);
    expect(await f.check.run()).toBe(3);
    expect(f.asked).toHaveLength(many.length);
  });

  it("drops an answer about a card its author revised while the model read it", async () => {
    const f = harness({
      answers: () => answer("overtaken"),
      revise: () => card("card-204", { offerId: "offer-newer" }),
    });
    await f.check.run();
    expect(f.log).toEqual([]);
  });
});

describe("what the model reads", () => {
  it("reads the title, the buttons, the card's words without markup and each fact with its time", () => {
    const state = staleCardState(
      card("card-204", {
        body: '<p class="inf-panel">Check <strong>after</strong> merge</p><script>x()</script>',
      }),
      [WROTE],
      NOW,
    );
    expect(state.facts).toEqual({
      card_title: "Take mini0 out of the runner pool?",
      card_author: "a crewmate",
      card_buttons: "Keep it held | Accept: check after merge",
      card_words: "Check after merge",
      now: new Date(NOW).toISOString(),
      facts_that_moved: `${new Date(WROTE.at).toISOString()}: the captain wrote a message about the same task or project at ${new Date(WROTE.at).toISOString()}`,
    });
  });

  it("clips a long card to both its ends, so a closing question still shows", () => {
    const words = staleCardText(`<p>${"a".repeat(3_000)}</p><p>${"z".repeat(3_000)}</p>`);
    expect(words.length).toBeLessThan(4_100);
    expect(words.startsWith("a")).toBe(true);
    expect(words.endsWith("z")).toBe(true);
    expect(words).toContain("[... middle left out ...]");
  });
});

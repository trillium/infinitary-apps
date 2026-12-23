import type { Card } from "@shared/cards";
import { describe, expect, it } from "vitest";
import {
  STALE_DAY_MS,
  type StaleReads,
  type StaleTask,
  staleExempt,
  staleFactsOf,
} from "./staleCardFacts";

/**
 * The facts that start the check (docs/stale-cards.md, "The facts"), from the
 * plan's list: its task closed; its author showed a newer card; the captain
 * chose or wrote about the same work after the card's last revision; a task
 * it names closed or started; 24 hours passed.
 */
const NOW = new Date(2026, 11, 23, 10, 0).getTime();
const REVISED = NOW - 3 * 60 * 60 * 1000;

const task = (patch: Partial<StaleTask> = {}): StaleTask => ({
  id: "t-204",
  key: "dotfiles-204",
  projectId: "p-dotfiles",
  closedAt: null,
  startedAt: REVISED - 1_000,
  ...patch,
});

function card(patch: Partial<Card> = {}): Card {
  return {
    id: "card-204",
    taskId: "t-204",
    author: "crewmate",
    priority: 2,
    title: "Take mini0 out of the runner pool?",
    meta: "",
    body: "<p>Check after merge that the first CI job goes to m1studio1?</p>",
    actions: [{ id: "accept", label: "Accept: check after merge" }],
    status: "ready",
    createdAt: REVISED,
    ...patch,
  };
}

function reads(patch: Partial<StaleReads> = {}): StaleReads {
  return {
    now: NOW,
    task: (id) => (id === "t-204" ? task() : undefined),
    tasksNamedIn: () => [],
    lastRevisionAt: () => REVISED,
    newerCardAt: () => undefined,
    captainChoseAt: () => undefined,
    captainWroteAt: () => undefined,
    ...patch,
  };
}

describe("the facts behind a card", () => {
  it("finds none while nothing moved", () => {
    expect(staleFactsOf(card(), reads())).toEqual([]);
  });

  it("reads its task closing at the time the record closed it", () => {
    const closed = REVISED + 600_000;
    expect(staleFactsOf(card(), reads({ task: () => task({ closedAt: closed }) }))).toEqual([
      { kind: "task-closed", at: closed },
    ]);
  });

  it("reads the captain's words and a choice on another card, and a newer card from its author, with their times", () => {
    const facts = staleFactsOf(
      card(),
      reads({
        newerCardAt: () => ({ at: REVISED + 3_000 }),
        captainChoseAt: () => ({ at: REVISED + 2_000, task: "dotfiles-234" }),
        captainWroteAt: () => ({ at: REVISED + 1_000 }),
      }),
    );
    expect(facts).toEqual([
      { kind: "captain-wrote", at: REVISED + 1_000 },
      { kind: "captain-chose", at: REVISED + 2_000, task: "dotfiles-234" },
      { kind: "newer-card", at: REVISED + 3_000 },
    ]);
  });

  it("reads a task the card names closing or starting after its last revision, never the card's own", () => {
    const dotfiles234 = task({
      id: "t-234",
      key: "dotfiles-234",
      closedAt: REVISED + 5_000,
      startedAt: REVISED + 4_000,
    });
    const named = (text: string): StaleTask[] => [
      ...(text.includes("dotfiles-234") ? [dotfiles234] : []),
      ...(text.includes("dotfiles-204") ? [task()] : []),
    ];
    const facts = staleFactsOf(
      card({ body: "<p>Does this hold after dotfiles-234 and dotfiles-204 ship?</p>" }),
      reads({ tasksNamedIn: named }),
    );
    expect(facts).toEqual([
      { kind: "named-started", at: REVISED + 4_000, task: "dotfiles-234" },
      { kind: "named-closed", at: REVISED + 5_000, task: "dotfiles-234" },
    ]);
  });

  it("ignores a named task that closed before the card's last revision", () => {
    expect(
      staleFactsOf(
        card({ body: "<p>After dotfiles-234.</p>" }),
        reads({
          tasksNamedIn: () => [
            task({
              id: "t-234",
              key: "dotfiles-234",
              closedAt: REVISED - 1,
              startedAt: REVISED - 9,
            }),
          ],
        }),
      ),
    ).toEqual([]);
  });

  it("reads a day passing from the last revision, at 24 hours and not before", () => {
    const early = reads({ now: REVISED + STALE_DAY_MS - 1 });
    const due = reads({ now: REVISED + STALE_DAY_MS });
    expect(staleFactsOf(card(), early)).toEqual([]);
    expect(staleFactsOf(card(), due)).toEqual([{ kind: "day-passed", at: REVISED }]);
  });

  it("reads a first mate card, which has no task, by the captain's words and the clock alone", () => {
    const facts = staleFactsOf(
      card({ id: "firstmate-card", author: "firstmate", taskId: undefined }),
      reads({ captainWroteAt: () => ({ at: REVISED + 1_000 }) }),
    );
    expect(facts).toEqual([{ kind: "captain-wrote", at: REVISED + 1_000 }]);
  });
});

describe("the captain's words from before a card first showed", () => {
  it("asks for words from six hours before the card's last writing, and carries the detail", () => {
    const sinces: number[] = [];
    const facts = staleFactsOf(
      card(),
      reads({
        captainWroteAt: (_card, _project, since) => {
          sinces.push(since);
          return { at: REVISED - 5_000, detail: "mini0 keeps its runners" };
        },
      }),
    );
    expect(sinces).toEqual([REVISED - 6 * 60 * 60 * 1000]);
    expect(facts).toEqual([
      { kind: "captain-wrote", at: REVISED - 5_000, detail: "mini0 keeps its runners" },
    ]);
  });
});

describe("the cards the check leaves out", () => {
  const none = () => false;
  const exempt = (patch: Partial<Card>, validation = none) => staleExempt(card(patch), validation);

  it("judges a crewmate's decision and a first mate's", () => {
    expect(exempt({})).toBe(false);
    expect(exempt({ author: "firstmate", taskId: undefined })).toBe(false);
  });

  it("leaves out the app's own cards, notes that ask nothing, and a card waiting on its author's answer", () => {
    expect(exempt({ author: "host" })).toBe(true);
    expect(exempt({ actions: [] })).toBe(true);
    expect(exempt({ awaiting: "answer" })).toBe(true);
  });

  it("leaves out merge cards, a consent its crewmate goes on from, required-action steps and validation requests", () => {
    expect(
      exempt({
        actions: [{ id: "merge", label: "Merge", effect: { kind: "merge", after: "close" } }],
      }),
    ).toBe(true);
    expect(exempt({ continues: true })).toBe(true);
    expect(exempt({ requiredActions: [] })).toBe(true);
    expect(exempt({}, () => true)).toBe(true);
  });

  it("leaves out a card whose button carries an effect or a care, and a browser hand-off, and judges a design-only card", () => {
    expect(
      exempt({
        actions: [{ id: "yes", label: "Yes", effect: { kind: "settle", mode: "discard" } }],
      }),
    ).toBe(true);
    expect(exempt({ actions: [{ id: "yes", label: "Yes", care: "reviewed" }] })).toBe(true);
    expect(
      exempt({
        attachment: {
          kind: "browser",
          label: "Sign in",
          taskId: "t-204",
          session: "s-1",
          generation: 1,
          handoff: true,
        },
      }),
    ).toBe(true);
    expect(exempt({ designOnly: true })).toBe(false);
  });
});

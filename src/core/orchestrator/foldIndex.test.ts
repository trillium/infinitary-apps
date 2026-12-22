import { createHash } from "node:crypto";
import { join } from "node:path";
import type { Card } from "@shared/cards";
import { describe, expect, it, vi } from "vitest";
import { fakeClockEachTest, setup } from "../../../tests/helpers/firstmateHarness";
import { outsideCensus } from "../../../tests/helpers/statementCheck";
import { seedTask } from "../tasks/seedTask";
import { seedProject } from "../workspace/seedProject";
import type { FirstmateContext } from "./firstmateContext";

/**
 * Intent (FORK-1158 part short-reload, the captain's "We should also build
 * that"): after a condense, the first mate's complete context holds a short
 * index, not the ~400 KB state of Dec 22 (383 tasks, 209 cards, 101
 * repositories). Every rule and every unanswered message stays; a row that
 * changes later arrives whole; with the switch off the text is today's.
 */

fakeClockEachTest();

const HOUR = 3_600_000;
const TASKS = 383;
const CARDS = 209;
const REPOS = 101;
const SIZE_LIMIT = 130_000;

const RULES = [
  "Never merge a pull request from a crew shell; the merge card is the only way.",
  "On the fork, build each feature behind a setting that ships turned on.",
  "Never delete anything from the parakeet models on any computer.",
  "Pick sensible defaults and continue building instead of stopping to ask.",
];

function longTitle(i: number): string {
  return `Task ${i}: carry the approved plan for the connector's ask tracking through every surface and prove it on a real record`;
}

function card(id: string, taskId: string | undefined, title: string): Card {
  return {
    id,
    ...(taskId ? { taskId } : {}),
    author: taskId ? "crewmate" : "firstmate",
    priority: 30,
    title,
    meta: "crewmate",
    body: `<p>${title}. The change is finished and its checks passed; it needs your choice. The merge is small, touches the context block and its tests, and the replay gate passed on the recorded sessions. Nothing outside the fork changes, and the switch in Settings turns it off again if the captain wants the old behavior back.</p>`,
    actions: [
      { id: "merge", label: "Merge", variant: "primary", default: true },
      { id: "later", label: "Later", variant: "secondary" },
    ],
    status: "ready",
    createdAt: Date.now(),
  } as Card;
}

/** A record at the size of the captain's of Dec 22: 383 started tasks, 209 open cards, 101 repositories. */
function bigRecord() {
  const at = Date.now();
  const cards: Card[] = [];
  for (let c = 0; c < CARDS; c += 1) {
    const taskId = c % 5 === 0 ? undefined : `started-${c}`;
    cards.push(card(taskId ? `card-${taskId}` : `card-fm-${c}`, taskId, `Work ${c} waits for you`));
  }
  const f = setup({
    shortReload: true,
    seedCards: cards,
    beforeBoot: ({ db, tasks }) =>
      outsideCensus(() => {
        const repoIds = Array.from({ length: REPOS }, (_, p) => `repo-${p}`);
        for (const [p, id] of repoIds.entries())
          seedProject(db, { id, name: `project-${p}`, path: join("/projects", `p${p}`) });
        for (let i = 0; i < TASKS; i += 1) {
          vi.setSystemTime(at - 2 * 24 * HOUR + i * 60_000);
          seedTask(tasks, {
            id: `started-${i}`,
            title: longTitle(i),
            status: i % 25 === 0 ? "running" : "idle",
            repoId: repoIds[i % REPOS],
          });
        }
        for (let i = 0; i < 40; i += 1) {
          vi.setSystemTime(at - 24 * HOUR + i * 1000);
          seedTask(tasks, { id: `queued-${i}`, title: `Queued work ${i}`, status: "queued" });
        }
        vi.setSystemTime(at - 3 * HOUR);
        // Ten with no work and no card (unanswered), ten whose work is queued
        // (not started), twenty on started work.
        for (let a = 0; a < 40; a += 1) {
          vi.setSystemTime(Date.now() + 60_000);
          const words = `Message ${a}: please handle the item about ${"the connector ".repeat(8)}end ${a}.`;
          tasks.capture.openAsk({ id: `ask-${a}`, text: words });
          if (a >= 10 && a < 20)
            tasks.capture.attachAsk(`ask-${a}`, `queued-${a}`, "tool:spawn_task");
          if (a >= 20) tasks.capture.attachAsk(`ask-${a}`, `started-${a * 5}`, "tool:spawn_task");
        }
        vi.setSystemTime(at);
      }),
  });
  for (const [n, text] of RULES.entries())
    f.knowledge?.directions.change({
      op: "add",
      id: `rule-${n}`,
      scope: "everywhere",
      text,
      reason: "The captain said so.",
      heard: { from: "turn" },
    });
  const context = (f.agent as unknown as { context: FirstmateContext }).context;
  return { f, context };
}

function keyOf(f: ReturnType<typeof bigRecord>["f"], i: number): string {
  const key = f.tasks.get(`started-${i}`)?.key;
  if (!key) throw new Error(`started-${i} has no key`);
  return key;
}

/** The backend reads the input: the model now holds what it carried. */
function read(context: FirstmateContext, body: string): void {
  context.delivery.expect(body);
  context.delivery.read(createHash("sha256").update(body).digest("hex"));
}

describe("the short reload", () => {
  it("builds a complete context under 130,000 characters that keeps every rule and unanswered message", () => {
    const { f, context } = bigRecord();
    const full = outsideCensus(() => f.agent.buildContextBlock());
    const short = outsideCensus(() => context.forTurn());
    expect(full.length).toBeGreaterThan(SIZE_LIMIT);
    expect(short.length).toBeLessThan(SIZE_LIMIT);
    for (const rule of RULES) expect(short).toContain(rule);
    expect(short).toContain("codex 62% weekly on_pace");
    // Every unanswered message and every not-started one, with its first 80 characters.
    for (let a = 0; a < 20; a += 1) {
      expect(short).toContain(`ask-${a}`);
      expect(short).toContain(
        `Message ${a}: please handle the item about the connector`.slice(0, 60),
      );
    }
    // A running task is a row with a title cut at 60 characters; the rest are keys.
    expect(short).toContain(keyOf(f, 0));
    expect(short).toContain("Task 0: carry");
    expect(short).not.toContain("Task 1: carry");
    for (let i = 0; i < TASKS; i += 1) expect(short).toContain(keyOf(f, i));
  });

  it("sends a row that changes after the read whole, and only that row", () => {
    const { f, context } = bigRecord();
    const first = outsideCensus(() => context.forTurn());
    read(context, first);
    const quiet = outsideCensus(() => context.forTurn());
    expect(quiet).not.toContain("reported_at");
    outsideCensus(() => f.tasks.turns.recordReport("started-7", { text: "Halfway." }));
    const next = outsideCensus(() => context.forTurn());
    expect(next).toContain("delivery: changes");
    expect(next).toContain("started-7");
    expect(next).toContain("reported_at");
    expect(next).not.toContain("started-8");
    expect(next.length).toBeLessThan(5_000);
  });

  it("gives today's text while the switch is off, and holds the row only while off", () => {
    const { f, context } = bigRecord();
    expect(f.settings.getShortReload()).toEqual({ enabled: true });
    f.settings.setShortReload({ enabled: false });
    expect(f.settings.getShortReload()).toEqual({ enabled: false });
    const off = outsideCensus(() => context.forTurn());
    expect(off).toBe(outsideCensus(() => f.agent.buildContextBlock()));
    expect(off).toContain("Task 1: carry");
    f.settings.setShortReload({ enabled: true });
    expect(f.settings.getShortReload()).toEqual({ enabled: true });
  });
});

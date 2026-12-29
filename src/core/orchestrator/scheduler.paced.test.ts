import type { FmEvent } from "@shared/events";
import type { DecisionRecord } from "@shared/provenance";
import { describe, expect, it } from "vitest";
import { openInMemoryDatabase } from "../storage/db";
import { ScheduleStore } from "../storage/scheduleStore";
import { PACE_CEILING_MINUTES, PACE_FLOOR_MINUTES, PACED_RULE_REFUSAL } from "./quietPace";
import { Scheduler } from "./scheduler";

const MINUTE = 60_000;

/** The first mate's turn that handled the delivery queued as `inboxId`. */
function handledTurn(at: number, inboxId: number): DecisionRecord {
  return {
    schema: 1,
    decision: `d-${inboxId}`,
    startedAt: at,
    endedAt: at + 1,
    producer: {
      actor: "firstmate",
      role: "firstmate",
      model: null,
      accountId: null,
      thinkingLevel: null,
    },
    contract: { version: "1", promptSha: null, toolsSha: null },
    trigger: "wake",
    served: {
      sessionFile: null,
      prompt: {
        textSha256: "",
        entryId: null,
        parentEntryId: null,
        frame: null,
        segments: [{ kind: "wake", origin: "scheduled", length: 1, inboxId }],
        prefix: null,
      },
      steers: [],
    },
    disposition: {
      outcome: "clean",
      error: null,
      inbox: "acked",
      asks: [],
      toolCalls: [],
      cards: [],
      tasks: [],
      verdict: null,
      outcomeId: null,
      handoffInboxId: null,
    },
  };
}

/** A captain's every-15-minutes heartbeat, paced, on a clock the test moves. */
function pacedHeartbeat() {
  const store = new ScheduleStore(openInMemoryDatabase());
  const events: FmEvent[] = [];
  let clock = Date.UTC(2026, 11, 8, 9, 0);
  let queued = 0;
  const scheduler = new Scheduler({
    store,
    notify: () => {
      queued += 1;
      return queued;
    },
    broadcastEvent: (event) => events.push(event),
    now: () => clock,
  });
  const rule = scheduler.create({ kind: "every", minutes: 15 }, "Heartbeat", true, "Heartbeat");
  scheduler.update(rule.id, { paced: true });
  /** The rule's next run, handled by a turn that closes with `said`; the rule as it stands after. */
  const run = (said: string) => {
    const due = store.get(rule.id)?.nextFire ?? clock;
    clock = due;
    scheduler.tick(clock);
    clock += MINUTE;
    scheduler.noteDecision(handledTurn(clock, queued), said);
    const after = store.get(rule.id);
    if (after?.spec.kind !== "every") throw new Error("the rule went away");
    // The turn ends a moment after it starts (`handledTurn`); a change counts from that end.
    return { minutes: after.spec.minutes, nextFire: after.nextFire, endedAt: clock + 1 };
  };
  const lines = () =>
    events.flatMap((event) =>
      event.type === "firstmate_note" && event.text.startsWith("Automation") ? [event.text] : [],
    );
  return { store, scheduler, rule, run, lines };
}

const QUIET = "Looked at the standing list.\nFound: quiet - nothing needed you";
const NEWS = "Found: news - the alpha's checks went red";

describe("a paced rule", () => {
  it("slows only after three quiet runs in a row, doubling up to four hours", () => {
    const { run } = pacedHeartbeat();
    const intervals = Array.from({ length: 16 }, () => run(QUIET).minutes);
    expect(intervals).toEqual([
      15, 15, 30, 30, 30, 60, 60, 60, 120, 120, 120, 240, 240, 240, 240, 240,
    ]);
  });

  it("never runs slower than the ceiling, however long it stays quiet", () => {
    const { run } = pacedHeartbeat();
    for (let index = 0; index < 60; index += 1) {
      const { minutes } = run(QUIET);
      expect(minutes).toBeGreaterThanOrEqual(PACE_FLOOR_MINUTES);
      expect(minutes).toBeLessThanOrEqual(PACE_CEILING_MINUTES);
    }
  });

  it("goes back to 15 minutes on the first run with news, counted from then", () => {
    const { run } = pacedHeartbeat();
    for (let index = 0; index < 12; index += 1) run(QUIET);
    const reset = run(NEWS);
    expect(reset.minutes).toBe(15);
    expect(reset.nextFire).toBe(reset.endedAt + 15 * MINUTE);
    // The streak starts over: two quiet runs keep it at 15, the third slows it.
    expect([run(QUIET), run(QUIET), run(QUIET)].map((step) => step.minutes)).toEqual([15, 15, 30]);
  });

  it("treats a run with no Found line, or any other word, as news", () => {
    const { run } = pacedHeartbeat();
    for (let index = 0; index < 6; index += 1) run(QUIET);
    expect(run("Done for now.").minutes).toBe(15);
    for (let index = 0; index < 3; index += 1) run(QUIET);
    expect(run("Found: fault - the history read failed").minutes).toBe(15);
  });

  it("logs every change of interval, and nothing for a run that keeps it", () => {
    const { run, lines } = pacedHeartbeat();
    for (let index = 0; index < 6; index += 1) run(QUIET);
    run(NEWS);
    run(NEWS);
    expect(lines()).toEqual([
      "Automation now paces itself, slower while its runs are quiet - Heartbeat",
      "Automation now runs every 30 minutes instead of every 15, after 3 quiet runs in a row - Heartbeat",
      "Automation now runs every 60 minutes instead of every 30, after 6 quiet runs in a row - Heartbeat",
      "Automation back to every 15 minutes from every 60: its last run was not quiet - Heartbeat",
    ]);
  });

  it("makes each change a new revision, so History tells the intervals apart", () => {
    const { run, store, rule } = pacedHeartbeat();
    const before = store.get(rule.id)?.revision ?? 0;
    for (let index = 0; index < 3; index += 1) run(QUIET);
    expect(store.get(rule.id)?.revision).toBe(before + 1);
  });

  it("leaves a rule nobody paced at its saved interval", () => {
    const { scheduler, store, run } = pacedHeartbeat();
    const plain = scheduler.create({ kind: "every", minutes: 15 }, "Plain", true, "Plain");
    for (let index = 0; index < 6; index += 1) run(QUIET);
    expect(store.get(plain.id)?.spec).toEqual({ kind: "every", minutes: 15 });
    expect(scheduler.pace(plain.id)).toBeUndefined();
  });

  it("stops pacing when the captain turns it off, keeping the interval it reached", () => {
    const { scheduler, store, rule, run, lines } = pacedHeartbeat();
    for (let index = 0; index < 3; index += 1) run(QUIET);
    scheduler.update(rule.id, { paced: false });
    expect(store.get(rule.id)?.paced).toBeUndefined();
    run(NEWS);
    expect(store.get(rule.id)?.spec).toEqual({ kind: "every", minutes: 30 });
    expect(lines().at(-1)).toBe("Automation no longer paces itself - Heartbeat");
  });

  it("refuses pacing for a rule that does not run every N minutes", () => {
    const { scheduler } = pacedHeartbeat();
    const daily = scheduler.create({ kind: "daily", hour: 9, minute: 0 }, "Daily", true);
    expect(() => scheduler.update(daily.id, { paced: true })).toThrow(PACED_RULE_REFUSAL);
  });

  it("stops pacing a rule moved off an every-N-minutes schedule", () => {
    const { scheduler, store, rule } = pacedHeartbeat();
    scheduler.update(rule.id, { spec: { kind: "daily", hour: 9, minute: 0 } });
    expect(store.get(rule.id)?.paced).toBeUndefined();
  });

  it("does not change a paused rule's interval", () => {
    const { scheduler, store, rule, run } = pacedHeartbeat();
    run(QUIET);
    run(QUIET);
    scheduler.pause(rule.id);
    expect(scheduler.pace(rule.id)).toBeUndefined();
    expect(store.get(rule.id)?.spec).toEqual({ kind: "every", minutes: 15 });
  });
});

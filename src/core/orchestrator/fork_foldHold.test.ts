import { createHash } from "node:crypto";
import { PROGRESS_TOOL_NAMES } from "@shared/events";
import * as m from "@shared/i18n/messages.generated";
import { parseServedInput } from "@shared/servedFrame";
import { describe, expect, it, vi } from "vitest";
import {
  decodeContext,
  drained,
  fakeClockEachTest,
  setup,
  tick,
} from "../../../tests/helpers/firstmateHarness";
import { SettingsStore } from "../storage/settingsStore";
import { FOLD_RECOVERY } from "./contextRecovery";

fakeClockEachTest();

/**
 * Messages sent while the first mate condenses (docs/inbox.md, "Held during a
 * condense"). The captain's words, FORK-1158: "queue new messages while the
 * conversation is full". The events come in Claude's order: the progress
 * tool's end first, and the report of the fold after it, as its own message.
 */
describe("messages sent while the first mate condenses", () => {
  const OPENING = "look at the build logs";
  type Fixture = ReturnType<typeof setup>;
  const [FOLD] = PROGRESS_TOOL_NAMES;
  const WORDS = [
    "Start the Talon nightly log runbook",
    "Start the Match Royale plan",
    "Check the review queue",
    "Tell me what is left on the runbook card",
  ];

  const running = async () => {
    const f = setup();
    await f.agent.converse(OPENING);
    await drained(f.session, 1);
    return f;
  };
  const fold = { taskId: "firstmate", callId: "firstmate:compaction", toolName: FOLD };
  const condense = (f: Fixture) => f.session.emit({ type: "tool_start", ...fold });
  const condensed = async (f: Fixture, failed = false) => {
    f.session.emit({ type: "tool_end", ...fold, isError: failed });
    if (!failed) f.session.emit({ type: "context_compacted", turn: "unknown" });
    await tick();
  };
  const send = async (f: Fixture, words: readonly string[]) => {
    for (const text of words) await f.agent.converse(text);
  };
  const finish = async (f: Fixture) => {
    f.session.emitTurnEnd("Noted.");
    f.session.resolveNextPrompt();
    await tick();
  };
  const segments = (input: string | undefined) => parseServedInput(input ?? "") ?? [];
  const captainWords = (input: string | undefined) =>
    segments(input)
      .filter((segment) => segment.kind === "user")
      .map((segment) => [OPENING, ...WORDS].find((word) => segment.body.includes(word)));
  const contexts = (input: string | undefined) =>
    segments(input).filter((segment) => segment.kind === "context").length;
  const ask = (f: Fixture, words: string) => {
    const found = f.tasks.capture.listAsks().find((saved) => saved.text === words);
    if (!found) throw new Error(`no message says ${words}`);
    return found;
  };
  const lineOf = (f: Fixture, words: string) => f.tasks.capture.askReply(ask(f, words).id);

  it("waits, then goes into the running turn as one input with one context block", async () => {
    const f = await running();
    condense(f);
    await send(f, WORDS);
    expect(f.session.steers).toEqual([]);
    for (const words of WORDS)
      expect(lineOf(f, words)).toMatchObject({
        text: m.shellLastTurnWaitingFold(),
        waiting: ask(f, words).id,
      });

    await condensed(f);
    expect(f.session.steers).toHaveLength(1);
    const [steer] = f.session.steers;
    expect(captainWords(steer)).toEqual(WORDS);
    expect(contexts(steer)).toBe(1);
    expect(decodeContext(steer as string)).toMatchObject({ recovery: FOLD_RECOVERY });
    for (const words of WORDS) {
      expect(lineOf(f, words)?.waiting).toBeUndefined();
      expect(ask(f, words).turnState).toBe("open");
    }
    await finish(f);
    // Each was read by that turn, so none is served again.
    f.agent.pokeInbox();
    await tick();
    expect(f.session.prompts).toHaveLength(1);
  });

  it("goes in, without the recovery, when the condense fails", async () => {
    const f = await running();
    condense(f);
    await send(f, WORDS.slice(0, 2));
    await condensed(f, true);
    expect(f.session.steers).toHaveLength(1);
    expect(captainWords(f.session.steers[0])).toEqual(WORDS.slice(0, 2));
    expect(decodeContext(f.session.steers[0] as string)).not.toHaveProperty("recovery");
  });

  it("holds a queued app line with them, and starts the next turn when none runs", async () => {
    const f = await running();
    await finish(f);
    condense(f);
    f.agent.notifyOp(
      {
        facts: {
          kind: "turn-resumed",
          stopped: "time-limit",
          limit: { bound: "turn", ms: 60_000 },
        },
      },
      "agent",
    );
    await send(f, WORDS.slice(0, 2));
    expect(f.session.prompts).toHaveLength(1);

    await condensed(f);
    await drained(f.session, 2);
    expect(f.session.prompts).toHaveLength(2);
    expect(captainWords(f.session.prompts[1])).toEqual(WORDS.slice(0, 2));
    expect(contexts(f.session.prompts[1])).toBe(1);
    expect(segments(f.session.prompts[1]).some((segment) => segment.kind === "wake")).toBe(true);
  });

  it("serves a steer the turn never read once more, each message once", async () => {
    const f = await running();
    f.session.holdSteers();
    condense(f);
    await send(f, WORDS.slice(0, 3));
    await condensed(f);
    await finish(f);
    await drained(f.session, 2);
    expect(captainWords(f.session.prompts[1])).toEqual(WORDS.slice(0, 3));
    expect(contexts(f.session.prompts[1])).toBe(1);
  });

  /**
   * A condense carries three messages into the running turn as one steer, and the
   * client still holds that steer when the turn closes (`steersInQuestion`).
   */
  const heldBatch = async () => {
    const f = await running();
    f.session.holdSteers();
    condense(f);
    await send(f, WORDS.slice(0, 3));
    await condensed(f);
    let settle: (took: boolean) => void = () => {};
    const taken = new Promise<boolean>((resolve) => {
      settle = resolve;
    });
    const texts: string[] = [];
    Object.assign(f.session, {
      steersInQuestion: () =>
        f.session.takeUndeliveredSteers().map((text) => {
          texts.push(text);
          return { text, taken };
        }),
    });
    await finish(f);
    // Held by the client, so no turn serves the messages yet.
    expect(f.session.prompts).toHaveLength(1);
    return { f, texts, settle };
  };

  it("serves every message of a held batch once the client lets it go", async () => {
    const { f, settle } = await heldBatch();
    settle(false);
    await tick();
    await drained(f.session, 2);
    expect(captainWords(f.session.prompts[1])).toEqual(WORDS.slice(0, 3));
  });

  it("credits every message of a held batch when the client reads it in a turn of its own", async () => {
    const { f, texts, settle } = await heldBatch();
    f.session.emit({ type: "continuation_started" });
    f.session.emit({
      type: "input_read",
      textSha256: createHash("sha256")
        .update(texts[0] as string)
        .digest("hex"),
    });
    await tick();
    f.session.emitTurnEnd("Done.");
    f.session.emit({ type: "continuation_ended" });
    settle(true);
    await tick();
    // The answer check may start a turn of its own, but none carries the words again.
    for (const prompt of f.session.prompts.slice(1)) expect(captainWords(prompt)).toEqual([]);
    for (const words of WORDS.slice(0, 3)) {
      expect(lineOf(f, words)?.waiting).toBeUndefined();
      expect(ask(f, words).turnState).toBe("closed");
    }
  });

  it("keeps them for the retry when the condensing turn fails", async () => {
    const f = await running();
    condense(f);
    await send(f, WORDS.slice(0, 2));
    f.session.emitTurnFailed("The conversation could not be condensed.");
    f.session.resolveNextPrompt();
    await tick();
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    f.agent.pokeInbox();
    await drained(f.session, 2);
    // In the order they were sent, behind the message the failed turn read.
    expect(captainWords(f.session.prompts[1]).filter(Boolean)).toEqual([
      OPENING,
      ...WORDS.slice(0, 2),
    ]);
  });

  /** The approved plan: the condense's own recovery line is always sent. */
  it("leaves them for their own turn when this one may only deliver an earlier answer", async () => {
    const f = setup({ silent: true });
    await f.agent.converse(OPENING);
    await finish(f);
    // The turn gave no answer, so the next one only asks for it.
    await drained(f.session, 2);
    condense(f);
    await send(f, WORDS.slice(0, 1));
    await condensed(f);
    expect(f.session.steers).toHaveLength(1);
    expect(captainWords(f.session.steers[0])).toEqual([]);
    expect(decodeContext(f.session.steers[0] as string)).toMatchObject({ recovery: FOLD_RECOVERY });
    expect(lineOf(f, WORDS[0] as string)).toMatchObject({
      text: m.shellLastTurnWaiting(),
      waiting: ask(f, WORDS[0] as string).id,
    });
    await finish(f);
    await drained(f.session, 3);
    expect(captainWords(f.session.prompts[2])).toEqual(WORDS.slice(0, 1));
    expect(lineOf(f, WORDS[0] as string)).toBeNull();
  });

  it("takes the waiting line down when a new message's turn reads it", async () => {
    const f = await running();
    await finish(f);
    condense(f);
    await send(f, WORDS.slice(0, 1));
    // The condense ends and the next message arrives before the lane drains.
    f.session.emit({ type: "tool_end", ...fold, isError: false });
    await send(f, WORDS.slice(1, 2));
    await drained(f.session, 2);
    expect(captainWords(f.session.prompts[1])).toEqual(WORDS.slice(0, 2));
    expect(lineOf(f, WORDS[0] as string)).toBeNull();
  });

  it("keeps a message waiting, and its recovery due, when the session refuses it", async () => {
    const f = await running();
    condense(f);
    await send(f, WORDS.slice(0, 1));
    vi.spyOn(f.session, "steer").mockRejectedValueOnce(new Error("The session is closing."));
    await condensed(f);
    expect(lineOf(f, WORDS[0] as string)).toMatchObject({
      waiting: ask(f, WORDS[0] as string).id,
    });
    await finish(f);
    await drained(f.session, 2);
    expect(captainWords(f.session.prompts[1])).toEqual(WORDS.slice(0, 1));
    expect(decodeContext(f.session.prompts[1] as string)).toMatchObject({
      recovery: FOLD_RECOVERY,
    });
  });

  it("takes back a waiting message that is no longer the newest, past the minute", async () => {
    const f = await running();
    condense(f);
    await send(f, WORDS.slice(0, 3));
    await vi.advanceTimersByTimeAsync(2 * 60_000);
    const second = ask(f, WORDS[1] as string).id;
    expect(f.agent.takeBack(second)).toEqual({ outcome: "withdrawn" });
    await condensed(f);
    expect(captainWords(f.session.steers.at(-1))).toEqual([WORDS[0], WORDS[2]]);
    // Once sent it is an ordinary older message again, which no take back reaches.
    expect(f.agent.takeBack(ask(f, WORDS[0] as string).id)).toMatchObject({ outcome: "refused" });
  });

  it("steers each message in at once with the switch off", async () => {
    const f = await running();
    new SettingsStore(f.db).setHoldDuringCondense(false);
    condense(f);
    await send(f, WORDS.slice(0, 2));
    expect(f.session.steers).toHaveLength(2);
    expect(lineOf(f, WORDS[0] as string)).toBeNull();
  });
});

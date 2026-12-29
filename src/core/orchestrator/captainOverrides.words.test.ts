import { describe, expect, it } from "vitest";
import { citedWordsForAct, WORDS_REFUSED } from "./captainOverrides";

const typedTurn = (throughs: (string | undefined)[] = [undefined]) => ({
  canCreate: true,
  asked: ["turn my other Mac's Can take work off"],
  typed: true,
  seq: 4,
  throughs: () => throughs as never,
});
const none = { typedWordsFor: () => ({ ok: false as const, text: "none" }) };

// Intent: FORK-737 part 1 - the host checks the words are the captain's and where they came from.
describe("citedWordsForAct", () => {
  it("passes the words typed this turn from the window, keeping them verbatim", () => {
    const cited = citedWordsForAct(typedTurn(), {}, none, true);
    expect(cited).toEqual({
      ok: true,
      passed: {
        words: "turn my other Mac's Can take work off",
        from: "turn",
        screen: { kind: "window" },
        seq: 4,
      },
    });
  });

  it("keeps the computer the turn's words were typed on, and none for words cited from a card", () => {
    const paired = {
      ...typedTurn(),
      place: () => ({ kind: "computer" as const, id: "mini-7", name: "Mac mini" }),
    };
    expect(citedWordsForAct(paired, {}, none, true)).toMatchObject({
      ok: true,
      passed: { place: { name: "Mac mini", deviceId: "mini-7" } },
    });
    const card = {
      typedWordsFor: () => ({ ok: true as const, words: "sign in", at: 9 }),
    };
    const fromCard = citedWordsForAct(paired, { from: "card-1" }, card, true);
    expect(fromCard.ok && fromCard.passed.place).toBeUndefined();
  });

  it("marks words that came through the command and through a connected program", () => {
    expect(citedWordsForAct(typedTurn(["command"]), { from: "turn" }, none, true)).toMatchObject({
      ok: true,
      passed: { screen: { kind: "command" } },
    });
    // A turn carrying any program's message answers as that program, whatever else it carries.
    expect(
      citedWordsForAct(typedTurn([undefined, "connector:zapier"]), {}, none, true),
    ).toMatchObject({ ok: true, passed: { screen: { kind: "connector", service: "zapier" } } });
  });

  it("refuses a turn that carries only a choice, and a scheduled wake", () => {
    const choice = { canCreate: true, asked: ["Approve"], typed: false, seq: 1 };
    const refused = citedWordsForAct(choice, {}, none, true);
    expect(refused.ok).toBe(false);
    expect(!refused.ok && refused.text).toContain(WORDS_REFUSED);
    const scheduled = { canCreate: false, asked: [], typed: false, seq: 0 };
    const kept = citedWordsForAct(scheduled, { from: "some-card" }, none, true);
    expect(!kept.ok && kept.text).toContain("scheduled");
  });

  // Intent: INF-11307 - a call's words are a transcript, never the captain's own typed words.
  it("refuses the words of a call", () => {
    const call = citedWordsForAct({ ...typedTurn(), spoken: true }, {}, none, true);
    expect(call.ok).toBe(false);
    expect(!call.ok && call.text).toContain("spoken on a call");
  });

  it("refuses everything with the switch off", () => {
    const off = citedWordsForAct(typedTurn(), {}, none, false);
    expect(off.ok).toBe(false);
    expect(!off.ok && off.text).toContain("Your words act like your clicks");
  });

  it("carries the kept words of a card, with the mark of the line they were typed in", () => {
    const keeps = {
      typedWordsFor: (from: string) => ({
        ok: true as const,
        words: "remove the Mac mini",
        at: 99,
        through: "connector:zapier" as const,
        from,
      }),
    };
    const kept = citedWordsForAct(typedTurn(), { from: "card-1" }, keeps, true);
    expect(kept).toEqual({
      ok: true,
      passed: {
        words: "remove the Mac mini",
        from: "card-1",
        screen: { kind: "connector", service: "zapier" },
        at: 99,
      },
    });
  });

  it("passes on the refusal of a citation the record does not hold", () => {
    const refused = citedWordsForAct(typedTurn(), { from: "no-card" }, none, true);
    expect(refused).toEqual({ ok: false, text: `${WORDS_REFUSED} none` });
  });
});

import type { Card } from "@shared/cards";
import { CaptainOverrides, type CaptainOverridesHost } from "./captainOverrides";

/** The record behind the host: one card with a captain's reply, and one task with a tab line. */
function overridesWith(
  reply: { id: number; at: number; through?: string },
  caption?: string,
  override?: Record<string, unknown>,
) {
  const card = { id: "c1", title: "Computers", taskId: undefined } as unknown as Card;
  const host = {
    cards: {
      get: (id: string) => (id === "c1" ? card : undefined),
      stored: () => undefined,
      messages: () => [{ id: reply.id, who: "captain", at: reply.at, through: reply.through }],
    },
    captainCaption: () => caption,
  } as unknown as CaptainOverridesHost;
  return new CaptainOverrides(
    {
      tasks: {
        resolve: (ref: string) =>
          ref === "T-1"
            ? { id: "t1", key: "T-1", delivery: override ? { override } : undefined }
            : undefined,
        timeline: () => [
          {
            kind: "steered",
            actor: "captain",
            at: 7,
            text: "From the captain: stop the sync",
            data: { via: "crewmate-tab", words: { from: 18, to: 31 }, through: "command" },
          },
        ],
      },
    } as never,
    host,
  );
}

// Intent: FORK-737 part 1 - the through mark of the cited message decides where its words came from.
describe("CaptainOverrides.typedWordsFor", () => {
  it("reads the reply typed under a card with its mark", () => {
    const found = overridesWith(
      { id: 3, at: 50, through: "connector:zapier" },
      "  remove it ",
    ).typedWordsFor("c1", undefined);
    expect(found).toEqual({ ok: true, words: "remove it", at: 50, through: "connector:zapier" });
  });

  it("refuses a card the captain only clicked, whose words are a button's label", () => {
    const found = overridesWith({ id: 3, at: 50 }, undefined).typedWordsFor("c1", undefined);
    expect(found.ok).toBe(false);
    expect(!found.ok && found.text).toContain("a click on its buttons is a choice");
  });

  // Intent: the fork's rule that a call's words are a transcript, never typed words, meets upstream 0.8.20's voice mark on card replies.
  it("refuses a reply spoken on a call under a card, whose words are a transcript", () => {
    const found = overridesWith({ id: 3, at: 50, through: "voice" }, "remove it").typedWordsFor(
      "c1",
      undefined,
    );
    expect(found.ok).toBe(false);
    expect(!found.ok && found.text).toContain("spoken on a call, not typed");
  });

  it("reads the line typed in a Crewmate tab, with the command's mark", () => {
    const found = overridesWith({ id: 1, at: 1 }, "x").typedWordsFor("crewmate-tab", "T-1");
    expect(found).toEqual({ ok: true, words: "stop the sync", at: 7, through: "command" });
  });

  it("asks for the task a tab or standing citation names, and refuses an unknown one", () => {
    const overrides = overridesWith({ id: 1, at: 1 }, "x");
    expect(overrides.typedWordsFor("crewmate-tab", undefined)).toMatchObject({ ok: false });
    expect(overrides.typedWordsFor("crewmate-tab", "T-9")).toMatchObject({
      ok: false,
      text: expect.stringContaining('no task "T-9"'),
    });
    expect(overrides.typedWordsFor("no-such-card", undefined)).toMatchObject({ ok: false });
  });

  // Intent: FORK-737 part 1 finding - a standing citation answers as the screen or program that gave the words.
  describe("standing words", () => {
    const standing = { words: "turn it off", holds: [], until: "task", at: 9 };

    it("carries a program's mark kept on the override", () => {
      const found = overridesWith({ id: 1, at: 1 }, "x", {
        ...standing,
        origin: "connector:zapier",
      }).typedWordsFor("standing", "T-1");
      expect(found).toEqual({ ok: true, words: "turn it off", at: 9, through: "connector:zapier" });
    });

    it("reads a window origin as the window", () => {
      const found = overridesWith({ id: 1, at: 1 }, "x", {
        ...standing,
        origin: "window",
      }).typedWordsFor("standing", "T-1");
      expect(found).toEqual({ ok: true, words: "turn it off", at: 9 });
    });

    it("refuses words recorded without how they reached the app", () => {
      const found = overridesWith({ id: 1, at: 1 }, "x", standing).typedWordsFor("standing", "T-1");
      expect(found.ok).toBe(false);
      expect(!found.ok && found.text).toContain("without how they reached the app");
    });
  });
});

// Intent: FORK-737 part 1 finding - a message the record cannot find is unknown, never the window.
describe("citedWordsForAct with an unknown mark", () => {
  it("refuses a turn whose message the record cannot place", () => {
    const refused = citedWordsForAct(typedTurn(["unknown"]), {}, none, true);
    expect(refused.ok).toBe(false);
    expect(!refused.ok && refused.text).toContain(WORDS_REFUSED);
  });
});

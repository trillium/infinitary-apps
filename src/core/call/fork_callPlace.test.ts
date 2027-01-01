import type { Card } from "@shared/cards";
import { cardSchema } from "@shared/cards";
import { cardVersionOf } from "@shared/cardVersion";
import { describe, expect, it } from "vitest";
import { type VoiceCardHost, voiceCardAct } from "./voiceCardActs";

/**
 * FORK-2026's answer (a paired computer's call let the voice press a Secrets
 * Unlock, which ran the store's prompt on the first mate's computer): a call
 * started from a paired window leaves a Secrets decision button to the
 * first mate's computer, as a phone call does, and still presses any other
 * button.
 */

const card: Card = cardSchema.parse({
  id: "card-secrets-bring-task-staging",
  taskId: "task-1",
  title: "Bring 1 secret from Automic Vault",
  body: "<p>The store is locked.</p>",
  author: "crewmate",
  meta: "Secrets",
  priority: 1,
  status: "ready",
  createdAt: 1000,
  offerId: "offer-1",
  lifecycleId: "life-1",
  actions: [
    {
      id: "unlock",
      label: "Unlock",
      effect: { kind: "host", op: "secrets-decision", arg: "unlock" },
    },
    { id: "later", label: "Later" },
  ],
});

function host(pressed: string[]): VoiceCardHost {
  return {
    card: () => card,
    draft: () => ({ answers: [], words: "" }) as never,
    changeDraft: () => ({}) as never,
    holds: () => ({
      allowanceActions: [],
      validationDecision: false,
      stepCard: false,
      skippingReviews: [],
    }),
    press: (_card, actionId) => {
      pressed.push(actionId);
      return {};
    },
    pressNote: () => ({}),
    reply: () => ({}),
  };
}

const version = cardVersionOf(card) ?? "";

describe("a call's voice and a Secrets decision, by where the call started", () => {
  it("leaves Unlock to the first mate's computer on a paired window's call, armed or confirmed, and presses nothing", () => {
    const pressed: string[] = [];
    const refusal = {
      refused:
        '"Unlock" is left to the first mate\'s computer; the captain does it there, not from this window',
    };
    for (const confirmed of [false, true])
      expect(
        voiceCardAct(
          host(pressed),
          card.id,
          "card.press",
          { button: "Unlock", version },
          confirmed,
          false,
          true,
        ),
      ).toEqual(refusal);
    expect(pressed).toEqual([]);
  });

  it("still presses an ordinary button on a paired window's call", () => {
    const pressed: string[] = [];
    expect(
      voiceCardAct(
        host(pressed),
        card.id,
        "card.press",
        { button: "Later", version },
        false,
        false,
        true,
      ),
    ).toEqual({ pressed: "Later" });
    expect(pressed).toEqual(["later"]);
  });

  it("arms Unlock for the captain's yes on the first mate's own call", () => {
    const pressed: string[] = [];
    expect(
      voiceCardAct(host(pressed), card.id, "card.press", { button: "Unlock", version }),
    ).toEqual({ armed: { button: "unlock", label: "Unlock" } });
    expect(pressed).toEqual([]);
  });
});

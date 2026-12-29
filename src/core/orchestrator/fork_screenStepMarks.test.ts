import type { Card } from "@shared/cards";
import type { CaptainAction, RequiredAction } from "@shared/requiredActions";
import { describe, expect, it } from "vitest";
import { setup } from "../../../tests/helpers/cardServiceHarness";
import { requiredActionCard } from "./requiredActionCard";

/**
 * Intent (the approved screen-steps plan, FORK-1511): the host marks a card
 * for the captain's screen itself, from typed facts alone - a Secrets keep or
 * bring card at the first mate's computer, and a required step's own card with a
 * terminal command or a site - and every write of the card keeps the mark.
 */

const computers = {
  home: () => "MacBook",
  named: (id: string) => (id === "device-ultra" ? "ultra" : undefined),
};

const base: Card = {
  id: "card-note",
  author: "host",
  priority: 30,
  title: "A card",
  meta: "host",
  body: "<p>Words.</p>",
  actions: [],
  status: "ready",
  createdAt: 1000,
};

function stepAction(
  fields: Pick<RequiredAction, "id" | "completion"> & Partial<RequiredAction>,
): CaptainAction {
  return {
    requirements: [
      {
        source: "source-1",
        offer: "offer-1",
        action: {
          target: "A computer",
          title: "A step",
          consequence: "Work waits.",
          instructions: ["Do it."],
          criterion: "It is done.",
          prerequisites: [],
          ...fields,
        },
      },
    ],
    generation: 1,
    state: "ready",
    cardId: "card-step",
    presentedGeneration: 1,
    activatedAt: 1,
  };
}

function marked(card: Card): Card | undefined {
  const { make } = setup();
  const service = make(undefined, undefined, { screenStepComputers: computers });
  service.put(card);
  return service.get(card.id);
}

describe("the mark the host sets", () => {
  // FORK-1935: a Secrets tick is a press on Infinitary's own card, so it takes no screen lock.
  it("marks a Secrets keep card at the first mate's computer, needing no pointer or keys", () => {
    expect(marked({ ...base, id: "card-secrets-ask-task-1-vercel" })?.screenStep).toEqual({
      where: "MacBook",
      kind: "secrets",
      input: "none",
      whyOnlyYou: "Secrets are kept and moved only by you",
    });
  });

  it("marks a Secrets bring card the same way", () => {
    expect(marked({ ...base, id: "card-secrets-bring-task-1-b1" })?.screenStep?.kind).toBe(
      "secrets",
    );
  });

  // FORK-1935: the captain types the command, so the step needs pointer or keys.
  it("marks a required step's own card with a terminal command at that step's computer, the command as its address, needing pointer or keys", () => {
    const command = "security add-generic-password -a me -s heartbeat -w";
    const action = stepAction({
      id: "keychain",
      completion: { kind: "terminal" },
      whyOnlyYou: "Only you can type the key into the Keychain",
      terminal: { command, on: ["device-ultra"] },
    });
    const card = requiredActionCard("task-1", action, 10, {
      filedFrom: () => "task-1",
      computerName: (id) => computers.named(id) ?? id,
    });
    expect(card.screenStep).toEqual({
      where: "ultra",
      kind: "terminal",
      input: "pointer",
      open: command,
      whyOnlyYou: "Only you can type the key into the Keychain",
    });
    expect(marked(card)?.screenStep).toEqual(card.screenStep);
  });

  it("marks a required step's own card with a site as a step by hand in the task browser, the site as its page", () => {
    const card = requiredActionCard(
      "task-1",
      stepAction({
        id: "burst",
        completion: { kind: "manual", label: "I signed up" },
        whyOnlyYou: "Only you can create the account",
        site: "burst.shopify.com",
      }),
      10,
    );
    expect(card.screenStep).toEqual({
      where: "task browser",
      kind: "by-hand",
      input: "none",
      open: "https://burst.shopify.com",
      whyOnlyYou: "Only you can create the account",
    });
  });

  it("leaves a required step's own card unmarked when it names neither a terminal command nor a site", () => {
    const card = requiredActionCard(
      "task-1",
      stepAction({
        id: "ask",
        completion: { kind: "manual", label: "Done" },
        whyOnlyYou: "Only you know the answer",
      }),
      10,
    );
    expect(card.screenStep).toBeUndefined();
  });

  it("leaves a merge card that only declares a later terminal step unmarked", () => {
    const declared = stepAction({
      id: "keychain",
      completion: { kind: "terminal" },
      terminal: { command: "echo hi", on: ["device-ultra"] },
    }).requirements[0]?.action;
    expect(
      marked({ ...base, requiredActions: declared ? [declared] : [] })?.screenStep,
    ).toBeUndefined();
  });

  it("leaves a card those facts do not reach unmarked, and keeps a declared step on it", () => {
    expect(marked(base)?.screenStep).toBeUndefined();
    const declared = { where: "phone", kind: "look" as const, whyOnlyYou: "Look at the phone" };
    expect(marked({ ...base, screenStep: declared })?.screenStep).toEqual(declared);
  });
});

import type { Card } from "@shared/cards";
import { describe, expect, it } from "vitest";
import { setup } from "../../../tests/helpers/cardServiceHarness";

/**
 * Intent (the approved screen-steps plan, FORK-1511): the host marks a card
 * for the captain's screen itself, from typed facts alone - a Secrets keep or
 * bring card at the first mate's computer, and a required step with a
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

function marked(card: Card): Card | undefined {
  const { make } = setup();
  const service = make(undefined, undefined, { screenStepComputers: computers });
  service.put(card);
  return service.get(card.id);
}

describe("the mark the host sets", () => {
  it("marks a Secrets keep card at the first mate's computer", () => {
    expect(marked({ ...base, id: "card-secrets-ask-task-1-vercel" })?.screenStep).toEqual({
      where: "MacBook",
      kind: "secrets",
      whyOnlyYou: "Secrets are kept and moved only by you, on this computer",
    });
  });

  it("marks a Secrets bring card the same way", () => {
    expect(marked({ ...base, id: "card-secrets-bring-task-1-b1" })?.screenStep?.kind).toBe(
      "secrets",
    );
  });

  it("marks a required step with a terminal command at that step's computer, the command as its address", () => {
    const command = "security add-generic-password -a me -s heartbeat -w";
    const card = marked({
      ...base,
      requiredActions: [
        {
          id: "keychain",
          target: "Keychain",
          title: "Add the heartbeat key",
          consequence: "The heartbeat row can sign.",
          whyOnlyYou: "Only you can type the key into the Keychain",
          instructions: ["Run the command."],
          criterion: "The key is in the Keychain.",
          prerequisites: [],
          completion: { kind: "terminal" },
          terminal: { command, on: ["device-ultra"] },
        },
      ],
    });
    expect(card?.screenStep).toEqual({
      where: "ultra",
      kind: "terminal",
      open: command,
      whyOnlyYou: "Only you can type the key into the Keychain",
    });
  });

  it("marks a required step with a site as a step by hand in the task browser, the site as its page", () => {
    const card = marked({
      ...base,
      requiredActions: [
        {
          id: "burst",
          target: "Burst",
          title: "Sign up at Burst",
          consequence: "The shop can send mail.",
          whyOnlyYou: "Only you can create the account",
          instructions: ["Sign up."],
          criterion: "The account exists.",
          prerequisites: [],
          completion: { kind: "manual", label: "I signed up" },
          site: "burst.shopify.com",
        },
      ],
    });
    expect(card?.screenStep).toEqual({
      where: "task browser",
      kind: "by-hand",
      open: "https://burst.shopify.com",
      whyOnlyYou: "Only you can create the account",
    });
  });

  it("leaves a card those facts do not reach unmarked, and keeps a declared step on it", () => {
    expect(marked(base)?.screenStep).toBeUndefined();
    const declared = { where: "phone", kind: "look" as const, whyOnlyYou: "Look at the phone" };
    expect(marked({ ...base, screenStep: declared })?.screenStep).toEqual(declared);
  });
});

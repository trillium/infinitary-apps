import { readFileSync } from "node:fs";
import { join } from "node:path";
import { HomeOutOfReachError } from "@core/devices/homeLink";
import type { Card } from "@shared/cards";
import * as m from "@shared/i18n/messages.generated";
import { describe, expect, it } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { ListenHome } from "./home";
import { Summaries } from "./summaries";

// The captain answers a card in Infinitary Listen by voice (docs/listen.md,
// "Answering by voice"), and the press goes to the first mate as the
// window's own footer click. The journey sends one; these are the presses
// Listen keeps from the first mate. Data: INF-16's accepted-plan card as the
// first mate kept it, its question marked required as a card may mark it.

const PLAN = JSON.parse(readFileSync("tests/fixtures/accepted-plan/inf64.json", "utf8")) as {
  title: string;
  body: string;
  actions: Card["actions"];
};

const BASE = {
  author: "crewmate",
  meta: "crewmate",
  status: "ready",
  priority: 30,
  createdAt: 1_797_000_000_000,
} as const;

/** A home whose first mate keeps every channel it was asked on, and answers each as `answer` does. */
function home(cards: Card[], answer: () => Promise<unknown> = () => Promise.resolve({})) {
  const asked: string[] = [];
  const listen = new ListenHome(
    (channel) => {
      asked.push(channel);
      return answer();
    },
    new Summaries(join(scratchDir("listen-kept-"), "summaries.json"), undefined),
    () => "en",
  );
  expect(listen.take(cards)).toBe(true);
  return { asked, listen };
}

describe("ListenHome.act", () => {
  it("refuses a button that opens a window screen, and asks the first mate nothing", async () => {
    const card = {
      ...BASE,
      id: "card-sign-in",
      title: "Claude needs you to sign in again",
      body: "<p>Your Claude account's sign-in ran out, so the crew waits.</p>",
      actions: [
        {
          id: "open-accounts",
          label: "Open Settings",
          default: true,
          effect: { kind: "open", target: "settings" },
        },
        { id: "later", label: "Not now" },
      ],
    } as Card;
    const { asked, listen } = home([card]);
    expect(
      await listen.act({ cardId: card.id, version: {}, buttonId: "open-accounts", answers: [] }),
    ).toEqual({ refusal: m.listenSaysWindowOnly({ label: "Open Settings" }) });
    expect(asked).toEqual([]);
  });

  it("refuses a button whose work happens in a page the window opens, and asks the first mate nothing", async () => {
    const card = {
      ...BASE,
      id: "card-restore",
      title: "Your Claude account needs restoring",
      body: "<p>The saved account can be restored from Subscriptions.</p>",
      actions: [
        {
          id: "restore",
          label: "Restore account",
          default: true,
          effect: { kind: "host", op: "restore-account" },
        },
        { id: "later", label: "Not now" },
      ],
    } as Card;
    const { asked, listen } = home([card]);
    expect(
      await listen.act({ cardId: card.id, version: {}, buttonId: "restore", answers: [] }),
    ).toEqual({ refusal: m.listenSaysWindowOnly({ label: "Restore account" }) });
    expect(asked).toEqual([]);
  });

  it("presses a consent button after its spoken yes, as the first mate does on the captain's words", async () => {
    // The captain's ruling on FORK-1013's review: Listen may press consent buttons.
    const card = {
      ...BASE,
      id: "card-cost",
      title: "A run needs your yes to spend",
      body: "<p>The next run costs about two dollars.</p>",
      actions: [
        {
          id: "allow",
          label: "Allow the cost",
          default: true,
          effect: { kind: "host", op: "allow-cost" },
        },
        { id: "later", label: "Not now" },
      ],
    } as Card;
    const { asked, listen } = home([card]);
    await listen.act({ cardId: card.id, version: {}, buttonId: "allow", answers: [] });
    expect(asked).toEqual(["inf:cards:act"]);
  });

  it("holds the suggested button while a required question has no answer", async () => {
    const card = {
      ...BASE,
      id: "card-plan",
      title: PLAN.title,
      body: PLAN.body.replace('name="phonecode"', 'name="phonecode" required'),
      actions: PLAN.actions,
    } as Card;
    const { asked, listen } = home([card]);
    expect(
      await listen.act({ cardId: card.id, version: {}, buttonId: "start-next", answers: [] }),
    ).toEqual({ refusal: m.listenSaysFirstAnswer() });
    expect(asked).toEqual([]);
  });

  it("answers a press the first mate could not take in the error's own words", async () => {
    // FORK-580's review: an error, unlike a refusal, left the spoken exchange
    // waiting on its press, and every word after it was dropped.
    const card = {
      ...BASE,
      id: "card-plan",
      title: PLAN.title,
      body: PLAN.body,
      actions: PLAN.actions,
    } as Card;
    const out = new HomeOutOfReachError();
    const { asked, listen } = home([card], () => Promise.reject(out));
    expect(
      await listen.act({ cardId: card.id, version: {}, buttonId: "abandon", answers: [] }),
    ).toEqual({ refusal: out.message });
    expect(asked).toEqual(["inf:cards:act"]);
  });
});

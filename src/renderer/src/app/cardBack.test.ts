import type { PastCard } from "@shared/cards";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { canGoBack, followUsedCards, forgetUsedCards, goBackToCard } from "./cardBack";
import { homeCardsOf } from "./predictedCards";
import { conversationShown, stackEntry, stackOf } from "./stack";
import { useShellStore } from "./store";
import { card, DECIDE, resetShell, throughDoor } from "./storeTestKit";

// The captain, 2026-12-23: "I need a command to go to the card that I just interacted with.
// Something like card back or something". Used means pressed, filled in, replied under or opened.

const NAMES = ["launch", "budget", "signin", "footer"] as const;
const open = (id: string) =>
  card({ id, status: "ready", title: `The ${id} card`, actions: DECIDE, body: "<p>Choose.</p>" });

const state = () => useShellStore.getState();
const shown = () => stackEntry(state())?.id;
const page = (id: string) =>
  useShellStore.setState({ cardIndex: stackOf(state()).findIndex((entry) => entry.id === id) });
const back = () => goBackToCard(useShellStore);

/** The first mate's computer as these steps reach it: closed cards, and each request made of it. */
function owner() {
  const closed = new Set<string>();
  const answers: (() => void)[] = [];
  const cards = {
    act: vi.fn(
      (cardId: string) =>
        new Promise<{ refusal?: string }>((resolve) =>
          answers.push(() => {
            closed.add(cardId);
            resolve({});
          }),
        ),
    ),
    past: vi.fn(async (cardId: string) =>
      closed.has(cardId) ? ({ ...open(cardId), endedAt: 1 } as unknown as PastCard) : null,
    ),
    minimize: vi.fn(async (cardId: string, minimized: boolean) => {
      state().applyCards(
        homeCardsOf(state()).map((held) => {
          if (held.id !== cardId) return held;
          const { minimized: _was, ...rest } = held;
          return minimized ? { ...rest, minimized: true as const } : rest;
        }),
      );
    }),
    list: vi.fn(async () => homeCardsOf(state())),
    reply: vi.fn(async (cardId: string) => ({ cardId, messages: [] })),
  };
  vi.stubGlobal("window", { infinitary: throughDoor({ cards }) });
  return { closed, cards, answer: () => answers.shift()?.() };
}

let stop: () => void;
beforeEach(() => {
  forgetUsedCards();
  stop = followUsedCards(useShellStore.subscribe);
  state().applyCards(NAMES.map(open));
});
afterEach(() => {
  stop();
  forgetUsedCards();
  vi.unstubAllGlobals();
  resetShell();
});

describe("going back to the last card used", () => {
  it("waits for a choice still being sent, then shows its card read-only over the card that was up", async () => {
    const home = owner();
    page("launch");
    void state().actOnCard("launch", "go");
    await vi.waitFor(() => expect(home.cards.act).toHaveBeenCalled());
    expect(shown()).toBe("budget");

    const went = back();
    await Promise.resolve();
    expect(shown()).toBe("budget");
    home.answer();
    await went;
    expect(shown()).toBe("past:launch");

    state().closePastCard("launch");
    expect(shown()).toBe("budget");
  });

  it("stays put when the captain moved to another card while the choice was being sent", async () => {
    const home = owner();
    page("launch");
    void state().actOnCard("launch", "go");
    await vi.waitFor(() => expect(home.cards.act).toHaveBeenCalled());
    const went = back();
    page("footer");
    home.answer();
    await went;
    expect(shown()).toBe("footer");
  });

  it("goes one card earlier each time, and never to a card only paged past", async () => {
    owner();
    page("launch");
    state().setReplyDraft("launch", "Friday works");
    state().focusCard("signin");
    page("budget");
    page("footer");

    await back();
    expect(shown()).toBe("signin");
    await back();
    expect(shown()).toBe("launch");
    expect(canGoBack(state())).toBe(false);
    await back();
    expect(shown()).toBe("launch");
  });

  it("starts from the newest again once the captain uses a card", async () => {
    owner();
    state().focusCard("launch");
    state().focusCard("signin");
    page("footer");
    await back();
    await back();
    expect(shown()).toBe("launch");
    state().setReplyDraft("launch", "Use the work account");
    page("budget");
    await back();
    expect(shown()).toBe("launch");

    // The step stood on this card, yet once another is used, paging to it is no step.
    page("signin");
    state().setReplyDraft("signin", "Try it again");
    page("launch");
    await back();
    expect(shown()).toBe("signin");
  });

  // docs/keyboard.md, "Going back to a card": using a card, one gone back to included, makes it the newest.
  it("counts the card a step stood on as used once the captain opens it themselves", async () => {
    owner();
    state().focusCard("launch");
    state().focusCard("signin");
    page("footer");
    await back();
    await back();
    expect(shown()).toBe("launch");

    page("budget");
    state().focusCard("launch");
    expect(canGoBack(state())).toBe(true);
    page("footer");
    await back();
    expect(shown()).toBe("launch");
    await back();
    expect(shown()).toBe("signin");
  });

  // The same page: a card only paged past is never used, and with the views side by side ⌥⌘→
  // moves the keyboard to the card that merely shows in its column.
  it("takes the keyboard moving to the card's column as no use of the card showing there", async () => {
    owner();
    useShellStore.setState({ viewBand: 2 });
    state().focusCard("launch");
    page("budget");
    expect(state().focusColumn("stack")).toBe(true);
    page("footer");
    await back();
    expect(shown()).toBe("launch");
  });

  it("counts an answer picked on the shown card, and not the form read again as the card is drawn", async () => {
    owner();
    const reading = (values: string[], picked: number) => ({
      answered: picked,
      of: 1,
      changed: picked,
      picked,
      answers: [{ name: "day", values, changed: picked > 0 }],
    });
    page("launch");
    state().setCardAnswers("launch", reading([], 0));
    expect(canGoBack({ ...state(), view: "settings" })).toBe(false);
    state().setCardAnswers("launch", reading(["friday"], 1));
    page("budget");
    await back();
    expect(shown()).toBe("launch");
  });

  it("brings back a card just put aside", async () => {
    const home = owner();
    page("launch");
    await state().minimizeCard("launch");
    expect(shown()).toBe("budget");
    await back();
    await vi.waitFor(() => expect(shown()).toBe("launch"));
    expect(home.cards.minimize).toHaveBeenLastCalledWith("launch", false);
  });

  it("goes one card earlier from a card it brought back to the stack", async () => {
    owner();
    state().focusCard("budget");
    page("launch");
    await state().minimizeCard("launch");
    state().focusCard("signin");
    page("footer");
    await back();
    await back();
    await vi.waitFor(() => expect(shown()).toBe("launch"));
    await back();
    expect(shown()).toBe("budget");
  });

  it("takes putting every card aside as no use of any one of them", () => {
    owner();
    state().putEveryCardAside();
    expect(canGoBack(state())).toBe(false);
  });

  it("passes over a card the first mate's computer no longer has", async () => {
    owner();
    state().focusCard("launch");
    state().focusCard("signin");
    page("footer");
    state().applyCards(state().cards.filter((c) => c.id !== "signin"));
    await back();
    expect(shown()).toBe("launch");
  });

  it("steps from one closed card to the next in front of the conversation they came up over", async () => {
    const home = owner();
    state().focusCard("launch");
    state().focusCard("signin");
    for (const id of ["launch", "signin"]) home.closed.add(id);
    state().applyCards(state().cards.filter((c) => !home.closed.has(c.id)));
    state().openConversation();

    await back();
    expect(shown()).toBe("past:signin");
    await back();
    expect(shown()).toBe("past:launch");
    expect(conversationShown(state())).toBe(false);
    expect(stackOf(state()).filter((entry) => entry.pastCardId)).toHaveLength(1);
    state().closePastCard("launch");
    expect(conversationShown(state())).toBe(true);
  });

  it("leaves Settings for the card, as Go to a card does", async () => {
    owner();
    state().focusCard("launch");
    state().setView("settings");
    await back();
    expect(state().view).toBe("home");
    expect(shown()).toBe("launch");
  });
});

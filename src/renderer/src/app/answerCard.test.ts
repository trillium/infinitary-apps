import type { ConversationRound, StripPage } from "@shared/conversation";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { answerCard, followAnswerCards } from "./answerCard";
import { CONVERSATION_ENTRY_ID, shownEntry, stackEntry, stackOf } from "./stack";
import { columnsOnScreen } from "./stage/viewColumns";
import { useShellStore } from "./store";
import { card, DECIDE, resetShell } from "./storeTestKit";

/**
 * Intent: the captain's ask, "the default interaction when I talk to you in
 * the UI is to be that we bring up the conversation view with you ...
 * unless you are yourself gonna route me to another card". A message sent
 * from the main box brings the conversation up; once the first mate's turn
 * ends, a card that turn showed comes in front of it, once, and the message
 * box keeps the keyboard. Fixture: the conversation page the core reads for
 * a message the first mate answered with a card, and one it answered in
 * words, as the strip reads them. Failure: the card comes forward before the
 * turn ends, or never when it lands after the reply line, a card the turn
 * did not act on comes forward, the card takes the keyboard, or it comes
 * forward again later.
 */

const SENT_AT = Date.UTC(2026, 11, 17, 23, 30);
const plan = card({
  id: "card-plan",
  status: "ready",
  title: "Plan for the backlog chart",
  actions: DECIDE,
});
const quota = card({ id: "card-quota", status: "ready", title: "Quota" });

const askedForPlan = (reply: { text: string } | null): ConversationRound => ({
  id: "a:0000000000000000042",
  at: SENT_AT,
  kind: "message",
  you: "can a panel track my backlog?",
  reply,
  ...(reply
    ? {
        cards: [
          // A card the turn closed is no longer on the stack.
          { id: "card-old-plan", title: "Earlier plan", presentation: "decision" as const },
          { id: plan.id, title: plan.title, presentation: "decision" as const },
        ],
      }
    : {}),
});
const askedEarlier: ConversationRound = {
  id: "a:0000000000000000041",
  at: SENT_AT - 60_000,
  kind: "message",
  you: "how is quota looking?",
  reply: { text: "Codex has 62% of the weekly window left." },
  cards: [{ id: quota.id, title: quota.title, presentation: "note" }],
};
const page = (...rounds: ConversationRound[]): StripPage => ({ rounds, seq: 1 });

describe("the card a sent message's answer brings in front", () => {
  it("waits for the turn's reply, then names the first card it acted on that is on the stack", () => {
    const stack = [quota, plan];
    expect(answerCard(SENT_AT, null, stack)).toBeUndefined();
    expect(answerCard(SENT_AT, page(askedEarlier), stack)).toBeUndefined();
    expect(answerCard(SENT_AT, page(askedForPlan(null), askedEarlier), stack)).toBeUndefined();
    const answered = page(askedForPlan({ text: "I started a plan for it." }), askedEarlier);
    expect(answerCard(SENT_AT, answered, stack)).toBe("card-plan");
    // The earlier message's card is not this message's answer: the plan
    // card is awaited, as it can reach the stack after the reply line.
    expect(answerCard(SENT_AT, answered, [quota])).toBeUndefined();
    const inWords: ConversationRound = {
      id: "a:0000000000000000043",
      at: SENT_AT + 1,
      kind: "message",
      you: "thanks, what else is waiting on me?",
      reply: { text: "Nothing else is waiting on you." },
    };
    expect(answerCard(SENT_AT + 1, page(inWords, askedEarlier), stack)).toBeNull();
  });
});

describe("a sent message's answer card in the window", () => {
  const state = () => useShellStore.getState();
  let stop = () => {};
  beforeEach(() => {
    resetShell();
    useShellStore.setState({ cards: [quota], records: [], cardIndex: 0, cardsSeeded: true });
    stop = followAnswerCards(state, useShellStore.setState, useShellStore.subscribe);
  });
  afterEach(() => {
    stop();
    resetShell();
  });

  it("comes in front of the conversation once the turn ends, leaving the keyboard, and once only", () => {
    const keyboard = state().cardFocusRequest;
    state().showSentMessage(SENT_AT);
    expect(shownEntry(state())?.id).toBe(CONVERSATION_ENTRY_ID);
    // The turn shows its card while it works; the conversation stays in front.
    state().applyCards([quota, plan]);
    useShellStore.setState({ stripPage: page(askedForPlan(null), askedEarlier) });
    expect(shownEntry(state())?.id).toBe(CONVERSATION_ENTRY_ID);
    useShellStore.setState({
      stripPage: page(askedForPlan({ text: "I started a plan for it." }), askedEarlier),
    });
    expect(shownEntry(state())?.id).toBe("card-plan");
    expect(state().cardFocusRequest).toBe(keyboard);
    // Esc on it brings the conversation back, which stays.
    state().returnToConversation();
    expect(shownEntry(state())?.id).toBe(CONVERSATION_ENTRY_ID);
    useShellStore.setState({
      stripPage: page(askedForPlan({ text: "I started a plan for it." }), askedEarlier),
    });
    expect(shownEntry(state())?.id).toBe(CONVERSATION_ENTRY_ID);
  });

  // As the window met it: the reply line came before the card the turn
  // showed had reached the stack.
  it("comes in front once its card reaches the stack after the reply line", () => {
    state().showSentMessage(SENT_AT);
    useShellStore.setState({
      stripPage: page(askedForPlan({ text: "I started a plan for it." }), askedEarlier),
    });
    expect(shownEntry(state())?.id).toBe(CONVERSATION_ENTRY_ID);
    state().applyCards([quota, plan]);
    expect(shownEntry(state())?.id).toBe("card-plan");
  });

  it("leaves the conversation up for an answer in words, and the card under it shows again on close", () => {
    state().showSentMessage(SENT_AT);
    useShellStore.setState({
      stripPage: page(
        {
          id: "a:0000000000000000042",
          at: SENT_AT,
          kind: "message",
          you: "thanks, what else is waiting on me?",
          reply: { text: "Nothing else is waiting on you." },
        },
        askedEarlier,
      ),
    });
    expect(shownEntry(state())?.id).toBe(CONVERSATION_ENTRY_ID);
    expect(state().conversation).toEqual({ sent: true, brought: true });
    state().closeConversation();
    expect(shownEntry(state())?.id).toBe("card-quota");
  });

  it("stays behind what the captain chose while the turn worked", () => {
    state().showSentMessage(SENT_AT);
    state().applyCards([quota, plan]);
    // A tile the captain pressed opened its card in front of the conversation.
    state().openCardFromConversation("card-quota");
    useShellStore.setState({
      stripPage: page(askedForPlan({ text: "I started a plan for it." }), askedEarlier),
    });
    expect(shownEntry(state())?.id).toBe("card-quota");

    state().showSentMessage(SENT_AT + 1);
    state().closeConversation();
    useShellStore.setState({
      stripPage: page(
        { ...askedForPlan({ text: "I started a plan for it." }), at: SENT_AT + 1 },
        askedEarlier,
      ),
    });
    expect(state().conversation).toBeNull();
    expect(shownEntry(state())?.id).toBe("card-quota");

    // Three columns, where a task's record the captain brought forward
    // shows beside the conversation still on screen.
    useShellStore.setState({ viewBand: 3, conversation: null });
    state().showSentMessage(SENT_AT + 2);
    state().openRecord("t1");
    const chosen = stackEntry(state())?.id;
    expect(state().conversation?.opened).toBe(chosen);
    useShellStore.setState({
      stripPage: page(
        { ...askedForPlan({ text: "I started a plan for it." }), at: SENT_AT + 2 },
        askedEarlier,
      ),
    });
    expect(stackEntry(state())?.id).toBe(chosen);
    expect(state().conversation?.opened).toBe(chosen);
  });

  // Docs/renderer.md, "Side-by-side views": the conversation stands in a column of its own.
  it("side by side, the message joins the conversation's column or takes the list's, the keyboard staying", () => {
    const columns = () =>
      columnsOnScreen({
        band: state().viewBand,
        count: stackOf(state()).length,
        conversation: state().conversation != null,
      });
    useShellStore.setState({ cards: [quota, plan], viewBand: 2 });
    const at = { columnFocus: state().columnFocus, cardFocusRequest: state().cardFocusRequest };
    expect(columns()).toEqual(["list", "stack"]);
    state().showSentMessage(SENT_AT);
    expect(columns()).toEqual(["stack", "conversation"]);
    expect(state().conversation).toEqual({ sent: true, brought: true, answering: SENT_AT });

    // Three columns: the conversation already stands; its entry starts at the newest round.
    useShellStore.setState({ viewBand: 3, conversation: { view: "cards" } });
    const moves = state().viewMove.seq;
    state().showSentMessage(SENT_AT);
    expect(columns()).toEqual(["list", "stack", "conversation"]);
    expect(state().conversation).toEqual({ sent: true, answering: SENT_AT });
    expect(state().viewMove.seq).toBe(moves);
    useShellStore.setState({
      stripPage: page(askedForPlan({ text: "I started a plan for it." }), askedEarlier),
    });
    // The answer shows in the card's column, the conversation beside it.
    expect(stackEntry(state())?.id).toBe("card-plan");
    expect(columns()).toEqual(["list", "stack", "conversation"]);
    expect({
      columnFocus: state().columnFocus,
      cardFocusRequest: state().cardFocusRequest,
    }).toEqual(at);
  });
});

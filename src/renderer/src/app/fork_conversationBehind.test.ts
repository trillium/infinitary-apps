import { afterEach, describe, expect, it, vi } from "vitest";
import { centerView, shownEntry } from "./stack";
import { useShellStore } from "./store";
import { card, resetShell, settle } from "./storeTestKit";

/**
 * Intent: FORK-2214, and the captain's ask that a message brings the
 * conversation up "unless you are yourself gonna route me to another card"
 * (docs/composer.md, "The conversation"). The turn can show something before
 * the core's answer to the send reaches the window. Fixture: a message sent
 * through the main box whose answer comes after the event the core sends for
 * what the first mate showed. Failure: the conversation covers what was shown,
 * Esc on it loses the conversation, or a message that showed nothing opens none.
 */
describe("something shown while a message is on its way", () => {
  const state = () => useShellStore.getState();
  const quota = card({ id: "card-quota", status: "ready", title: "Quota" });
  const plan = card({ id: "card-plan", status: "ready", title: "Plan" });
  afterEach(() => {
    vi.unstubAllGlobals();
    resetShell();
  });

  /** Sends a message whose answer comes only after `meanwhile`. */
  const sendThen = async (meanwhile: () => void) => {
    const send = async () => {
      meanwhile();
      return { ok: true as const };
    };
    const lastTurn = async () => ({
      askId: "ask-7",
      sentAt: Date.UTC(2026, 11, 17, 23, 30),
      you: "what is new in this version?",
      reply: null,
      previous: null,
    });
    vi.stubGlobal("window", { infinitary: { conversation: { send, lastTurn } } });
    state().setInputText("what is new in this version?");
    state().submit();
    await vi.waitFor(() => expect(state().lastSent?.askId).toBe("ask-7"));
    await settle();
  };

  it.each([
    ["a closed card over an open one", [quota], "past_card_shown", "past:note"],
    ["a closed card on an empty stage", [], "past_card_shown", "past:note"],
    ["a task's record over an open card", [quota], "task_record_shown", "record:task-1"],
  ] as const)("keeps %s in front of the conversation", async (_, cards, type, front) => {
    useShellStore.setState({ cards: [...cards], cardsSeeded: true });
    await sendThen(() =>
      state().applyEvent(
        type === "past_card_shown" ? { type, cardId: "note" } : { type, taskId: "task-1" },
      ),
    );
    expect(shownEntry(state())?.id).toBe(front);
    state().closeRecord();
    expect(centerView(state())).toBe("conversation");
    expect(state().conversation).toMatchObject({ sent: true, brought: true });
  });

  it("keeps an open card in front with no conversation, as a card pointed at closes it", async () => {
    useShellStore.setState({ cards: [quota, plan], cardsSeeded: true });
    await sendThen(() => state().applyEvent({ type: "open_card_shown", cardId: "card-plan" }));
    expect(shownEntry(state())?.id).toBe("card-plan");
    expect(state().conversation).toBeNull();
  });

  it("keeps a closed card in front of a conversation opened by hand, which stays the captain's own", async () => {
    useShellStore.setState({ cards: [quota], cardsSeeded: true });
    state().openConversation();
    await sendThen(() => state().applyEvent({ type: "past_card_shown", cardId: "note" }));
    expect(shownEntry(state())?.id).toBe("past:note");
    state().closeRecord();
    expect(centerView(state())).toBe("conversation");
    expect(state().conversation?.brought).toBeUndefined();
  });

  it("still opens the conversation when the shown card only left, to a record already open", async () => {
    useShellStore.setState({
      cards: [quota],
      records: [{ taskId: "task-1" }],
      cardIndex: 1,
      cardsSeeded: true,
    });
    expect(shownEntry(state())?.id).toBe("card-quota");
    await sendThen(() => state().applyCards([]));
    expect(centerView(state())).toBe("conversation");
  });
});

import { afterEach, describe, expect, it } from "vitest";
import { stackEmptied, stackOf } from "./stack";
import { useShellStore } from "./store";
import { card, DECIDE, resetShell } from "./storeTestKit";

// FORK-593: a choice leaves at once and its card comes back if it is not taken, so the card
// overlay, which leaves when its stack empties, waits for a last choice's answer.
describe("the card overlay's empty stack", () => {
  afterEach(resetShell);
  const last = card({ id: "last", status: "ready", actions: DECIDE, body: "Choose." });
  const state = () => useShellStore.getState();

  it("leaves once the last card's choice is taken, and not while it is on its way", () => {
    state().applyCards([last]);
    const up = state();
    const intent = state().leaveForChoice("last", "choose");
    if (!intent) throw new Error("The last card was not drawn.");
    const sent = state();
    expect(stackOf(sent)).toEqual([]);
    expect(stackEmptied(sent, up)).toBe(false);
    state().settleChoice(intent, true);
    expect(stackEmptied(state(), sent)).toBe(true);
  });

  it("stays when the last card's choice is refused, which draws the card again", () => {
    state().applyCards([last]);
    const intent = state().leaveForChoice("last", "choose");
    if (!intent) throw new Error("The last card was not drawn.");
    // The overlay reads every write the store makes, so none on the way back may read as empty.
    const emptied: boolean[] = [];
    const stop = useShellStore.subscribe((now, before) => emptied.push(stackEmptied(now, before)));
    state().settleChoice(intent, false);
    stop();
    expect(stackOf(state()).map((entry) => entry.id)).toEqual(["last"]);
    expect(emptied.length).toBeGreaterThan(0);
    expect(emptied).not.toContain(true);
  });

  it("leaves at once when the last card leaves with no choice on its way", () => {
    state().applyCards([last]);
    const up = state();
    state().applyCards([]);
    expect(stackEmptied(state(), up)).toBe(true);
  });
});

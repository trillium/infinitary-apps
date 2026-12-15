import { WINDOW_RUN_WORDS } from "@shared/windowRun";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { lendCardStage } from "./cardStage";
import { answerWindowRun } from "./shellCommands";
import { useShellStore } from "./store";
import { card, DECIDE, resetShell } from "./storeTestKit";

/**
 * A connected program presses a card's button through the core, so the window only says which
 * button a press would use (a dry `window run`, window-run-screens.md): a decision's action, a
 * note's own Done on the stack or in the list, and nothing for a saved answer's Done or for a
 * command that is no press.
 */
class FakeElement {
  isConnected = true;
  constructor(readonly dataset: Record<string, string>) {}
  matches() {
    return false;
  }
  closest() {
    return null;
  }
  getClientRects() {
    return [{}];
  }
}

let parts: { when: (selector: string) => boolean; part: FakeElement }[] = [];

let lent: () => void = () => {};
beforeEach(() => {
  resetShell();
  parts = [];
  vi.stubGlobal("HTMLElement", FakeElement);
  vi.stubGlobal("window", { infinitary: { trail: { kept: false } } });
  vi.stubGlobal("CSS", { escape: (word: string) => word });
  vi.stubGlobal("getComputedStyle", () => ({ visibility: "visible" }));
  vi.stubGlobal("document", {
    querySelectorAll: () => [],
    querySelector: (selector: string) => parts.find((one) => one.when(selector))?.part ?? null,
  });
  lent = lendCardStage(() => ({
    shownId: "c1",
    visibleId: "c1",
    page: () => {},
    showNew: () => {},
    close: () => {},
    maximized: false,
    toggleSize: () => {},
  }));
  useShellStore.setState({
    readyCardId: "c1",
    view: "home",
    cards: [card({ id: "c1", status: "ready", actions: DECIDE })],
  });
});
afterEach(() => {
  lent();
  vi.unstubAllGlobals();
  resetShell();
});

const dry = (command: string) => answerWindowRun({ kind: "run", command, dry: true });

describe("which button a dry window run says it would press", () => {
  it("names a decision's action by its id", async () => {
    parts.push({
      when: (s) => s.includes("data-card-actions") || s.includes("data-card-action"),
      part: new FakeElement({ cardActionId: "go" }),
    });
    expect(await dry("cards.choice-1")).toMatchObject({
      ran: false,
      press: { card: "c1", action: "go" },
    });
  });

  it.each([
    ["on the stack", "data-stage-entry"],
    ["in the resting list", "data-card-list-resting"],
  ])("names a note's Done %s with no action", async (_where, region) => {
    parts.push({
      when: (s) => s.includes(region) && s.includes("data-answer-done-control"),
      part: new FakeElement({ noteDone: "" }),
    });
    const answer = await dry("cards.done");
    expect(answer).toMatchObject({ press: { card: "c1" } });
    expect(answer).not.toHaveProperty("press.action");
  });

  it("refuses a saved answer's Done, which is no note's", async () => {
    parts.push({
      when: (s) => s.includes("data-answer-done-control"),
      part: new FakeElement({}),
    });
    expect(await dry("cards.done")).toEqual({
      ran: false,
      message: WINDOW_RUN_WORDS.notRun("cards.done"),
    });
  });

  it("presses nothing for a command that is no press", async () => {
    expect(await dry("cards.next")).toEqual({
      ran: false,
      message: WINDOW_RUN_WORDS.notAPress("cards.next"),
    });
  });
});

import * as m from "@shared/i18n/messages.generated";
import { WINDOW_RUN_WORDS } from "@shared/windowRun";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { answerWindowRun } from "./shellCommands";
import { resetShell } from "./storeTestKit";

/**
 * docs/keyboard.md, "From outside the window": a message command asked from outside runs only
 * while a message field has the caret, by pressing its own key there, and is refused otherwise.
 */
class FakeTextArea {
  pressed: { key: string; ctrlKey: boolean; metaKey: boolean }[] = [];
  constructor(readonly dataset: Record<string, string>) {}
  dispatchEvent(event: { key: string; ctrlKey: boolean; metaKey: boolean }) {
    this.pressed.push({ key: event.key, ctrlKey: event.ctrlKey, metaKey: event.metaKey });
    return true;
  }
}

class FakeKeyboardEvent {
  readonly key: string;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  constructor(_type: string, init: { key: string; ctrlKey?: boolean; metaKey?: boolean }) {
    this.key = init.key;
    this.ctrlKey = init.ctrlKey === true;
    this.metaKey = init.metaKey === true;
  }
}

let focused: FakeTextArea | null = null;

beforeEach(() => {
  resetShell();
  focused = null;
  vi.stubGlobal("HTMLTextAreaElement", FakeTextArea);
  vi.stubGlobal("KeyboardEvent", FakeKeyboardEvent);
  vi.stubGlobal("document", {
    get activeElement() {
      return focused;
    },
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  resetShell();
});

const run = (command: string) => answerWindowRun({ kind: "run", command });

describe("a message command asked from outside the window", () => {
  it("presses its own key in the message field that has the caret", async () => {
    focused = new FakeTextArea({ messageField: "reply" });
    expect(await run("message.delete-word-before")).toEqual({
      ran: true,
      message: WINDOW_RUN_WORDS.ran,
    });
    expect(focused.pressed).toEqual([{ key: "w", ctrlKey: true, metaKey: false }]);
  });

  it("is refused, and presses nothing, while no message field has the caret", async () => {
    const elsewhere = new FakeTextArea({});
    focused = elsewhere;
    expect(await run("message.delete-word-before")).toEqual({
      ran: false,
      message: m.refuseNoMessageFieldFocused(),
    });
    expect(elsewhere.pressed).toEqual([]);
  });

  it("is refused in another message field when its scope is the main message", async () => {
    focused = new FakeTextArea({ messageField: "reply" });
    expect(await run("message.recall")).toEqual({
      ran: false,
      message: m.refuseNoMessageFieldFocused(),
    });
    expect(focused.pressed).toEqual([]);
  });
});

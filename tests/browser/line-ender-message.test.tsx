import { expect, test, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { freshHome, subscribed } from "./freshHome";
import { messageBox, messageBoxLocator, pasteText } from "./prompt";
import { openSize, openWindow } from "./window";

/**
 * Line enders in the first mate's message box (docs/composer.md, "Line
 * enders"). The captain's ask: words such as bravely, gravely and beverly,
 * on by default, auto submit text.
 */

function field(): HTMLTextAreaElement {
  const box = messageBox();
  if (!box) throw new Error("The window drew no message box");
  return box;
}

const waiting = () => field().hasAttribute("data-line-ender");
const pasteChips = () => document.querySelectorAll("[data-voice-input-paste]").length;

test("a message ending in a line ender is tinted, then sends without the word; an edit, Escape and a recalled draft send nothing", async () => {
  const bridge = fakeBridge(subscribed(freshHome()));
  bridge.answer("inf:converse", { ok: true });
  await openSize();
  await openWindow(bridge);
  await expect.poll(() => messageBox()?.disabled).toBe(false);
  const sent = () =>
    bridge
      .requests("inf:converse")
      .map(([turn]) => (typeof turn === "string" ? turn : (turn.text ?? "")));
  const type = async (words: string) => {
    await userEvent.click(messageBoxLocator());
    await userEvent.keyboard(words);
  };
  const clear = async () => {
    await userEvent.clear(messageBoxLocator());
    await expect.poll(() => field().value).toBe("");
  };

  // Section: the box is tinted, then the sentence goes without the word.
  await type("status, bravely.");
  expect(waiting()).toBe(true);
  expect(sent()).toEqual([]);
  expect(
    getComputedStyle(field().closest("[data-voice-input-shell]") as Element).backgroundImage,
  ).toContain("linear-gradient");
  await expect.poll(sent, { timeout: 5000 }).toEqual(["status."]);
  await expect.poll(() => field().value).toBe("");
  expect(waiting()).toBe(false);

  // Section: more typing ends the wait.
  await type("hold on bravely");
  expect(waiting()).toBe(true);
  await userEvent.keyboard(" not yet");
  expect(waiting()).toBe(false);
  await clear();

  // Section: Escape ends the wait, and the same word does not start it again.
  await type("keep this gravely");
  expect(waiting()).toBe(true);
  await userEvent.keyboard("{Escape}");
  expect(waiting()).toBe(false);
  await userEvent.keyboard(".");
  expect(waiting()).toBe(false);
  expect(field().value).toBe("keep this gravely.");
  await clear();

  // Section: undo and redo show an earlier draft that ends in the word, which starts nothing.
  await type("roll it back bravely");
  await userEvent.keyboard("{ArrowLeft}{ArrowRight} later");
  await userEvent.keyboard("{Meta>}z{/Meta}");
  await expect.poll(() => field().value).toBe("roll it back bravely");
  expect(waiting()).toBe(false);
  await userEvent.keyboard("{Meta>}{Shift>}z{/Shift}{/Meta}");
  await expect.poll(() => field().value).toBe("roll it back bravely later");
  await userEvent.keyboard("{Meta>}z{/Meta}");
  await expect.poll(() => field().value).toBe("roll it back bravely");
  expect(waiting()).toBe(false);
  await clear();

  // Section: an input method's text starts nothing until it is composed.
  const setValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
  field().dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
  setValue?.call(field(), "ship it bravely");
  field().dispatchEvent(new InputEvent("input", { bubbles: true, isComposing: true }));
  await expect.poll(() => field().value).toBe("ship it bravely");
  expect(waiting()).toBe(false);
  field().dispatchEvent(new CompositionEvent("compositionend", { bubbles: true }));
  expect(waiting()).toBe(true);
  await clear();

  // Section: words from the built-in dictation start the wait; only the microphone is stood in for.
  const { voiceController } = await import("../../src/renderer/src/voice/voiceController");
  const { useShellStore } = await import("../../src/renderer/src/app/store");
  const heard = vi.spyOn(voiceController, "finish").mockResolvedValue("spoken aloud bravely");
  useShellStore.setState({ recording: true, voiceField: null });
  useShellStore.getState().acceptRecording();
  await expect.poll(() => field().value).toBe("spoken aloud bravely ");
  await expect.poll(waiting).toBe(true);
  heard.mockRestore();
  await clear();

  // Section: the word alone clears the box and sends nothing.
  await type("Beverly");
  await expect.poll(() => field().value, { timeout: 5000 }).toBe("");
  expect(sent()).toEqual(["status."]);

  // Section: with the switch off the word is just a word; recalled later with it on, it starts nothing.
  bridge.push("inf:settings:line-enders", { enabled: false, words: ["bravely"] });
  await type("remember this bravely");
  expect(waiting()).toBe(false);
  await userEvent.keyboard("{Enter}");
  await expect.poll(sent).toEqual(["status.", "remember this bravely"]);
  bridge.push("inf:settings:line-enders", { enabled: true, words: ["bravely"] });
  await expect.poll(() => field().value).toBe("");
  await userEvent.keyboard("{ArrowUp}");
  await expect.poll(() => field().value).toBe("remember this bravely");
  expect(waiting()).toBe(false);
  await clear();

  // Section: a paste long enough to become a chip loses the word and sends.
  const log = `${"a line of the log ".repeat(140)}end`;
  pasteText(field(), `${log} bravely`);
  await expect.poll(pasteChips).toBe(1);
  await expect.poll(() => sent().length, { timeout: 5000 }).toBe(3);
  const [turn] = bridge.requests("inf:converse").at(-1) ?? [];
  expect(JSON.stringify(turn)).toContain(log);
  expect(JSON.stringify(turn)).not.toContain("bravely");

  // Section: a refused send keeps the text, without the word.
  bridge.answer("inf:converse", () => {
    throw new Error("The first mate is not running.");
  });
  await type("try the deploy bravely");
  await expect.poll(() => sent().length, { timeout: 5000 }).toBe(4);
  await expect.poll(() => field().value).toBe("try the deploy");
  expect(waiting()).toBe(false);
});

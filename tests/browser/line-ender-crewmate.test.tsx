import { CREWMATE_WORDS } from "@shared/crewTranscript";
import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { CREWMATE_FILES_TASK as TASK_ID } from "../fixtures/crewmateTabFiles";
import { fakeBridge } from "./bridge";
import { seededHome, subscribed } from "./freshHome";
import { pasteText } from "./prompt";
import { stageAtRest } from "./stack";
import { openSize, openWindow } from "./window";

/**
 * Line enders in the Crewmate tab's box (docs/composer.md, "Line enders"): the
 * captain's words auto submit a line to a crewmate, the whole line without the word.
 */

test("a line to a crewmate ending in a line ender sends without the word, and a refused line keeps its text", async () => {
  const bridge = fakeBridge(subscribed(await seededHome()));
  let refuse = false;
  bridge.answer("inf:task:steer", () =>
    refuse ? { ok: false, text: "This task's crewmate has not started yet." } : { ok: true },
  );
  await openSize();
  await openWindow(bridge);
  const { useShellStore } = await import("../../src/renderer/src/app/store");
  useShellStore.getState().openCrewmateView(TASK_ID);
  const field = page.getByRole("textbox", { name: CREWMATE_WORDS.field });
  await expect.element(field).toBeVisible();
  await stageAtRest();
  const area = () => field.element() as HTMLTextAreaElement;
  const steers = () => bridge.requests("inf:task:steer").length;

  await userEvent.click(field);
  await userEvent.keyboard("run the tests again, gravely");
  expect(area().hasAttribute("data-line-ender")).toBe(true);
  expect(steers()).toBe(0);
  await expect.poll(steers, { timeout: 5000 }).toBe(1);
  const line = JSON.stringify(bridge.requests("inf:task:steer")[0]);
  expect(line).toContain("run the tests again.");
  expect(line).not.toContain("gravely");
  await expect.element(field).toHaveValue("");

  const waiting = () => area().hasAttribute("data-line-ender");
  const { pageQueue } = await import("../../src/renderer/src/cards/markedPictures");
  const { focusedDictationField } = await import("../../src/renderer/src/voice/dictationFields");
  const key = pageQueue(TASK_ID);
  const clear = async () => {
    useShellStore.getState().setReplyDraft(key, "");
    await expect.element(field).toHaveValue("");
  };

  // Section: Escape ends the wait.
  await userEvent.click(field);
  await userEvent.keyboard("hold that lap");
  expect(waiting()).toBe(true);
  await userEvent.keyboard("{Escape}");
  expect(waiting()).toBe(false);
  await clear();

  // Section: a restored draft starts nothing.
  useShellStore.getState().setReplyDraft(key, "restored bravely");
  await expect.element(field).toHaveValue("restored bravely");
  expect(waiting()).toBe(false);
  await clear();

  // Section: words from the built-in dictation start the wait.
  await userEvent.click(field);
  focusedDictationField()?.insert("spoken aloud bravely");
  await expect.element(field).toHaveValue("spoken aloud bravely ");
  await expect.poll(waiting).toBe(true);
  await clear();

  // Section: a paste long enough to become a chip loses the word and sends.
  const log = `${"a line of the log ".repeat(140)}end`;
  pasteText(area(), `${log} bravely`);
  await expect.poll(steers, { timeout: 5000 }).toBe(2);
  const chip = JSON.stringify(bridge.requests("inf:task:steer")[1]);
  expect(chip).toContain(log);
  expect(chip).not.toContain("bravely");

  refuse = true;
  await userEvent.click(field);
  await userEvent.keyboard("and push it beverly");
  await expect.poll(steers, { timeout: 5000 }).toBe(3);
  await expect.element(field).toHaveValue("and push it");
  expect(area().hasAttribute("data-line-ender")).toBe(false);
});

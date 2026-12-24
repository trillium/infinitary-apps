import { expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { box, boxLocator, draft, openOverlay, TITLES } from "./overlayMessage";
import { pasteText } from "./prompt";
import { stageAtRest } from "./stack";

/**
 * Line enders in the card layer's message box (docs/composer.md, "Line
 * enders"): the captain's words auto submit there as in the window.
 */

test("the card layer's message box sends a line ender's sentence, and leaving mid-wait sends nothing", async () => {
  const bridge = await openOverlay(TITLES, draft("left from before bravely"));
  await stageAtRest();
  await expect.poll(() => box()?.value).toBe("left from before bravely");
  const field = () => box() as HTMLTextAreaElement;
  const waiting = () => field().hasAttribute("data-line-ender");
  const sent = () => bridge.requests("inf:converse").map(([turn]) => turn);
  const type = async (words: string) => {
    await userEvent.click(boxLocator());
    await userEvent.keyboard(words);
  };
  const clear = async () => {
    await userEvent.clear(boxLocator());
    await expect.poll(() => field().value).toBe("");
  };

  // Section: the draft the window lent starts nothing.
  expect(waiting()).toBe(false);
  await clear();

  // Section: the sentence goes without the word, with the shown card.
  await type("merge it, briefly");
  expect(waiting()).toBe(true);
  await expect
    .poll(sent, { timeout: 5000 })
    .toEqual([expect.objectContaining({ text: "merge it.", visibleCardId: "stays-1" })]);
  await expect.poll(() => field().value).toBe("");

  // Section: Escape ends the wait and leaves the layer up.
  await type("not this one gravely");
  expect(waiting()).toBe(true);
  await userEvent.keyboard("{Escape}");
  expect(waiting()).toBe(false);
  expect(bridge.requests("inf:overlay:hide")).toEqual([]);
  await clear();

  // Section: a paste long enough to become a chip loses the word and sends.
  const log = `${"a line of the log ".repeat(140)}end`;
  pasteText(field(), `${log} bravely`);
  await expect.poll(() => sent().length, { timeout: 5000 }).toBe(2);
  expect(JSON.stringify(sent()[1])).toContain(log);
  expect(JSON.stringify(sent()[1])).not.toContain("bravely");

  // Section: a refused send keeps the text, without the word.
  bridge.answer("inf:converse", () => {
    throw new Error("The first mate is not running.");
  });
  await type("try the deploy bravely");
  await expect.poll(() => sent().length, { timeout: 5000 }).toBe(3);
  await expect.poll(() => field().value).toBe("try the deploy");
  await clear();

  // Section: the layer leaving mid-wait ends it and hands the words back whole.
  await type("still writing this bravely");
  expect(waiting()).toBe(true);
  bridge.push("inf:overlay:leave", undefined);
  await expect.poll(() => bridge.requests("inf:overlay:hand-back").length).toBe(1);
  expect(waiting()).toBe(false);
  expect(JSON.stringify(bridge.requests("inf:overlay:hand-back"))).toContain(
    "still writing this bravely",
  );
  expect(sent()).toHaveLength(3);
});

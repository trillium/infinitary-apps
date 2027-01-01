import { DEFAULT_BARE_HAT } from "@shared/fork_bareHatClick";
import { expect, test } from "vitest";
import { reportFrameTyping } from "../../src/renderer/src/app/typingMarkState";
import { applyBareHat } from "../../src/renderer/src/commandServer/fork_bareHatState";
import { caretInTextField } from "../../src/renderer/src/commandServer/fork_caretInTextField";
import { answerClickHat } from "../../src/renderer/src/commandServer/fork_clickHat";
import { runCommandServerRequest } from "../../src/renderer/src/commandServer/runRequest";
import { personsClick } from "../../src/renderer/src/hats/doorPress";
import { NOTHING_TO_FOLLOW } from "../../src/renderer/src/hats/windowEditor";
import { drawHats, hatOn, installDoorPage, mount, noCommands } from "./cursorlessDoorKit";

/**
 * Intent (FORK-1366's part bare-hat-click, the captain: saying a Cursorless
 * hat alone clicks the button, link, choice or text box its word is in, as
 * follow air does): the door's infinitary.clickHat presses the control around
 * the hat's word, and where no control holds the word it answers with the
 * character Talon types, as the words typed before the rule existed.
 */

installDoorPage();

const click = (target: unknown) =>
  runCommandServerRequest("infinitary.clickHat", [{ target }], noCommands);

function switchOn(enabled: boolean) {
  applyBareHat({ ...DEFAULT_BARE_HAT, enabled });
}

test("a hat on a button's word presses the button as a person's click does", async () => {
  switchOn(true);
  const root = mount(
    `<button id="save">Archive</button> <button id="off" disabled>Discard</button>`,
  );
  let presses = 0;
  root.querySelector("#save")?.addEventListener("click", (event) => {
    if (personsClick(event)) presses += 1;
  });
  const answer = await click(hatOn("Archive"));
  expect(answer).toMatchObject({ ran: true, value: { pressed: true } });
  expect(presses).toBe(1);
});

test("a hat on a word in plain text answers with its character for Talon to type", async () => {
  switchOn(true);
  mount("<p>alpha beta gamma</p>");
  const hat = drawHats().find((placed) => placed.word === "beta");
  const answer = await click({
    type: "primitive",
    mark: { type: "decoratedSymbol", symbolColor: hat?.style, character: hat?.grapheme },
  });
  expect(answer).toMatchObject({ ran: true, value: { type: hat?.grapheme } });
  expect(hat?.grapheme).toMatch(/^[a-z]$/);
});

test("a hat on a word in a text box that holds text puts the cursor there, as a click does", async () => {
  switchOn(true);
  const root = mount(
    `<button id="other">Other</button><textarea data-composer-field style="width:300px">alpha beta gamma</textarea>`,
  );
  root.querySelector<HTMLButtonElement>("#other")?.focus();
  const box = root.querySelector("textarea");
  const answer = await click(hatOn("beta"));
  expect(answer).toMatchObject({ ran: true, value: { pressed: true } });
  expect(document.activeElement).toBe(box);
  expect(box?.selectionStart).toBe("alpha ".length);
  expect(box?.value).toBe("alpha beta gamma");
});

test("a hat said with the caret already in a text box answers type and leaves the box alone", async () => {
  switchOn(true);
  const root = mount(
    `<textarea data-composer-field style="width:300px">alpha beta gamma</textarea>`,
  );
  const box = root.querySelector("textarea");
  box?.focus();
  box?.setSelectionRange(0, 0);
  const hat = drawHats().find((placed) => placed.word === "beta");
  const answer = await click(hatOn("beta"));
  expect(answer).toMatchObject({ ran: true, value: { type: hat?.grapheme } });
  expect(box?.selectionStart).toBe(0);
});

/** Intent (the review of FORK-2237): a card's frame that holds focus outside a text field must not turn the rule off, or a second hat said in the same card would type its letter. */
test("a focused card frame counts as typing only until it says its caret is outside a text field", () => {
  const root = mount(`<iframe id="card"></iframe>`);
  const frame = root.querySelector<HTMLIFrameElement>("#card") as HTMLIFrameElement;
  frame.focus();
  expect(document.activeElement).toBe(frame);
  expect(caretInTextField(frame)).toBe(true);
  reportFrameTyping(frame, false);
  expect(caretInTextField(frame)).toBe(false);
  reportFrameTyping(frame, true);
  expect(caretInTextField(frame)).toBe(true);
  reportFrameTyping(frame, undefined);
});

test("a card page that takes focus and finds no control gives focus back before Talon types", async () => {
  switchOn(true);
  const root = mount(`<button id="was">Was</button><iframe id="card"></iframe>`);
  const was = root.querySelector<HTMLButtonElement>("#was");
  was?.focus();
  const answer = await answerClickHat(
    [
      {
        target: {
          type: "primitive",
          mark: { type: "decoratedSymbol", symbolColor: "default", character: "a" },
        },
      },
    ],
    async () => {
      root.querySelector<HTMLIFrameElement>("#card")?.focus();
      return { ran: false, message: NOTHING_TO_FOLLOW() };
    },
  );
  expect(answer).toMatchObject({ ran: true, value: { type: "a" } });
  expect(document.activeElement).toBe(was);
});

test("a hat the window no longer draws answers to type, as the words typed it before", async () => {
  switchOn(true);
  mount("<p>alpha beta</p>");
  const answer = await click({
    type: "primitive",
    mark: { type: "decoratedSymbol", symbolColor: "default", character: "q" },
  });
  expect(answer).toMatchObject({ ran: true, value: { type: "q" } });
});

test("with the switch off, nothing is pressed and the refusal says where to turn it on", async () => {
  switchOn(false);
  const root = mount(`<button id="save">Archive</button>`);
  let presses = 0;
  root.querySelector("#save")?.addEventListener("click", () => {
    presses += 1;
  });
  const answer = await click(hatOn("Archive"));
  expect(answer.ran).toBe(false);
  expect(answer.message).toContain("Settings, Keyboard, Cursorless");
  expect(presses).toBe(0);
});

test("a request that names no hat is refused unread", async () => {
  switchOn(true);
  const answer = await answerClickHat([{ target: { type: "primitive" } }], async () => ({
    ran: true,
    message: "Done",
  }));
  expect(answer.ran).toBe(false);
});

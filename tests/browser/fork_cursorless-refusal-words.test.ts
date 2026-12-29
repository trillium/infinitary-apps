import type { SpokenFormsAnswer } from "@shared/cursorlessWords";
import { afterEach, beforeEach, expect, test } from "vitest";
import { runCommandServerRequest } from "../../src/renderer/src/commandServer/runRequest";
import { clearHatNotice, hatNoticeWords } from "../../src/renderer/src/hats/hatsState";
import { fakeBridge } from "./bridge";
import { hatOn, installDoorPage, mount, noCommands } from "./cursorlessDoorKit";

/**
 * Intent (FORK-1870's goal): when the window refuses an action by name, the
 * line Talon prints and the hat status line name the action by the person's
 * own Talon word when their file renames it, and by Cursorless's word as before
 * when it does not, when there is no file or when it cannot be read.
 *
 * Layer: the Talon door's request in a page, over the window's real API
 * (`fakeBridge`), whose `inf:cursorless:spoken-forms` answer is the window's
 * computer's answer about `~/.cursorless/state.json`.
 * Data: entries as cursorless-talon writes them; the captain's own file names
 * the snippet action "snippet make", and a person who says push for indent
 * (the follow-up's own example) renames indent.
 */
const RENAMED: SpokenFormsAnswer = {
  status: "read",
  entries: [
    { type: "action", id: "indentLine", spokenForms: ["push", "indent"] },
    { type: "action", id: "gitStage", spokenForms: ["stage"] },
    { type: "action", id: "generateSnippet", spokenForms: ["snippet make"] },
    { type: "action", id: "rename", spokenForms: ["rename"] },
    { type: "simpleScopeTypeType", id: "character", spokenForms: ["car"] },
  ],
};

installDoorPage();

let answer: SpokenFormsAnswer = { status: "missing" };

beforeEach(() => {
  answer = { status: "missing" };
  const bridge = fakeBridge({ "inf:cursorless:spoken-forms": () => answer });
  Object.defineProperty(window, "infinitary", { configurable: true, value: bridge.api });
});

afterEach(() => {
  Reflect.deleteProperty(window, "infinitary");
});

/** Talon's request for one action, as cursorless-talon sends it, and what the window answers. */
async function refusalFor(action: Record<string, unknown>) {
  clearHatNotice();
  const result = await runCommandServerRequest(
    "cursorless.command",
    [{ version: 7, spokenForm: "", usePrePhraseSnapshot: false, action }],
    noCommands,
  );
  return { ran: result.ran, message: result.message, status: hatNoticeWords() };
}

test("a refused action is named by the person's own Talon word, in Talon's answer and the status line", async () => {
  mount(`<p>alpha beta gamma</p>`);
  answer = RENAMED;
  for (const [name, said] of [
    ["indentLine", "Push has no meaning on Infinitary's window"],
    ["gitStage", "Stage has no meaning on Infinitary's window"],
    ["generateSnippet", "Snippet make has no meaning on Infinitary's window"],
    ["rename", "Rename has no meaning on Infinitary's window"],
    ["outdentLine", "Dedent has no meaning on Infinitary's window"],
  ] as const) {
    expect(await refusalFor({ name, target: hatOn("beta") }), name).toEqual({
      ran: false,
      message: said,
      status: said,
    });
  }
});

test("the engine's own refusal, reached through a custom command, names the person's word too", async () => {
  mount(`<p>alpha beta gamma</p>`);
  answer = RENAMED;
  const said = "Push has no meaning on Infinitary's window";
  expect(
    await refusalFor({ name: "parsed", content: "indent <target1>", arguments: [hatOn("beta")] }),
  ).toEqual({ ran: false, message: said, status: said });
});

test("no file, an unreadable file and a file that gives the action no words keep Cursorless's word", async () => {
  mount(`<p>alpha beta gamma</p>`);
  const said = "Indent has no meaning on Infinitary's window";
  for (const each of [
    { status: "missing" },
    { status: "unreadable" },
    { status: "read", entries: [{ type: "action", id: "indentLine", spokenForms: [] }] },
  ] satisfies SpokenFormsAnswer[]) {
    answer = each;
    expect(await refusalFor({ name: "indentLine", target: hatOn("beta") }), each.status).toEqual({
      ran: false,
      message: said,
      status: said,
    });
  }
});

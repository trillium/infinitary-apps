import { DEFAULT_HATS } from "@shared/hats";
import { expect, test, vi } from "vitest";
import { runCommandServerRequest } from "../../src/renderer/src/commandServer/runRequest";
import { applyHats, applyTypeAtCursor } from "../../src/renderer/src/hats/hatsState";
import {
  command,
  drawHats,
  fallbackOf,
  hatOn,
  installDoorPage,
  mount,
  noCommands,
  phraseBegins,
  takeHatTarget,
} from "./cursorlessDoorKit";

installDoorPage();

/**
 * Intent (FORK-860, approved part empty-box-hats): an empty text box wears one
 * hat that names the box itself, so `take <hat>` puts the cursor there; its
 * words are never text; `bring air to <hat>` writes only in a message, note
 * or card box under the answer message-boxes, in any non-secret box under
 * every-box (the default), and the refusal names the two steps.
 */
function hatOnBox(id: string) {
  const hat = drawHats().find((placed) => placed.line.field?.id === id);
  expect(hat, `a hat on the box ${id}`).toBeDefined();
  return { hat, mark: takeHatTarget(hat) };
}

const takeBox = (id: string) => command({ name: "setSelection", target: hatOnBox(id).mark });

test("take on an empty box's hat puts the cursor in the box", async () => {
  const root = mount(
    `<p>alpha beta</p><input id="find" placeholder="Search messages" style="width:200px">` +
      `<textarea id="note" placeholder="Add a note" style="width:200px"></textarea>`,
  );
  const find = root.querySelector("#find") as HTMLInputElement;
  const { hat } = hatOnBox("find");
  expect(hat?.word).toBe("");
  expect(hat?.line.text).toBe("Search messages");
  // One hat for the box, over a letter of the first word of its hint.
  expect(drawHats().filter((placed) => placed.line.field?.id === "find")).toHaveLength(1);
  expect("search".includes(hat?.grapheme ?? "!")).toBe(true);
  const answer = await runCommandServerRequest("cursorless.command", [takeBox("find")], noCommands);
  expect(answer.ran, answer.message).toBe(true);
  expect(document.activeElement).toBe(find);
  expect(find.selectionStart).toBe(0);
  expect(find.value).toBe("");
});

test("follow on an empty box's hat puts the cursor in the box, as take does", async () => {
  const root = mount(
    `<p>alpha beta</p><button id="other">Other</button><input id="find" placeholder="Search messages" style="width:200px">`,
  );
  root.querySelector<HTMLButtonElement>("#other")?.focus();
  const answer = await runCommandServerRequest(
    "cursorless.command",
    [command({ name: "followLink", target: hatOnBox("find").mark })],
    noCommands,
  );
  expect(answer.ran, answer.message).toBe(true);
  expect(document.activeElement).toBe(root.querySelector("#find"));
});

test("copy of an empty box's hat copies nothing, as a hint is never text", async () => {
  const root = mount(`<input id="find" placeholder="Search messages" style="width:200px">`);
  const write = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined);
  const answer = await runCommandServerRequest(
    "cursorless.command",
    [command({ name: "copyToClipboard", target: hatOnBox("find").mark })],
    noCommands,
  );
  expect(answer.ran, answer.message).toBe(true);
  expect(write).not.toHaveBeenCalled();
  expect(root.querySelector<HTMLInputElement>("#find")?.value).toBe("");
  write.mockRestore();
});

test("bring air to an empty message box's hat writes in it, and under message-boxes a plain box's hat refuses in two steps", async () => {
  applyHats({ ...DEFAULT_HATS, enabled: true, showOnStart: true, hatWrites: "message-boxes" });
  const root = mount(
    `<p>alpha beta</p><textarea id="msg" data-composer-field placeholder="Message" style="width:200px"></textarea>` +
      `<input id="plain" placeholder="Filter files" style="width:200px">`,
  );
  const message = root.querySelector("#msg") as HTMLTextAreaElement;
  const plain = root.querySelector("#plain") as HTMLInputElement;
  const bring = (id: string) =>
    command({
      name: "replaceWithTarget",
      source: hatOn("beta"),
      destination: {
        type: "primitive",
        insertionMode: "to",
        target: hatOnBox(id).mark,
      },
    });
  const written = await runCommandServerRequest("cursorless.command", [bring("msg")], noCommands);
  expect(written.ran, written.message).toBe(true);
  expect(message.value).toBe("beta");

  const refused = await runCommandServerRequest("cursorless.command", [bring("plain")], noCommands);
  expect(refused.ran).toBe(false);
  expect(refused.message).toContain("take");
  expect(refused.message).toContain("bring air");
  expect(plain.value).toBe("");
});

test("every-box widens the write to a plain box but never a secret one", async () => {
  applyHats({ ...DEFAULT_HATS, enabled: true, showOnStart: true, hatWrites: "every-box" });
  const root = mount(
    `<p>alpha beta</p><input id="plain" placeholder="Filter files" style="width:200px">` +
      `<input id="secret" type="password" placeholder="Passphrase" style="width:200px">`,
  );
  const plain = root.querySelector("#plain") as HTMLInputElement;
  const secret = root.querySelector("#secret") as HTMLInputElement;
  const bring = (id: string) =>
    command({
      name: "replaceWithTarget",
      source: hatOn("beta"),
      destination: { type: "primitive", insertionMode: "to", target: hatOnBox(id).mark },
    });
  const written = await runCommandServerRequest("cursorless.command", [bring("plain")], noCommands);
  expect(written.ran, written.message).toBe(true);
  expect(plain.value).toBe("beta");

  const refused = await runCommandServerRequest(
    "cursorless.command",
    [bring("secret")],
    noCommands,
  );
  expect(refused.ran).toBe(false);
  expect(refused.message).toContain("secret");
  expect(secret.value).toBe("");
  // A secret box still takes the cursor.
  const taken = await runCommandServerRequest(
    "cursorless.command",
    [takeBox("secret")],
    noCommands,
  );
  expect(taken.ran, taken.message).toBe(true);
  expect(document.activeElement).toBe(secret);
});

test("take then bring air types in a plain box through the fallback, as the two steps say", async () => {
  const root = mount(
    `<p>alpha beta</p><input id="plain" placeholder="Filter files" style="width:200px">`,
  );
  const answer = await runCommandServerRequest(
    "cursorless.command",
    [takeBox("plain")],
    noCommands,
  );
  expect(answer.ran, answer.message).toBe(true);
  const plain = root.querySelector("#plain") as HTMLInputElement;
  expect(document.activeElement).toBe(plain);
  const bring = await runCommandServerRequest(
    "cursorless.command",
    [
      command({
        name: "replaceWithTarget",
        source: hatOn("beta"),
        destination: { type: "implicit" },
      }),
    ],
    noCommands,
  );
  expect(fallbackOf(bring)).toEqual({ action: "insert", modifiers: [], text: "beta" });
  expect(plain.value).toBe("");
});

test("an empty box is never the nearest editor while focus sits on a button", async () => {
  const root = mount(
    `<button id="tab" aria-label="Tab" style="width:20px;height:20px"></button><input id="plain" placeholder="Filter files" style="width:200px"><p style="margin-top:400px">alpha beta</p>`,
  );
  root.querySelector<HTMLButtonElement>("#tab")?.focus();
  const answer = await runCommandServerRequest(
    "cursorless.command",
    [
      command({
        name: "replaceWithTarget",
        source: hatOn("beta"),
        destination: { type: "implicit" },
      }),
    ],
    noCommands,
  );
  // The read-only paragraph is the nearest editor, so the command is refused there.
  expect(answer.ran).toBe(false);
  expect(root.querySelector<HTMLInputElement>("#plain")?.value).toBe("");
});

/**
 * Intent (the captain's direction that a fork feature ships behind a switch he
 * can turn off, and docs/hats.md, "Empty boxes"): with Hats on empty boxes off,
 * the window a spoken command reads holds no empty box, so under every-box a
 * bring at the cursor in an empty plain box writes nothing there.
 */
test("with the empty-box switch off, a spoken bring at the cursor in an empty plain box writes nothing", async () => {
  applyHats({ ...DEFAULT_HATS, enabled: true, showOnStart: true, emptyBoxes: false });
  const root = mount(`<p>alpha beta</p><input id="find" style="width:200px">`);
  const find = root.querySelector("#find") as HTMLInputElement;
  find.focus();
  applyTypeAtCursor(false);
  const source = hatOn("beta");
  const phrase = await phraseBegins();
  const answer = await runCommandServerRequest(
    "cursorless.command",
    [
      {
        ...command({ name: "replaceWithTarget", source, destination: { type: "implicit" } }),
        usePrePhraseSnapshot: true,
      },
    ],
    noCommands,
    phrase,
  );
  expect(answer.ran).toBe(false);
  expect(fallbackOf(answer)).toBeUndefined();
  expect(find.value).toBe("");
});

/**
 * Intent (FORK-860, approved part empty-box-hats, and the bug where such a bring
 * deleted the character before the caret): an empty box's words are never
 * text, so a bring of its hat to the cursor in a box leaves that box as it was.
 */
test.each([
  ["a message box", `<textarea id="into" data-composer-field style="width:300px">hello</textarea>`],
  [
    "a plain box with typing at the cursor off",
    `<input id="into" value="hello" style="width:300px">`,
  ],
])("bring of an empty box's hat to the cursor in %s leaves its text alone", async (name, box) => {
  const root = mount(`<input id="find" placeholder="Search messages" style="width:200px">${box}`);
  const { mark } = hatOnBox("find");
  const into = root.querySelector("#into") as HTMLInputElement | HTMLTextAreaElement;
  into.focus();
  into.setSelectionRange(5, 5);
  if (name.includes("off")) applyTypeAtCursor(false);
  const answer = await runCommandServerRequest(
    "cursorless.command",
    [command({ name: "replaceWithTarget", source: mark, destination: { type: "implicit" } })],
    noCommands,
  );
  expect(answer.ran, answer.message).toBe(true);
  expect(fallbackOf(answer)).toBeUndefined();
  expect(into.value).toBe("hello");
});

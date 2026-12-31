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
  takeHatTarget,
} from "./cursorlessDoorKit";

installDoorPage();

/**
 * Intent (FORK-860 part 1): a password box never takes typed words and writes
 * no other box, and the setting turns the fallback off, a card's frame and the
 * task browser's page included. The fallback itself is the "each other focus" test.
 */
function bringHat(hat: { style: string; grapheme: string } | undefined) {
  return {
    version: 7,
    spokenForm: "bring",
    usePrePhraseSnapshot: false,
    action: {
      name: "replaceWithTarget",
      source: takeHatTarget(hat),
      destination: { type: "implicit" },
    },
  };
}

test("bring with the cursor in a password box writes nothing, in the box or in a message box nearby", async () => {
  mount(
    `<textarea id="msg" data-composer-field style="width:300px">hello</textarea><p>alpha beta gamma</p><input id="key" type="password" style="width:200px">`,
  );
  const beta = drawHats().find((hat) => hat.word === "beta");
  (document.getElementById("key") as HTMLInputElement).focus();
  const answer = await runCommandServerRequest("cursorless.command", [bringHat(beta)], noCommands);
  expect(answer.ran).toBe(false);
  expect(answer.value).toBeUndefined();
  expect((document.getElementById("msg") as HTMLTextAreaElement).value).toBe("hello");
  expect((document.getElementById("key") as HTMLInputElement).value).toBe("");
});

// Under the default every-box answer a plain text box is an editor, so a bring
// with the cursor in it writes there and, with Type at cursor off, types nothing for Talon.
test("bring with the setting off and the cursor in a plain box writes that box, not the message box", async () => {
  mount(
    `<textarea id="msg" data-composer-field style="width:300px">hello</textarea><p>alpha beta gamma</p><input id="find" style="width:200px">`,
  );
  const beta = drawHats().find((hat) => hat.word === "beta");
  (document.getElementById("find") as HTMLInputElement).focus();
  applyTypeAtCursor(false);
  const answer = await runCommandServerRequest("cursorless.command", [bringHat(beta)], noCommands);
  expect(answer.ran).toBe(true);
  expect((document.getElementById("find") as HTMLInputElement).value).toBe("beta");
  expect((document.getElementById("msg") as HTMLTextAreaElement).value).toBe("hello");
});

test.each([
  [
    "a card's frame",
    `<div data-card-body><iframe id="spot" style="width:200px;height:40px"></iframe></div>`,
  ],
  [
    "the task browser's page",
    `<div id="spot" tabindex="0" data-browser-page data-browser-input="captain">page</div>`,
  ],
])(
  "bring with the setting off and the cursor in %s writes into no message box",
  async (_name, spot) => {
    mount(
      `<textarea id="msg" data-composer-field style="width:300px">hello</textarea><p>alpha beta gamma</p>${spot}`,
    );
    const beta = drawHats().find((hat) => hat.word === "beta");
    (document.getElementById("spot") as HTMLElement).focus();
    applyTypeAtCursor(false);
    const answer = await runCommandServerRequest(
      "cursorless.command",
      [bringHat(beta)],
      noCommands,
    );
    expect(answer.ran).toBe(false);
    expect((document.getElementById("msg") as HTMLTextAreaElement).value).toBe("hello");
  },
);
/**
 * Intent (FORK-909, the captain: crown, center and bottom as in Cursorless, "crown jury ... will move the
 * screens area to the ... J token"): on a word of the window's own text in a list that scrolls, the word
 * itself, not its paragraph's first line, goes to the top, middle and bottom of what the list shows, less
 * the reading margin the window keeps: the --space-6 token, 32 pixels on this list.
 */
test("crown, center and bottom put a word of a long paragraph at the top, middle and bottom of its list", async () => {
  const words = Array.from({ length: 25 }, (_, n) => `word${n}`).join(" ");
  mount(
    `<div id="list" style="height:300px;overflow:auto;width:400px;--space-6:32px"><div style="height:400px">space</div>` +
      `<p id="long">${words} jury ${words}</p><div style="height:900px">more</div></div>`,
  );
  const list = document.getElementById("list") as HTMLElement;
  const sight = () => list.getBoundingClientRect().top + list.clientTop;
  const jury = () => {
    const text = document.getElementById("long")?.firstChild as Text;
    const range = document.createRange();
    const start = text.data.indexOf("jury");
    range.setStart(text, start);
    range.setEnd(text, start + 4);
    const box = range.getBoundingClientRect();
    return { top: box.top, middle: (box.top + box.bottom) / 2, bottom: box.bottom };
  };
  // The line jury wraps onto, and each line's height, follow the system's monospace font (Linux's
  // draws taller lines than a Mac's), so the word starts measured into the middle of the list, whole
  // in sight and wearing a hat on every system, with room to scroll either way.
  list.scrollTop += jury().middle - (sight() + 150);
  for (const [name, edge, place] of [
    ["scrollToTop", "top", 32],
    ["scrollToCenter", "middle", 150],
    ["scrollToBottom", "bottom", 300 - 32],
  ] as const) {
    const answer = await runCommandServerRequest(
      "cursorless.command",
      [command({ name, target: hatOn("jury") })],
      noCommands,
    );
    expect(answer.message).toBe("Done");
    expect(Math.abs(jury()[edge] - (sight() + place))).toBeLessThanOrEqual(1);
  }
});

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

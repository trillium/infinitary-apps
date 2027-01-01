import {
  FRAME_BRIDGE_VERSION,
  FRAME_HATS_LINE_MAX,
  FRAME_HATS_LINES_MAX,
  frameMessageSchema,
} from "@shared/plugins/bridge";
import { frameCsp } from "@shared/plugins/containment";
import { buildFrameDocument } from "@shared/plugins/frameDocument";
import { expect, test } from "vitest";
import { commands } from "vitest/browser";

/**
 * Intent: FORK-25's plan, part 2, and the captain's Dec 17 answers: a card's
 * page hands the window its lines for hats through the bridge's `hats-read`,
 * where a line is a paragraph, a bullet or a table row across the bold words
 * and links inside it, and the window can select, follow and edit a word by
 * its line. A text box with a secret value is never read. The page here is
 * the real bridge in a sandboxed frame, played by a host that posts what the
 * window posts.
 */

const FRAME = "frame-hats-card";

const BODY = `
  <h3>Release notes</h3>
  <ul><li id="bullet">Ship the <b>hat engine</b> with a <a id="docs" href="https://example.com/docs">docs page</a> today</li></ul>
  <p>Plain paragraph here</p>
  <table><tr id="row"><td>Alpha</td><td>Beta</td><td>Gamma</td></tr></table>
  <button id="go" type="button">Press go</button>
  <pre id="code">first line
second line</pre>
  <textarea id="note" rows="2" cols="30">remove this word</textarea>
  <input id="secret" type="password" value="hunter two">
  <input id="code-box" type="text" autocomplete="one-time-code" value="123 456">`;

const SCRIPT = `window.clicks = 0;
document.getElementById("docs").addEventListener("click", function (event) { event.preventDefault(); window.clicks += 1; });
window.inputs = 0;
document.getElementById("note").addEventListener("input", function () { window.inputs += 1; });`;

type Line = {
  owner: number;
  base: number;
  text: string;
  from: number;
  to: number;
  top: number;
  left: number;
  field: 0 | 1 | 2;
  code?: [number, string] | null;
};
type Heard = { type: string; [key: string]: unknown };

async function scriptHash(script: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(script));
  return `sha256-${btoa(String.fromCharCode(...new Uint8Array(digest)))}`;
}

const inFrame = <T, A>(read: (argument: A) => T, argument: A) =>
  commands.evaluateInFrame(FRAME, read.toString(), argument) as Promise<Awaited<T>>;

type Host = { heard: Heard[]; post: (message: object) => void; document: () => string };

async function mounted(html = BODY, script = SCRIPT): Promise<Host> {
  const heard: Heard[] = [];
  let documentId = "";
  const frame = document.createElement("iframe");
  frame.name = FRAME;
  frame.setAttribute("sandbox", "allow-scripts");
  frame.style.cssText = "width:420px;height:700px;border:0";
  const post = (message: object) =>
    frame.contentWindow?.postMessage({ fm: FRAME_BRIDGE_VERSION, ...message }, "*");
  addEventListener("message", (event) => {
    if (event.source !== frame.contentWindow) return;
    const data = event.data as Heard;
    heard.push(data);
    if (data.type === "ready") {
      documentId = String(data.document);
      post({ type: "keys", pictures: true, escape: false });
      post({ type: "initialize", document: data.document });
    }
  });
  frame.srcdoc = buildFrameDocument({
    csp: frameCsp([await scriptHash(script)]),
    theme: "dark",
    style: "body{font:16px monospace;margin:8px}",
    html,
    script,
  });
  document.body.replaceChildren(frame);
  await expect.poll(() => documentId).not.toBe("");
  return { heard, post, document: () => documentId };
}

const view = { left: 0, top: 0, right: 420, bottom: 700 };

async function read(
  host: Host,
  seq: number,
  empty?: "name" | "tag" | "bare" | "off",
): Promise<Line[]> {
  host.post({
    type: "hats-read",
    document: host.document(),
    seq,
    view,
    ...(empty ? { empty } : {}),
  });
  await expect
    .poll(() => host.heard.some((m) => m.type === "hats-lines" && m.seq === seq))
    .toBe(true);
  return (host.heard.find((m) => m.type === "hats-lines" && m.seq === seq)?.lines ?? []) as Line[];
}

async function act(
  host: Host,
  seq: number,
  message: {
    act: string;
    line: number;
    from: number;
    to: number;
    word: string;
    text?: string;
    block?: string;
    open?: boolean;
    lineEnd?: number;
    endTo?: number;
    endWord?: string;
  },
): Promise<unknown> {
  host.heard.length = 0;
  host.post({ type: "hats-act", document: host.document(), seq, ...message });
  await expect.poll(() => host.heard.some((m) => m.type === "hats-acted")).toBe(true);
  return host.heard.find((m) => m.type === "hats-acted")?.result;
}

test("a bullet with a bold word and a link is one line, a table row is one line, and a button stands alone", async () => {
  const host = await mounted();
  const lines = await read(host, 1);
  const texts = lines.map((line) => line.text);
  expect(texts).toContain("Ship the hat engine with a docs page today");
  expect(texts).toContain("Alpha Beta Gamma");
  expect(texts).toContain("Press go");
  expect(texts).toContain("Plain paragraph here");
  expect(texts).not.toContain("hat engine");
  expect(texts).not.toContain("Alpha");
});

test("preformatted text is cut at its newlines and a text box's lines carry its value", async () => {
  const host = await mounted();
  const lines = await read(host, 1);
  const code = lines.filter((line) => line.text.endsWith(" line"));
  expect(code.map((line) => [line.text, line.base])).toEqual([
    ["first line", 0],
    ["second line", 11],
  ]);
  expect(code[0]?.owner).toBe(code[1]?.owner);
  const note = lines.find((line) => line.text === "remove this word");
  expect(note?.field).toBe(1);
  const values = host.heard.find((m) => m.type === "hats-lines")?.values as [number, string][];
  expect(values.some(([, value]) => value === "remove this word")).toBe(true);
});

/** Intent (FORK-25, approved part code-scopes): a card's fenced code names its block and language, so the window's language scopes read it as a file. */
test("lines of a fenced block carry one block and its language, and other words carry none", async () => {
  const host = await mounted(
    `<p>Prose</p><pre><code class="language-ts">const a = 1;\nconst b = 2;</code></pre><pre><code class="language-cobol">MOVE A TO B</code></pre><pre><code>plain words</code></pre>`,
    "",
  );
  const lines = await read(host, 1);
  const named = (text: string) => lines.find((line) => line.text === text);
  expect(named("const a = 1;")?.code?.[1]).toBe("typescript");
  expect(named("const b = 2;")?.code).toEqual(named("const a = 1;")?.code);
  expect(named("Prose")?.code ?? null).toBeNull();
  expect(named("MOVE A TO B")?.code ?? null).toBeNull();
  expect(named("plain words")?.code ?? null).toBeNull();
  for (const message of host.heard.filter((m) => m.type === "hats-lines"))
    expect(frameMessageSchema.safeParse({ fm: FRAME_BRIDGE_VERSION, ...message }).success).toBe(
      true,
    );
});

/** Intent (FORK-25, approved part code-scopes): "take funk" on a card's code selects every line of the function, which the page selects as one. */
test("a take runs over the lines of one block of code, and refuses to run into another block or prose", async () => {
  const host = await mounted(
    `<p>Prose</p><pre><code class="language-ts">function a() {\n  return 1;\n}</code></pre><pre><code class="language-ts">const b = 2;</code></pre><p>After</p>`,
    "",
  );
  const lines = await read(host, 1);
  const at = (text: string) => lines.findIndex((line) => line.text === text);
  const first = at("function a() {");
  const last = at("}");
  const seen = { act: "take", line: first, from: 0, to: 14, word: "function a() {" };
  expect(await act(host, 1, { ...seen, lineEnd: last, endTo: 1, endWord: "}" })).toBe("done");
  expect((await inFrame(() => String(window.getSelection()), null)).replaceAll("\n\n", "\n")).toBe(
    "function a() {\n  return 1;\n}",
  );
  const other = at("const b = 2;");
  expect(await act(host, 1, { ...seen, lineEnd: other, endTo: 12, endWord: "const b = 2;" })).toBe(
    "moved",
  );
  expect(await act(host, 1, { ...seen, lineEnd: at("After"), endTo: 5, endWord: "After" })).toBe(
    "moved",
  );
  expect(await act(host, 1, { ...seen, lineEnd: last, endTo: 1, endWord: "x" })).toBe("moved");
});

/** Intent (FORK-61 review): a spoken phrase names the hats drawn when it began, which a newer read may have followed, and the page still acts on words that read as they did. */
test("a word of an earlier read is taken while it still reads as it did, and refused once it changed", async () => {
  const host = await mounted(`<p>Alpha beta</p><p id="two">Gamma delta</p>`, "");
  const first = await read(host, 1);
  for (let seq = 2; seq <= 8; seq++) await read(host, seq);
  const at = first.findIndex((line) => line.text === "Alpha beta");
  expect(await act(host, 1, { act: "take", line: at, from: 0, to: 5, word: "Alpha" })).toBe("done");
  const gamma = first.findIndex((line) => line.text === "Gamma delta");
  await inFrame(() => {
    const text = document.querySelector("#two")?.firstChild as Text;
    text.data = "Omega delta";
  }, null);
  expect(await act(host, 1, { act: "take", line: gamma, from: 0, to: 5, word: "Gamma" })).toBe(
    "moved",
  );
});

/** Intent (FORK-61 review): a spoken phrase names the hats drawn when it began, so both ends of its range are lines of that read. */
test("a take over lines of an earlier read ends on that read's line after a line above it went", async () => {
  const host = await mounted(`<p id="top">Top</p><p>Alpha beta</p><p>Gamma delta</p>`, "");
  const first = await read(host, 1);
  const at = first.findIndex((line) => line.text === "Alpha beta");
  await inFrame(() => document.querySelector("#top")?.remove(), null);
  await read(host, 2);
  const span = { act: "take", line: at, from: 0, to: 10, word: "Alpha beta" };
  expect(await act(host, 1, { ...span, lineEnd: at + 1, endTo: 5, endWord: "Gamma" })).toBe("done");
  expect((await inFrame(() => String(window.getSelection()), null)).replaceAll("\n\n", "\n")).toBe(
    "Alpha beta\nGamma",
  );
});

/** Intent (FORK-61 review): the page keeps a read for the span after a newer one replaced it, not after it was made, so a read that stood a quiet minute still serves the phrase that names it. */
test("a read that stood a quiet minute is kept for 30 seconds after a newer read replaced it", async () => {
  const host = await mounted(`<p>Alpha beta</p>`, "");
  const first = await read(host, 1);
  const at = first.findIndex((line) => line.text === "Alpha beta");
  const take = () => act(host, 1, { act: "take", line: at, from: 0, to: 5, word: "Alpha" });
  const start = Date.now();
  const clock = (ms: number) =>
    inFrame((at) => {
      Date.now = () => at;
    }, start + ms);
  await clock(60_000);
  await read(host, 2);
  await clock(80_000);
  await read(host, 3);
  expect(await take()).toBe("done");
  await clock(100_000);
  await read(host, 4);
  expect(await take()).toBe("moved");
});

test("a text box with a secret value is never read, however it is marked", async () => {
  const host = await mounted();
  const lines = await read(host, 1);
  expect(JSON.stringify(host.heard)).not.toContain("hunter");
  expect(JSON.stringify(host.heard)).not.toContain("123 456");
  expect(lines.some((line) => line.field !== 0 && line.text.includes("hunter"))).toBe(false);
});

test("a word is taken by selecting it, across the bold word's boundary", async () => {
  const host = await mounted();
  const lines = await read(host, 1);
  const at = lines.findIndex((line) => line.text.startsWith("Ship the"));
  const text = lines[at]?.text ?? "";
  const from = text.indexOf("engine with");
  expect(
    await act(host, 1, { act: "take", line: at, from, to: from + 11, word: "engine with" }),
  ).toBe("done");
  expect(await inFrame(() => String(window.getSelection()), null)).toBe("engine with");
});

/** Intent (the captain's Dec 17 words on FORK-25): comment on a range across a card's lines selects that range in the page, for Annotate to take. */
test("a take that runs on to another line selects across the lines, and a changed end word refuses", async () => {
  const host = await mounted();
  const lines = await read(host, 1);
  const at = lines.findIndex((line) => line.text.startsWith("Plain paragraph"));
  const next = lines.findIndex((line) => line.text.startsWith("Press go"));
  const first = lines[at]?.text ?? "";
  const from = first.indexOf("paragraph");
  const span = {
    act: "take",
    line: at,
    from,
    to: first.length,
    word: first.slice(from),
    lineEnd: next,
    endTo: 5,
    endWord: "Press",
  };
  expect(await act(host, 1, { ...span, endWord: "Prass" })).toBe("moved");
  expect(await act(host, 1, span)).toBe("done");
  expect(await inFrame(() => String(window.getSelection()).replace(/\s+/g, " "), null)).toBe(
    "paragraph here Alpha Beta Gamma Press",
  );
});

/** Intent (the captain's answer on the review of FORK-57): a Talon scroll to a card's word scrolls the card's own page to it. */
test("scroll brings a word of the page to the top of the page's view, and a changed word refuses", async () => {
  const host = await mounted(
    `<div style="height:600px">space</div><p>Far away words</p><div style="height:3000px">more</div>`,
    "",
  );
  const lines = await read(host, 1);
  const at = lines.findIndex((line) => line.text === "Far away words");
  expect(at).toBeGreaterThanOrEqual(0);
  expect(await inFrame(() => window.scrollY, null)).toBe(0);
  expect(
    await act(host, 1, { act: "scroll", line: at, from: 0, to: 3, word: "Far", block: "start" }),
  ).toBe("done");
  expect(await inFrame(() => window.scrollY, null)).toBeGreaterThan(400);
  expect(await act(host, 1, { act: "scroll", line: at, from: 0, to: 3, word: "Nah" })).toBe(
    "moved",
  );
});

/**
 * Intent (FORK-909, the captain: "I can crown jury, for example, and that will move the screens area to the
 * ... J token"): crown, center and bottom put the word itself, not its paragraph's first line, at the top,
 * middle and bottom of the page's own list, each less the reading margin the window's cards keep: the
 * --space-6 token, 32 pixels on this list.
 */
test("crown, center and bottom put a word of a long paragraph at the top, middle and bottom of the page's list", async () => {
  const words = Array.from({ length: 50 }, (_, n) => `word${n}`).join(" ");
  const host = await mounted(
    `<div id="list" style="height:300px;overflow:auto;--space-6:32px"><div style="height:250px">space</div><p id="long">${words} jury ${words}</p><div style="height:900px">more</div></div>`,
    "",
  );
  const lines = await read(host, 1);
  const at = lines.findIndex((line) => line.text.includes(" jury "));
  expect(at).toBeGreaterThanOrEqual(0);
  const from = lines[at]?.text.indexOf("jury") ?? -1;
  /** The word's top, middle and bottom, and the list's top, in the page's pixels. */
  const measure = () =>
    inFrame(() => {
      const text = document.getElementById("long")?.firstChild as Text;
      const range = document.createRange();
      const start = text.data.indexOf("jury");
      range.setStart(text, start);
      range.setEnd(text, start + 4);
      const word = range.getBoundingClientRect();
      const list = document.getElementById("list") as HTMLElement;
      return {
        top: word.top,
        middle: (word.top + word.bottom) / 2,
        bottom: word.bottom,
        list: list.getBoundingClientRect().top + list.clientTop,
        page: window.scrollY,
      };
    }, null);
  const before = await measure();
  expect(before.top).toBeGreaterThan(before.list + 300);
  for (const [block, edge, place] of [
    ["start", "top", 32],
    ["center", "middle", 150],
    ["end", "bottom", 300 - 32],
  ] as const) {
    expect(
      await act(host, 1, { act: "scroll", line: at, from, to: from + 4, word: "jury", block }),
    ).toBe("done");
    const after = await measure();
    expect(Math.abs(after[edge] - (after.list + place))).toBeLessThanOrEqual(1);
    expect(after.page).toBe(0);
  }
});

/**
 * Intent (FORK-909, the same words, and docs/talon-door.md: crown, center and bottom put the word at the top,
 * middle or bottom of the page's own list): a word low in a tall text box goes there itself, not the box.
 * The box's rows are 20px of 16px type, so a row's edge sits at most 2px from its word's.
 */
test("crown, center and bottom put a word low in a tall text box, not the box, at the top, middle and bottom of the page's list", async () => {
  const rows = Array.from({ length: 20 }, (_, n) => (n === 12 ? "jury" : `row${n}`));
  const host = await mounted(
    `<div id="list" style="height:300px;overflow:auto;--space-6:32px"><div style="height:400px">space</div><textarea id="box" style="display:block;border:0;padding:0;font:16px/20px monospace;height:400px;width:200px;resize:none">${rows.join("\n")}</textarea><div style="height:900px">more</div></div>`,
    "",
  );
  // The box's top at the list's top, so its row 12 shows at 240px down the list.
  await inFrame(() => {
    (document.getElementById("list") as HTMLElement).scrollTop = 400;
  }, null);
  const lines = await read(host, 1);
  const at = lines.findIndex((line) => line.field !== 0 && line.text === "jury");
  expect(at).toBeGreaterThanOrEqual(0);
  /** Row 12's top, middle and bottom, and the list's top, in the page's pixels. */
  const measure = () =>
    inFrame(() => {
      const box = document.getElementById("box") as HTMLTextAreaElement;
      const list = document.getElementById("list") as HTMLElement;
      const top = box.getBoundingClientRect().top + 12 * 20 - box.scrollTop;
      return {
        top,
        middle: top + 10,
        bottom: top + 20,
        list: list.getBoundingClientRect().top + list.clientTop,
        page: window.scrollY,
      };
    }, null);
  const before = await measure();
  expect(before.top - before.list).toBe(240);
  for (const [block, edge, place, near] of [
    ["start", "top", 32, 2],
    ["center", "middle", 150, 1],
    ["end", "bottom", 300 - 32, 2],
  ] as const) {
    expect(
      await act(host, 1, { act: "scroll", line: at, from: 0, to: 4, word: "jury", block }),
    ).toBe("done");
    const after = await measure();
    expect(Math.abs(after[edge] - (after.list + place))).toBeLessThanOrEqual(near);
    expect(after.page).toBe(0);
  }
});

/**
 * Intent (FORK-909, the captain: "we will need to recalculate hats based on cursor position"): a read says
 * where the page's cursor is, as a line and a place in it: the caret of its focused text box, or the end
 * its selection was made toward; none while a secret box holds focus.
 */
test("a read says where the page's cursor is: a text box's caret or a selection's end, and never a secret box's", async () => {
  const host = await mounted(
    `<p id="plain">Plain paragraph here</p><textarea id="box">remove this word</textarea><input id="s" type="password" value="hunter">`,
    "",
  );
  const cursorOf = async (seq: number) => {
    const lines = await read(host, seq);
    const message = host.heard.find((m) => m.type === "hats-lines" && m.seq === seq);
    expect(frameMessageSchema.safeParse(message).success).toBe(true);
    return { lines, cursor: message?.cursor };
  };
  await inFrame(() => {
    const box = document.getElementById("box") as HTMLTextAreaElement;
    box.focus();
    box.setSelectionRange(7, 7);
  }, null);
  let { lines, cursor } = await cursorOf(1);
  expect(cursor).toEqual([lines.findIndex((line) => line.text === "remove this word"), 7]);
  await inFrame(() => {
    (document.activeElement as HTMLElement).blur();
    const text = document.getElementById("plain")?.firstChild as Text;
    // Made from character 16 back to 6, so the cursor is at 6.
    getSelection()?.setBaseAndExtent(text, 16, text, 6);
  }, null);
  ({ lines, cursor } = await cursorOf(2));
  expect(cursor).toEqual([lines.findIndex((line) => line.text === "Plain paragraph here"), 6]);
  await inFrame(() => (document.getElementById("s") as HTMLInputElement).focus(), null);
  ({ cursor } = await cursorOf(3));
  expect(cursor).toBeUndefined();
});

test("follow clicks the link around a word, and a word with no control says so", async () => {
  const host = await mounted();
  const lines = await read(host, 1);
  const at = lines.findIndex((line) => line.text.startsWith("Ship the"));
  const text = lines[at]?.text ?? "";
  const docs = text.indexOf("docs");
  expect(
    await act(host, 1, { act: "follow", line: at, from: docs, to: docs + 4, word: "docs" }),
  ).toBe("done");
  expect(await inFrame(() => (window as unknown as { clicks: number }).clicks, null)).toBe(1);
  expect(await act(host, 1, { act: "follow", line: at, from: 0, to: 4, word: "Ship" })).toBe(
    "none",
  );
});

test("chucking a word of a text box edits the box and the page hears an input; a changed word is refused", async () => {
  const host = await mounted();
  const lines = await read(host, 1);
  const at = lines.findIndex((line) => line.text === "remove this word");
  expect(
    await act(host, 1, { act: "edit", line: at, from: 7, to: 12, word: "this", text: "" }),
  ).toBe("done");
  expect(
    await inFrame(() => (document.getElementById("note") as HTMLTextAreaElement).value, null),
  ).toBe("remove word");
  expect(
    await inFrame(() => (window as unknown as { inputs: number }).inputs, null),
  ).toBeGreaterThan(0);
  // The same hat again: the box no longer holds the word where it was.
  expect(
    await act(host, 1, { act: "edit", line: at, from: 7, to: 12, word: "this", text: "" }),
  ).toBe("moved");
});

/** Intent (the review of FORK-57, build-now: pre, post and bring in a card's text box): a place between two characters takes a caret or an insertion, checked against the characters beside it. */
test("a caret and an insertion go between two characters of a text box, and changed characters beside them refuse", async () => {
  const host = await mounted();
  const lines = await read(host, 1);
  const at = lines.findIndex((line) => line.text === "remove this word");
  expect(await act(host, 1, { act: "caret", line: at, from: 6, to: 6, word: "e " })).toBe("done");
  expect(
    await inFrame(() => {
      const box = document.getElementById("note") as HTMLTextAreaElement;
      return [box.selectionStart, box.selectionEnd];
    }, null),
  ).toEqual([6, 6]);
  expect(await act(host, 1, { act: "caret", line: at, from: 6, to: 6, word: "xx" })).toBe("moved");
  expect(
    await act(host, 1, { act: "edit", line: at, from: 6, to: 6, word: "e ", text: " all" }),
  ).toBe("done");
  expect(
    await inFrame(() => (document.getElementById("note") as HTMLTextAreaElement).value, null),
  ).toBe("remove all this word");
  // Read-only words have no caret.
  const plain = lines.findIndex((line) => line.text === "Plain paragraph here");
  expect(await act(host, 1, { act: "caret", line: plain, from: 5, to: 5, word: "n " })).toBe(
    "moved",
  );
});

/** Intent (FORK-1366's part bare-hat-click, the captain: saying a hat alone clicks a text box too): follow on a word of a card's text box that holds text puts the caret at that word, and refuses changed text. */
test("follow on a word of a filled text box puts the caret at the word", async () => {
  const host = await mounted();
  const lines = await read(host, 1);
  const at = lines.findIndex((line) => line.text === "remove this word");
  // The app focuses a card's frame before it asks for a follow (actOnCardLine).
  document.querySelector("iframe")?.focus();
  expect(await act(host, 1, { act: "follow", line: at, from: 7, to: 11, word: "this" })).toBe(
    "done",
  );
  expect(
    await inFrame(() => {
      const box = document.getElementById("note") as HTMLTextAreaElement;
      return [document.activeElement === box, box.selectionStart, box.selectionEnd];
    }, null),
  ).toEqual([true, 7, 7]);
  expect(await act(host, 1, { act: "follow", line: at, from: 7, to: 11, word: "that" })).toBe(
    "moved",
  );
});

/** Intent (the review of FORK-57, build-now: flash and highlight): the page measures the rectangles of a range of its own words. */
test("a place that names an end answers the rectangles of its characters", async () => {
  const host = await mounted();
  const lines = await read(host, 1);
  const at = lines.findIndex((line) => line.text === "Plain paragraph here");
  host.heard.length = 0;
  host.post({
    type: "hats-place",
    document: host.document(),
    seq: 1,
    at: [
      [at, 0, 5],
      [at, 0],
    ],
  });
  await expect.poll(() => host.heard.some((m) => m.type === "hats-placed")).toBe(true);
  const boxes = host.heard.find((m) => m.type === "hats-placed")?.boxes as number[][][];
  const line = lines[at] as Line;
  // Five characters of 16px monospace, about 9.6px each.
  expect(boxes[0]?.length).toBe(1);
  expect(boxes[0]?.[0]?.[0]).toBeCloseTo(line.left, 0);
  expect(boxes[0]?.[0]?.[2]).toBeGreaterThan(40);
  expect(boxes[0]?.[0]?.[2]).toBeLessThan(55);
  expect(boxes[1]).toEqual([]);
});

/** Intent (FORK-1422): Talon's flash and highlight, and a scroll to a word, land on the word itself when a card's text box is scrolled inside. */
test("the rectangles of a text box's words are where the words show, however far the box is scrolled", async () => {
  // Rows of 20px in a box that shows three of them, its first row's top at the body's 8px margin.
  const words = ["amber", "bronze", "copper", "denim", "ebony", "garnet", "hazel", "indigo"];
  const host = await mounted(
    `<textarea id="box" style="display:block;border:0;padding:0;line-height:20px;height:60px">${words.join("\n")}</textarea>`,
    "",
  );
  const scrollTo = (top: number) =>
    inFrame((to) => {
      const box = document.getElementById("box") as HTMLTextAreaElement;
      box.scrollTop = to;
      return box.scrollTop;
    }, top);
  /** The row of the box, from its top as it shows, that the middle of each word's rectangle is in. */
  const rows = async (seq: number, lines: Line[], asked: string[]) => {
    host.heard.length = 0;
    host.post({
      type: "hats-place",
      document: host.document(),
      seq,
      at: asked.map((word) => [lines.findIndex((line) => line.text === word), 0, word.length]),
    });
    await expect.poll(() => host.heard.some((m) => m.type === "hats-placed")).toBe(true);
    const boxes = host.heard.find((m) => m.type === "hats-placed")?.boxes as number[][][];
    return boxes.map(([rect]) =>
      Math.floor(((rect?.[1] ?? Number.NaN) + (rect?.[3] ?? 0) / 2 - 8) / 20),
    );
  };
  const top = await read(host, 1);
  expect(await rows(1, top, ["amber", "copper"])).toEqual([0, 2]);

  expect(await scrollTo(80)).toBe(80);
  const scrolled = await read(host, 2);
  expect(scrolled.map((line) => line.text)).toEqual(["ebony", "garnet", "hazel"]);
  expect(await rows(2, scrolled, ["ebony", "hazel"])).toEqual([0, 2]);

  // The box scrolls on before the page is read again: the words are measured where they are now.
  expect(await scrollTo(100)).toBe(100);
  expect(await rows(2, scrolled, ["garnet", "hazel"])).toEqual([0, 1]);
});

/**
 * Intent (FORK-909, the captain: "I can crown jury ... that will move the screens area to the center of the J
 * token"): Talon names the hats drawn when its phrase began, so after crown scrolls the page the window
 * measures the word in that read, which a newer read may have replaced; the page answers while the word
 * still reads as it did, and nothing once it changed.
 */
test("a place in an earlier read answers its rectangles while its words read as they did, and none once they changed", async () => {
  const host = await mounted(`<p id="one">Alpha beta</p>`, "");
  const first = await read(host, 1);
  await read(host, 2);
  const at = first.findIndex((line) => line.text === "Alpha beta");
  const boxesOf = async () => {
    host.heard.length = 0;
    host.post({ type: "hats-place", document: host.document(), seq: 1, at: [[at, 0, 5]] });
    await expect.poll(() => host.heard.some((m) => m.type === "hats-placed")).toBe(true);
    const boxes = host.heard.find((m) => m.type === "hats-placed")?.boxes as number[][][];
    return boxes[0];
  };
  const kept = await boxesOf();
  // Five characters of 16px monospace, about 9.6px each, where the read put the line.
  expect(kept?.length).toBe(1);
  expect(kept?.[0]?.[0]).toBeCloseTo(first[at]?.left ?? -1, 0);
  expect(kept?.[0]?.[2]).toBeGreaterThan(40);
  expect(kept?.[0]?.[2]).toBeLessThan(55);
  await inFrame(() => {
    const text = document.querySelector("#one")?.firstChild as Text;
    text.data = "Omega beta";
  }, null);
  expect(await boxesOf()).toEqual([]);
});

test("read-only text cannot be edited, and an act for a read the page did not make is refused", async () => {
  const host = await mounted();
  const lines = await read(host, 3);
  const at = lines.findIndex((line) => line.text === "Plain paragraph here");
  expect(
    await act(host, 3, { act: "edit", line: at, from: 0, to: 6, word: "Plain", text: "" }),
  ).toBe("locked");
  expect(await act(host, 2, { act: "take", line: at, from: 0, to: 5, word: "Plain" })).toBe(
    "moved",
  );
});

test("each hat's place is the middle of its character, and a line scrolled out of the view is not read", async () => {
  const host = await mounted();
  const lines = await read(host, 1);
  const at = lines.findIndex((line) => line.text === "Plain paragraph here");
  host.heard.length = 0;
  host.post({
    type: "hats-place",
    document: host.document(),
    seq: 1,
    at: [
      [at, 0],
      [at, 999],
    ],
  });
  await expect.poll(() => host.heard.some((m) => m.type === "hats-placed")).toBe(true);
  const points = host.heard.find((m) => m.type === "hats-placed")?.points as (
    | [number, number]
    | null
  )[];
  const line = lines[at] as Line;
  // The first character's middle is half a character of 16px monospace past the line's left edge.
  expect(points[0]?.[0]).toBeGreaterThan(line.left + 3);
  expect(points[0]?.[0]).toBeLessThan(line.left + 12);
  expect(points[1]).toBeNull();
  host.heard.length = 0;
  host.post({
    type: "hats-read",
    document: host.document(),
    seq: 2,
    view: { left: 0, top: 0, right: 420, bottom: 30 },
  });
  await expect.poll(() => host.heard.some((m) => m.type === "hats-lines")).toBe(true);
  const reply = host.heard.find((m) => m.type === "hats-lines");
  const top = ((reply?.lines ?? []) as Line[]).map((l) => l.text);
  expect(top).toEqual(["Release notes"]);
});

const dropped = (lines: Line[], text: string) => lines.find((line) => line.text.trim() === text);

test("a button or chip inside a paragraph or row splits it into runs that each keep their own identity", async () => {
  const host = await mounted(
    `<p>Press <button type="button">Go</button> now</p>
     <table><tr><td>One</td><td><button type="button">chip</button></td><td>Two</td></tr></table>`,
    "",
  );
  const lines = await read(host, 1);
  const press = dropped(lines, "Press");
  const now = dropped(lines, "now");
  const one = dropped(lines, "One");
  const two = dropped(lines, "Two");
  expect(press && now && one && two).toBeTruthy();
  expect([press?.owner, press?.base]).not.toEqual([now?.owner, now?.base]);
  expect([one?.owner, one?.base]).not.toEqual([two?.owner, two?.base]);
});

test("a line break is a space between two words, and an email box is neither read nor placed", async () => {
  const host = await mounted(
    `<p>one<br>two</p><input type="email" value="mail box here"><input type="text" value="plain box">`,
    "",
  );
  const lines = await read(host, 1);
  expect(lines.map((line) => line.text)).toContain("one two");
  expect(lines.map((line) => line.text)).not.toContain("mail box here");
  expect(lines.map((line) => line.text)).toContain("plain box");
});

test("each piece of a row is clipped by its own cell, so a hidden first cell does not hide the rest", async () => {
  const host = await mounted(
    `<table style="table-layout:fixed;width:400px"><tr><td style="width:20px;overflow:hidden;white-space:nowrap">VeryLongHiddenCellText</td><td>Visible words</td></tr></table>`,
    "",
  );
  const lines = await read(host, 1);
  const row = lines.find((line) => line.text.includes("Visible words"));
  expect(row).toBeTruthy();
  expect(row?.text.slice(row.from, row.to)).toContain("Visible words");
});

test("a long page read at its end still gives the words that show", async () => {
  const rows = Array.from({ length: 3000 }, (_, at) => `<p>row ${at}</p>`).join("");
  const host = await mounted(rows, "");
  await inFrame(() => window.scrollTo(0, 1_000_000), null);
  const lines = await read(host, 1);
  expect(lines.some((line) => line.text === "row 2999")).toBe(true);
  expect(lines.some((line) => line.text === "row 0")).toBe(false);
});

test("a text node rewritten in place makes its hat's word moved", async () => {
  const host = await mounted(`<p id="plain">Plain paragraph here</p>`, "");
  const lines = await read(host, 1);
  const at = lines.findIndex((line) => line.text === "Plain paragraph here");
  await inFrame(() => {
    (document.getElementById("plain")?.firstChild as Text).data = "Other paragraph here";
  }, null);
  expect(await act(host, 1, { act: "take", line: at, from: 0, to: 5, word: "Plain" })).toBe(
    "moved",
  );
});

test("the page says when it scrolled or changed after a read, and its own measuring says nothing", async () => {
  const host = await mounted(`<p id="plain">Plain</p><textarea id="box">some words</textarea>`, "");
  await read(host, 1);
  // Reading a page with a text box lays out a measuring copy; that is no change of the page.
  await new Promise((done) => setTimeout(done, 500));
  expect(host.heard.some((m) => m.type === "hats-moved")).toBe(false);
  await inFrame(() => {
    (document.getElementById("plain") as HTMLElement).textContent = "Changed";
  }, null);
  await expect.poll(() => host.heard.some((m) => m.type === "hats-moved")).toBe(true);
});

test("an edit goes into the box the hat names even when another box holds focus, and a bring goes into the focused box only", async () => {
  const host = await mounted(
    `<textarea id="a">remove this word</textarea><textarea id="b">other box</textarea><input id="s" type="password" value="hunter">`,
    "",
  );
  const lines = await read(host, 1);
  const at = lines.findIndex((line) => line.text === "remove this word");
  await inFrame(() => (document.getElementById("b") as HTMLTextAreaElement).focus(), null);
  expect(
    await act(host, 1, { act: "edit", line: at, from: 7, to: 12, word: "this", text: "" }),
  ).toBe("done");
  const values = () =>
    inFrame(
      () => [
        (document.getElementById("a") as HTMLTextAreaElement).value,
        (document.getElementById("b") as HTMLTextAreaElement).value,
      ],
      null,
    );
  expect(await values()).toEqual(["remove word", "other box"]);
  await inFrame(() => {
    const box = document.getElementById("b") as HTMLTextAreaElement;
    (window as unknown as { inputs: number }).inputs = 0;
    box.addEventListener("input", () => {
      (window as unknown as { inputs: number }).inputs += 1;
    });
    box.focus();
    box.setSelectionRange(5, 5);
  }, null);
  expect(await act(host, 2, { act: "insert", line: 0, from: 0, to: 0, word: "X", text: "X" })).toBe(
    "done",
  );
  expect((await values())[1]).toBe("otherX box");
  expect(await inFrame(() => (window as unknown as { inputs: number }).inputs, null)).toBe(1);
  await inFrame(() => (document.getElementById("s") as HTMLInputElement).focus(), null);
  expect(await act(host, 3, { act: "insert", line: 0, from: 0, to: 0, word: "X", text: "X" })).toBe(
    "none",
  );
  expect(await inFrame(() => (document.getElementById("s") as HTMLInputElement).value, null)).toBe(
    "hunter",
  );
});

test("white space between two inline elements keeps their words apart, and a preformatted line made of spans keeps its newline", async () => {
  const host = await mounted(
    `<p><b>Ship</b> <a href="#x">docs</a></p><pre><span>first</span>\n<span>second</span></pre>`,
    "",
  );
  const lines = await read(host, 1);
  expect(lines.map((line) => line.text)).toEqual(["Ship docs", "first", "second"]);
});

test("white space between blocks opens no run of its own, so the text after it keeps the first run's identity", async () => {
  const host = await mounted(`<div>one</div> <div>two</div>tail`, "");
  const lines = await read(host, 1);
  const tail = lines.find((line) => line.text.startsWith("tail"));
  expect(tail?.base).toBe(0);
});

test("bare words inside a closed details are not read", async () => {
  const host = await mounted(
    `<details style="font:16px monospace"><summary>Summary</summary>plain words</details>`,
    "",
  );
  expect((await read(host, 1)).map((line) => line.text)).toEqual(["Summary"]);
});

test("a link scrolled out of a showing paragraph leaves the line's text whole", async () => {
  const host = await mounted(
    `<p style="margin:0;font:16px/20px monospace;width:160px"><a href="#x">first link</a> and then the rest of the paragraph goes on</p><div style="height:3000px"></div>`,
    "",
  );
  const whole = (await read(host, 1)).map((line) => line.text);
  await inFrame(() => window.scrollTo(0, 40), null);
  const scrolled = (await read(host, 2)).map((line) => line.text);
  expect(scrolled).toEqual(whole);
  expect(whole.join(" ")).toContain("first link and then");
});

test("a frame that reports more lines than the limit sends the limit, in a message the window's schema takes", async () => {
  const cells = Array.from(
    { length: FRAME_HATS_LINES_MAX + 200 },
    () => `<span style="display:inline-block;width:8px;height:4px;overflow:hidden">x</span>`,
  ).join("");
  const host = await mounted(`<div style="font-size:4px;line-height:4px">${cells}</div>`, "");
  const lines = await read(host, 1);
  expect(lines).toHaveLength(FRAME_HATS_LINES_MAX);
  expect(
    frameMessageSchema.safeParse(host.heard.find((m) => m.type === "hats-lines")).success,
  ).toBe(true);
});

test("a line longer than the limit keeps its first characters", async () => {
  const host = await mounted(`<p>${"word ".repeat(FRAME_HATS_LINE_MAX)}</p>`, "");
  const lines = await read(host, 1);
  expect(lines.map((line) => line.text.length)).toEqual([FRAME_HATS_LINE_MAX]);
  expect(
    frameMessageSchema.safeParse(host.heard.find((m) => m.type === "hats-lines")).success,
  ).toBe(true);
});

test("words inside a closed details are not read, and the summary is", async () => {
  const host = await mounted(
    `<details><summary>Summary</summary><p>hidden words</p></details>`,
    "",
  );
  const texts = (await read(host, 1)).map((line) => line.text);
  expect(texts).toContain("Summary");
  expect(texts).not.toContain("hidden words");
});

test("each read arms one move message: the next scroll or change sends it, and a second change sends nothing until the next read", async () => {
  const host = await mounted(`<div style="height:3000px"><p id="plain">Plain</p></div>`, "");
  const moved = () => host.heard.filter((m) => m.type === "hats-moved").length;
  await read(host, 1);
  await inFrame(() => window.scrollTo(0, 200), null);
  await expect.poll(moved).toBe(1);
  await inFrame(() => {
    (document.getElementById("plain") as HTMLElement).textContent = "Changed";
  }, null);
  await new Promise((done) => setTimeout(done, 500));
  expect(moved()).toBe(1);
  await read(host, 2);
  await inFrame(() => {
    (document.getElementById("plain") as HTMLElement).textContent = "Changed again";
  }, null);
  await expect.poll(moved).toBe(2);
});

test("typing in a text box after a read sends one move message, though no node changed", async () => {
  const host = await mounted(`<input id="box" type="text" value="first">`, "");
  const moved = () => host.heard.filter((m) => m.type === "hats-moved").length;
  await read(host, 1);
  await inFrame(() => {
    const box = document.getElementById("box") as HTMLInputElement;
    box.value = "first second";
    box.dispatchEvent(new Event("input", { bubbles: true }));
  }, null);
  await expect.poll(moved).toBe(1);
});

test("a picture that finishes loading after a read sends one move message", async () => {
  const host = await mounted(`<p>Words</p><img id="pic" alt="" width="10" height="10">`, "");
  const moved = () => host.heard.filter((m) => m.type === "hats-moved").length;
  await read(host, 1);
  await inFrame(() => {
    (document.getElementById("pic") as HTMLElement).dispatchEvent(new Event("load"));
  }, null);
  await expect.poll(moved).toBe(1);
});

/** Intent (FORK-1423): in a one-line text box of a card scrolled sideways, each hat sits over the word it names, and flash and highlight follow. Where a word really is comes from Chromium's own caret lookup, never from the copy the page measures in. */
for (const [name, dir, scrolled] of [
  ["part way", "ltr", 200],
  ["to its end", "ltr", 10_000],
  ["part way, in a box written from right to left", "rtl", -200],
] as const)
  test(`the words of a one-line box scrolled ${name} are the ones that show, and are placed and measured where they show`, async () => {
    const words =
      "alpha bravo charlie delta echo foxtrot golf hotel india juliet kilo lima mike november oscar papa";
    // The padding hides about three characters on each side: Chromium cuts the words off at it.
    const host = await mounted(
      `<input id="box" type="text" dir="${dir}" style="font:16px monospace;width:224px;box-sizing:border-box;border:1px solid;padding:4px 32px" value="${words}">`,
      "",
    );
    /** The place in the box's text that Chromium puts a caret for a click at each `x`. */
    const carets = (at: number[]) =>
      inFrame((all) => {
        const box = document.getElementById("box") as HTMLInputElement;
        const edge = box.getBoundingClientRect();
        return all.map((x) => {
          const found = document.caretPositionFromPoint(x, edge.top + edge.height / 2);
          return found?.offsetNode === box ? found.offset : -1;
        });
      }, at);
    const sight = await inFrame((to) => {
      const box = document.getElementById("box") as HTMLInputElement;
      box.scrollLeft = to;
      const edge = box.getBoundingClientRect();
      return { scrolled: box.scrollLeft, left: edge.left + 33, right: edge.right - 33 };
    }, scrolled);
    expect(Math.abs(sight.scrolled)).toBeGreaterThan(100);

    const [line, ...more] = await read(host, 1);
    expect(more).toEqual([]);
    if (!line) throw new Error("the box was not read");
    const ends = (await carets([sight.left + 1, sight.right - 1])).sort((a, b) => a - b);
    expect(Math.abs(line.from - (ends[0] ?? Number.NaN))).toBeLessThanOrEqual(1);
    expect(Math.abs(line.to - (ends[1] ?? Number.NaN))).toBeLessThanOrEqual(1);

    // One hat over each character that shows, then the first whole word that shows, then the whole line.
    const shown = Array.from({ length: line.to - line.from }, (_, n) => line.from + n);
    const start = words.indexOf(" ", line.from) + 1;
    const end = words.indexOf(" ", start);
    host.heard.length = 0;
    host.post({
      type: "hats-place",
      document: host.document(),
      seq: 1,
      at: [...shown.map((at) => [0, at]), [0, start, end], [0, 0, words.length]],
    });
    await expect.poll(() => host.heard.some((m) => m.type === "hats-placed")).toBe(true);
    const placed = host.heard.find((m) => m.type === "hats-placed");
    const points = placed?.points as [number, number][];
    // A little before a character's middle, a caret goes before that character.
    expect(await carets(points.slice(0, shown.length).map(([x]) => x - 2))).toEqual(shown);
    const boxes = placed?.boxes as number[][][];
    const [word] = boxes[shown.length] ?? [];
    const [whole] = boxes[shown.length + 1] ?? [];
    const [left = Number.NaN, , width = Number.NaN] = word ?? [];
    expect(await carets([left + 2, left + width - 2])).toEqual([start, end]);
    // Chromium rounds how far a box scrolls up to a whole pixel, so at its end the line may stop just short of the edge.
    const [from = Number.NaN, , span = Number.NaN] = whole ?? [];
    expect(Math.abs(from - sight.left)).toBeLessThan(1);
    expect(Math.abs(from + span - sight.right)).toBeLessThan(1);
  });

/** Intent (the captain's plan for empty-box hats): a card's empty text box is a line of its own that a hat names, and a secret box is named without its value read. */
const EMPTY_BOXES = `
  <input id="named" type="text" placeholder="Search the notes" value="">
  <input id="plain" type="text" aria-label="Project title" value="">
  <textarea id="bare"></textarea>
  <input id="locked" type="password" value="hunter two">
  <input id="readonly" type="text" readonly value="">`;

type EmptyLine = Line & { empty?: string; secret?: boolean };

test("an empty box is a line of its own: its hint, else its name, and the answer bare leaves a box with none out", async () => {
  const host = await mounted(EMPTY_BOXES, "");
  const lines = (await read(host, 1, "name")) as EmptyLine[];
  const named = lines.filter((line) => line.empty && line.empty !== "tag");
  expect(named.map((line) => [line.text, line.empty])).toEqual([
    ["Search the notes", "hint"],
    ["Project title", "name"],
  ]);
  const tags = (await read(host, 2, "tag")) as EmptyLine[];
  // Under the tag answer the Project title box wears its one-letter tag, never the name.
  expect(tags.find((line) => line.text === "p" && line.empty === "tag")).toBeDefined();
  expect(tags.find((line) => line.text === "Project title")).toBeUndefined();
  const bare = (await read(host, 3, "bare")) as EmptyLine[];
  expect(bare.filter((line) => line.empty === "name" || line.empty === "tag")).toEqual([]);
  expect(bare.find((line) => line.empty === "hint")?.text).toBe("Search the notes");
});

test("a secret box is named but never read, and taking an empty box puts the caret in it", async () => {
  const host = await mounted(EMPTY_BOXES, "");
  const lines = (await read(host, 1, "name")) as EmptyLine[];
  expect(JSON.stringify(host.heard)).not.toContain("hunter");
  const secret = lines.find((line) => line.secret);
  expect(secret?.field).toBe(2);
  const named = lines.findIndex((line) => line.empty === "hint");
  await inFrame(() => {
    const heardFocus: string[] = [];
    (window as unknown as { log: string[] }).log = heardFocus;
    document.addEventListener(
      "focusin",
      (event) => heardFocus.push(`focusin:${(event.target as HTMLElement).id}`),
      true,
    );
  }, null);
  expect(await act(host, 1, { act: "take", line: named, from: 0, to: 0, word: "" })).toBe("done");
  expect(await inFrame(() => (window as unknown as { log: string[] }).log, null)).toContain(
    "focusin:named",
  );
  const at = lines.indexOf(secret as EmptyLine);
  expect(await act(host, 1, { act: "edit", line: at, from: 0, to: 0, word: "", text: "x" })).toBe(
    "locked",
  );
  expect(
    await inFrame(() => (document.getElementById("locked") as HTMLInputElement).value, null),
  ).toBe("hunter two");
});

/** Intent (FORK-928 review, finding f-card-box-scroll-margin): crown on a card's empty box keeps the same reading margin as crown on a word, the --space-6 token, 32 pixels on this list. */
test("crown on an empty box puts the box at the top of the page's list, less the reading margin", async () => {
  const host = await mounted(
    `<div id="list" style="height:300px;overflow:auto;--space-6:32px"><div style="height:250px">space</div><input id="box" aria-label="Street address"><div style="height:900px">more</div></div>`,
    "",
  );
  const lines = (await read(host, 1, "name")) as EmptyLine[];
  const at = lines.findIndex((line) => line.empty === "name");
  expect(at).toBeGreaterThanOrEqual(0);
  expect(
    await act(host, 1, { act: "scroll", line: at, from: 0, to: 0, word: "", block: "start" }),
  ).toBe("done");
  const gap = await inFrame(() => {
    const list = document.getElementById("list") as HTMLElement;
    const box = document.getElementById("box") as HTMLElement;
    return box.getBoundingClientRect().top - (list.getBoundingClientRect().top + list.clientTop);
  }, null);
  expect(Math.abs(gap - 32)).toBeLessThanOrEqual(1);
});

test("follow on an empty box's hat puts the caret in the box, as take does", async () => {
  const host = await mounted(EMPTY_BOXES, "");
  const lines = (await read(host, 1, "name")) as EmptyLine[];
  const named = lines.findIndex((line) => line.empty === "hint");
  await inFrame(() => {
    const heardFocus: string[] = [];
    (window as unknown as { log: string[] }).log = heardFocus;
    document.addEventListener(
      "focusin",
      (event) => heardFocus.push(`focusin:${(event.target as HTMLElement).id}`),
      true,
    );
  }, null);
  expect(await act(host, 1, { act: "follow", line: named, from: 0, to: 0, word: "" })).toBe("done");
  expect(await inFrame(() => (window as unknown as { log: string[] }).log, null)).toContain(
    "focusin:named",
  );
});

test("a box named by two aria-labelledby ids, one holding the letter s, shows both names", async () => {
  const host = await mounted(
    `<span id="first">Street</span><span id="second">address</span><input id="addr" type="text" aria-labelledby="first second" value="">`,
    "",
  );
  const lines = (await read(host, 1, "name")) as EmptyLine[];
  expect(lines.find((line) => line.empty === "name")?.text).toBe("Street address");
});

/** Intent (the captain's direction that a fork feature ships behind a switch he can turn off): with Hats on empty boxes off, a card's page reads no empty box, secret or not, and still reads its text. */
test("with the empty-box switch off a card's page reads no empty box", async () => {
  const host = await mounted(`<p>alpha beta</p>${EMPTY_BOXES}`, "");
  const lines = (await read(host, 1, "off")) as EmptyLine[];
  expect(lines.map((line) => line.text)).toEqual(["alpha beta"]);
  expect(lines.filter((line) => line.empty || line.secret)).toEqual([]);
});

/** Intent (the bug the PR 277 port's live pictures showed, where an empty box's hat sat left of its centered hint): a card's hint centered with ::placeholder is measured where the box draws it. */
test("a card's hint centered by its ::placeholder style is measured where the box draws it", async () => {
  const box = "font:16px monospace;width:300px;padding:4px;border:1px solid;display:block";
  const host = await mounted(
    `<style>#mid::placeholder { text-align: center; }</style>` +
      `<textarea id="mid" placeholder="Say something" style="${box}"></textarea>` +
      `<textarea id="start" placeholder="Say something" style="${box}"></textarea>`,
    "",
  );
  const lines = (await read(host, 1, "name")) as EmptyLine[];
  const hints = lines.filter((line) => line.empty === "hint").map((line) => line.left);
  const context = document.createElement("canvas").getContext("2d") as CanvasRenderingContext2D;
  context.font = "16px monospace";
  const half = (300 - context.measureText("Say something").width) / 2;
  expect(hints).toHaveLength(2);
  expect(Math.abs((hints[0] ?? 0) - (hints[1] ?? 0) - half)).toBeLessThan(1.5);
});

test("a disabled empty box wears no hat, as it cannot take the caret", async () => {
  const host = await mounted(
    `<input id="off" type="text" placeholder="Not here" disabled value=""><input id="on" type="text" placeholder="Here" value="">`,
    "",
  );
  const lines = (await read(host, 1, "name")) as EmptyLine[];
  expect(lines.filter((line) => line.empty).map((line) => line.text)).toEqual(["Here"]);
});

/** Intent (the review of FORK-928): fold and unfold on a card's empty box fold the section the box sits in, and a box in no section says so. */
test("fold on an empty box closes and opens the details section around it", async () => {
  const host = await mounted(
    `<details id="part" open><summary>Part</summary><input id="in" type="text" placeholder="Search the notes" value=""></details>` +
      `<input id="out" type="text" placeholder="Search elsewhere" value="">`,
    "",
  );
  const lines = (await read(host, 1, "name")) as EmptyLine[];
  const inside = lines.findIndex((line) => line.text === "Search the notes");
  const outside = lines.findIndex((line) => line.text === "Search elsewhere");
  const open = () =>
    inFrame(() => (document.getElementById("part") as HTMLDetailsElement).open, null);
  expect(
    await act(host, 1, { act: "fold", line: inside, from: 0, to: 0, word: "", open: false }),
  ).toBe("done");
  expect(await open()).toBe(false);
  expect(
    await act(host, 1, { act: "fold", line: inside, from: 0, to: 0, word: "", open: true }),
  ).toBe("done");
  expect(await open()).toBe(true);
  expect(await act(host, 1, { act: "fold", line: outside, from: 0, to: 0, word: "" })).toBe("none");
});

/** Intent (the review of FORK-928): a secret box's hat stays where its hint is drawn while its hidden value is scrolled. */
test("a secret box's hat does not move with its hidden value's scroll", async () => {
  const host = await mounted(
    `<input id="long" type="password" placeholder="Passphrase" style="font:16px monospace;width:120px" value="${"x".repeat(120)}">`,
    "",
  );
  const before = (await read(host, 1, "name")) as EmptyLine[];
  const scrolled = await inFrame(() => {
    const box = document.getElementById("long") as HTMLInputElement;
    box.scrollLeft = 200;
    return box.scrollLeft;
  }, null);
  expect(scrolled).toBeGreaterThan(0);
  const after = (await read(host, 2, "name")) as EmptyLine[];
  const place = (lines: EmptyLine[]) =>
    lines.filter((line) => line.secret).map(({ left, top }) => [left, top]);
  expect(place(before)).toHaveLength(1);
  expect(place(after)).toEqual(place(before));
});

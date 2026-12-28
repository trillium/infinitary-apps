import { anonMasker } from "@shared/fork_anonMask";
import { FRAME_BRIDGE_VERSION, type FrameMessage } from "@shared/plugins/bridge";
import { frameCsp } from "@shared/plugins/containment";
import { buildFrameDocument } from "@shared/plugins/frameDocument";
import { afterEach, expect, test } from "vitest";
import { commands, userEvent } from "vitest/browser";
import { cardStylesheet } from "../../src/renderer/src/cards/prototypeSrcdoc";
import { setAnonOn, setAnonRules } from "../../src/renderer/src/fork_anon/anonState";
import { startWindowAnon } from "../../src/renderer/src/fork_anon/anonWindow";
import { FrameAnon } from "../../src/renderer/src/fork_anon/frameAnon";

/**
 * The ask: an anon mode that hides account names and email addresses in the
 * window, its cards and its panels, so a screenshot can be shared, while
 * what a person types and sends stays as written (docs/fork_anon-mode.md). The
 * window's masker runs on this page's own document; a card's body goes
 * through the real bridge, frame document and card stylesheet in a sandboxed
 * frame, answered by the window's own `FrameAnon`. Stand-in names only.
 */

const SOURCES = {
  signInNames: [
    { signIn: "sharedclaude1@example.com", name: "Account 1" },
    { signIn: "sharedclaude2@example.com", name: "Account 2" },
  ],
  accounts: [],
  quotaRows: [],
  forgeLogins: ["kfarrow"],
  commitIdentities: [],
  integrationAccounts: [],
  computers: [],
};

afterEach(() => {
  setAnonOn(false);
  document.body.replaceChildren();
});

/** Waits a turn of the page's tasks, after which a mutation observer's answer has run. */
const settled = () => new Promise((done) => setTimeout(done, 0));

test("the window draws names as stand-ins, keeps what a person types, and puts every word back when stopped", async () => {
  document.body.innerHTML = `
    <p id="line">sharedclaude2@example.com ran low, so crew work moved to sharedclaude1.</p>
    <button id="who" title="Signed in as sharedclaude1@example.com">kfarrow</button>
    <textarea id="typed">Send it to sharedclaude1@example.com</textarea>
    <div id="editing" contenteditable="true">kfarrow is typing</div>`;
  let rules = anonMasker({
    addresses: [{ find: "sharedclaude1@example.com", as: "Account 1" }],
    words: [{ find: "kfarrow", as: "•••" }],
  });
  const heard = new Set<() => void>();
  const stop = startWindowAnon(
    document,
    (text) => rules(text),
    (listener) => {
      heard.add(listener);
      return () => heard.delete(listener);
    },
  );
  const text = (id: string) => document.getElementById(id)?.textContent;

  expect(text("line")).toBe("•••@••• ran low, so crew work moved to sharedclaude1.");
  expect(document.getElementById("who")?.title).toBe("Signed in as Account 1");
  expect(text("who")).toBe("•••");
  expect((document.getElementById("typed") as HTMLTextAreaElement).value).toBe(
    "Send it to sharedclaude1@example.com",
  );
  expect(text("editing")).toBe("kfarrow is typing");

  // A component drawing new words, and words added later, are masked before they paint.
  const line = document.getElementById("line")?.firstChild as Text;
  line.data = "kfarrow signed in";
  const added = document.createElement("span");
  added.textContent = "sharedclaude1@example.com";
  document.body.append(added);
  await settled();
  expect(text("line")).toBe("••• signed in");
  expect(added.textContent).toBe("Account 1");

  // New names, from a record read after the start, redraw what is shown.
  rules = anonMasker({
    addresses: [{ find: "sharedclaude1@example.com", as: "Account 1" }],
    words: [
      { find: "kfarrow", as: "•••" },
      { find: "signed", as: "Account 9" },
    ],
  });
  for (const listener of heard) listener();
  expect(text("line")).toBe("••• Account 9 in");

  stop();
  expect(text("line")).toBe("kfarrow signed in");
  expect(document.getElementById("who")?.title).toBe("Signed in as sharedclaude1@example.com");
  expect(text("who")).toBe("kfarrow");
  expect(added.textContent).toBe("sharedclaude1@example.com");
});

const FRAME = "anon-card";

const BODY = `
  <p id="line">sharedclaude2@example.com ran low, so crew work moved to sharedclaude1.</p>
  <p id="who" title="Opened by kfarrow">Opened by kfarrow</p>
  <div data-inf-copy id="draft"><p>Hi,</p><p>Write to sharedclaude1@example.com.</p></div>
  <textarea id="typed">kfarrow</textarea>
  <p id="later"></p>`;

/** The body's own script, which draws a name after the page has loaded. */
const SCRIPT = `window.drawLater = function () {
  document.getElementById("later").textContent = "Moved to sharedclaude2@example.com";
};`;

async function scriptHash(script: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(script));
  return `sha256-${btoa(String.fromCharCode(...new Uint8Array(digest)))}`;
}

/** The card in its frame, its anon mode answered as a card's mount answers it. */
async function mount(): Promise<{ waiting: boolean[] }> {
  const frameDocument = buildFrameDocument({
    csp: frameCsp([await scriptHash(SCRIPT)]),
    theme: "dark",
    style: cardStylesheet(),
    html: BODY,
    script: SCRIPT,
  });
  const frame = document.createElement("iframe");
  frame.name = FRAME;
  frame.title = FRAME;
  frame.setAttribute("sandbox", "allow-scripts");
  frame.style.cssText = "width:600px;height:420px;border:0";
  const waiting: boolean[] = [];
  const anon = new FrameAnon((now) => waiting.push(now));
  let documentId: unknown;
  addEventListener("message", (event) => {
    if (event.source !== frame.contentWindow) return;
    const data = event.data as FrameMessage;
    if (data.type === "ready") {
      documentId = data.document;
      frame.contentWindow?.postMessage(
        { fm: FRAME_BRIDGE_VERSION, type: "initialize", document: documentId },
        "*",
      );
      anon.born((message) =>
        frame.contentWindow?.postMessage(
          { ...message, fm: FRAME_BRIDGE_VERSION, document: documentId },
          "*",
        ),
      );
    } else if (data.type === "anon-text") anon.answer(data);
    else if (data.type === "anon-marked") anon.marked();
  });
  frame.srcdoc = frameDocument;
  document.body.replaceChildren(frame);
  return { waiting };
}

function inFrame<T>(read: () => T): Promise<T> {
  return commands.evaluateInFrame(FRAME, read.toString()) as Promise<T>;
}

const modifier = navigator.platform.includes("Mac") ? "Meta" : "Control";

/** The clipboard's plain text, read back by pasting into a field of the test's own. */
async function pasted(): Promise<string | undefined> {
  const sink = document.createElement("div");
  sink.contentEditable = "true";
  sink.style.cssText = "position:fixed;left:0;bottom:0;width:240px;height:40px";
  document.body.append(sink);
  let read: string | undefined;
  sink.addEventListener(
    "paste",
    (event) => {
      read = event.clipboardData?.getData("text/plain");
      event.preventDefault();
    },
    { once: true },
  );
  sink.focus();
  await userEvent.keyboard(`{${modifier}>}v{/${modifier}}`);
  await expect.poll(() => read).toBeDefined();
  sink.remove();
  return read;
}

const shown = () =>
  inFrame(() => ({
    line: document.getElementById("line")?.textContent,
    who: document.getElementById("who")?.textContent,
    title: document.getElementById("who")?.title,
    typed: (document.getElementById("typed") as HTMLTextAreaElement | null)?.value,
    later: document.getElementById("later")?.textContent,
  }));

test("a card's page draws names as stand-ins from its first paint, and as written once anon mode is off", async () => {
  setAnonRules(SOURCES);
  setAnonOn(true);
  const { waiting } = await mount();

  await expect.poll(shown).toEqual({
    line: "Account 2 ran low, so crew work moved to Account 1.",
    who: "Opened by •••",
    title: "Opened by •••",
    typed: "kfarrow",
    later: "",
  });
  // The frame stays unseen from its birth until the page wrote its first answer.
  expect(waiting).toEqual([true, false]);

  await inFrame(() => (window as unknown as { drawLater: () => void }).drawLater());
  await expect.poll(async () => (await shown()).later).toBe("Moved to Account 2");

  // The bridge's Copy takes the block's words as written, while the block shows the stand-in.
  expect(await inFrame(() => document.getElementById("draft")?.innerText)).toContain(
    "Write to Account 1.",
  );
  await commands.clickInFrame(FRAME, "#draft > [data-inf-copy-button]", { x: 0.5, y: 0.5 });
  expect(await pasted()).toBe("Hi,\n\nWrite to sharedclaude1@example.com.");

  setAnonOn(false);
  await expect.poll(shown).toEqual({
    line: "sharedclaude2@example.com ran low, so crew work moved to sharedclaude1.",
    who: "Opened by kfarrow",
    title: "Opened by kfarrow",
    typed: "kfarrow",
    later: "Moved to sharedclaude2@example.com",
  });
});

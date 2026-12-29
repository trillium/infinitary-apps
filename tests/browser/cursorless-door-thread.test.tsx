import "../../src/renderer/src/design/styles.css";
import type { CardMessage } from "@shared/cards";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { MessageList } from "../../src/renderer/src/cards/CardThread";
import { THREAD_WHO_LABELS } from "../../src/renderer/src/cards/threadWords";
import { runCommandServerRequest } from "../../src/renderer/src/commandServer/runRequest";
import { windowIde } from "../../src/renderer/src/hats/hatAllocator";
import { fakeBridge } from "./bridge";
import { command, hatOn, installDoorPage, noCommands } from "./cursorlessDoorKit";
import { freshHome } from "./freshHome";

/**
 * Intent (FORK-1700's goal): a Cursorless copy over several messages of a
 * card's thread lists each speaker mark (you, mate) before the message it
 * labels, as the take's own selection does, and adds no speaker mark past the
 * range's last word. The thread is the card's own message list, drawn with
 * the window's stylesheet, where each mark sits a pixel below its message's
 * first word in a smaller font.
 */

installDoorPage();

// A message's words link the task keys the window knows, which it reads through the bridge.
Object.defineProperty(window, "infinitary", {
  configurable: true,
  value: fakeBridge(freshHome()).api,
});

const MESSAGES: [CardMessage["who"], string][] = [
  ["captain", "Alpha asks whether the notes went out."],
  ["firstmate", "Bravo answers that they did, at noon."],
  ["captain", "Charlie wants the list of pages."],
  ["firstmate", "Delta gives every page by its name."],
  ["captain", "Echo says thank you."],
];

/**
 * The lines of a copy or take of Alpha past Echo: each mark before its own
 * message, and nothing past Echo. Whether a copied message keeps its time is
 * the range copy's own fact, owned by its tests, so a message's line is held
 * only by its words.
 */
const ALPHA_PAST_ECHO = [
  expect.stringMatching(/^Alpha asks whether the notes went out\./),
  THREAD_WHO_LABELS.firstmate,
  expect.stringMatching(/^Bravo answers that they did, at noon\./),
  THREAD_WHO_LABELS.captain,
  expect.stringMatching(/^Charlie wants the list of pages\./),
  THREAD_WHO_LABELS.firstmate,
  expect.stringMatching(/^Delta gives every page by its name\./),
  THREAD_WHO_LABELS.captain,
  "Echo",
];

let shown: { root: Root; host: HTMLElement } | null = null;

afterEach(() => {
  shown?.root.unmount();
  shown?.host.remove();
  shown = null;
  document.documentElement.removeAttribute("dir");
});

/** The thread's messages as a card's thread column draws them. */
function showThread(): void {
  const host = document.createElement("div");
  host.style.width = "330px";
  document.body.append(host);
  const root = createRoot(host);
  const at = Date.UTC(2026, 11, 24, 9, 23);
  const messages = MESSAGES.map(
    ([who, text], index): CardMessage => ({ id: index + 1, cardId: "thread", who, text, at }),
  );
  flushSync(() => root.render(<MessageList messages={messages} />));
  shown = { root, host };
}

const alphaPastEcho = () => ({
  type: "range",
  anchor: hatOn("Alpha"),
  active: hatOn("Echo"),
  excludeAnchor: false,
  excludeActive: false,
});

async function copied(target: Record<string, unknown>): Promise<string[]> {
  const clipboard = vi.spyOn(windowIde.clipboard, "writeText").mockResolvedValue(undefined);
  try {
    const answer = await runCommandServerRequest(
      "cursorless.command",
      [command({ name: "copyToClipboard", target })],
      noCommands,
    );
    expect(answer).toMatchObject({ ran: true, message: "Done" });
    return clipboard.mock.calls.map(([text]) => text);
  } finally {
    clipboard.mockRestore();
  }
}

test("a copy over several thread messages lists each speaker mark before its message and none past the last word", async () => {
  showThread();
  const [text = ""] = await copied(alphaPastEcho());
  expect(text.split("\n")).toEqual(ALPHA_PAST_ECHO);
});

test("a take over several thread messages selects the same marks in the same order, from the first message's word", async () => {
  showThread();
  const answer = await runCommandServerRequest(
    "cursorless.command",
    [command({ name: "setSelection", target: alphaPastEcho() })],
    noCommands,
  );
  expect(answer).toMatchObject({ ran: true, message: "Done" });
  expect(String(window.getSelection()).split("\n")).toEqual(ALPHA_PAST_ECHO);
});

/** Intent: the project's principle to cover every setup (AGENTS.md): a right-to-left window draws each mark at the right of its message. */
test("in a right-to-left window a copy over several thread messages still lists each speaker mark before its message", async () => {
  document.documentElement.setAttribute("dir", "rtl");
  showThread();
  const [text = ""] = await copied(alphaPastEcho());
  expect(text.split("\n")).toEqual(ALPHA_PAST_ECHO);
});

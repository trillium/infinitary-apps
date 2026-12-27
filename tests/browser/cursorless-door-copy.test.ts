import { codeLanguageOfPath } from "@shared/codeLanguages";
import { expect, test } from "vitest";
import { runCommandServerRequest } from "../../src/renderer/src/commandServer/runRequest";
import type { HatLine } from "../../src/renderer/src/hats/hatTargets";
import { forgetHighlights, redrawHighlights } from "../../src/renderer/src/hats/windowFlash";
import {
  command,
  copyAndFlash,
  hatOn,
  installDoorPage,
  mount,
  noCommands,
  type takeHatTarget,
  withCardLines,
} from "./cursorlessDoorKit";

/**
 * Intent (FORK-1667's goal): a Cursorless range over several lines of the
 * window's own text copies and flashes exactly the words a take of it
 * selects: no words of another column drawn between its two ends, and every
 * line of a block of code that lies between them.
 */

installDoorPage();

type Hat = ReturnType<typeof takeHatTarget>;

const rangeOf = (anchor: Hat, active: Hat) => ({
  type: "range",
  anchor,
  active,
  excludeAnchor: false,
  excludeActive: false,
});

/** Whether a drawn box sits on an element's words: its middle is inside the element's box. */
function lights(box: DOMRect, element: Element): boolean {
  const at = element.getBoundingClientRect();
  const x = box.left + box.width / 2;
  const y = box.top + box.height / 2;
  return x >= at.left && x <= at.right && y >= at.top && y <= at.bottom;
}

const line = (words: string) => `<p style="margin: 0">${words}</p>`;
const ASKED = "Alpha asks whether the notes went out.";
const ANSWERED = "Bravo answers that they did, at noon.";
const CARD_BESIDE = `<div data-card style="width: 320px">${line("Ship the release notes today")}${line("The notes are ready.")}${line("Every page is checked.")}</div>`;
/** A thread of three lines drawn beside a card's words, as the stage draws a card and its thread side by side. */
const THREAD_BESIDE_CARD =
  `<div style="display: flex; line-height: 20px">${CARD_BESIDE}` +
  `<div data-thread>${line(ASKED)}${line(ANSWERED)}${line("Charlie wants the list of pages.")}</div>` +
  `</div>`;
/** A fenced block that `open` begins between two lines of prose, as a message draws one. */
const blockAmidProse = (open: string) =>
  `${line("Before the block, read this.")}${open}<code>function add(first) {\n  return first;\n}</code></pre>${line("After the block, stop.")}`;
/** A fenced block of TypeScript between two lines of prose. */
const PROSE_AROUND_BLOCK = blockAmidProse('<pre class="language-ts" style="margin: 0">');

test("a copy over several lines of a thread copies and flashes none of the window's words drawn beside it", async () => {
  const root = mount(THREAD_BESIDE_CARD);
  const { copied, flashed } = await copyAndFlash(rangeOf(hatOn("Alpha"), hatOn("Charlie")));
  expect(copied).toEqual([`${ASKED}\n${ANSWERED}\nCharlie`]);
  const card = root.querySelector("[data-card]") as Element;
  expect(flashed.filter((box) => lights(box, card))).toEqual([]);
  const thread = [...root.querySelectorAll("[data-thread] p")];
  expect(thread.map((words) => flashed.some((box) => lights(box, words)))).toEqual([
    true,
    true,
    true,
  ]);
});

/** Intent (the review of FORK-1667; the thread's own #494): a thread line's time takes no selection, so a copy over the lines holds none. */
test("a copy over several thread lines copies and flashes none of their times", async () => {
  // As the card's thread draws a line: its time trails its words and takes no selection.
  const message = (words: string) =>
    `<p style="margin: 0"><span>${words}<span data-time style="user-select: none; white-space: nowrap; margin-inline-start: 6px">01:23 AM</span></span></p>`;
  const root = mount(
    `${message(ASKED)}${message(ANSWERED)}${message("Charlie wants the list of pages.")}`,
  );
  const { copied, flashed } = await copyAndFlash(rangeOf(hatOn("Alpha"), hatOn("Charlie")));
  expect(copied).toEqual([`${ASKED}\n${ANSWERED}\nCharlie`]);
  const times = [...root.querySelectorAll("[data-time]")];
  expect(flashed.filter((box) => times.some((time) => lights(box, time)))).toEqual([]);
});

/** Intent (the review of FORK-1667): a held highlight stays on the take's words while a line it names changes. */
test("a highlight over several lines of a thread keeps off the window's words beside it after its last line changes", async () => {
  const root = mount(THREAD_BESIDE_CARD);
  const highlighted = () => [
    ...document.querySelectorAll<HTMLElement>('[data-cursorless-range="highlight"]'),
  ];
  try {
    const answer = await runCommandServerRequest(
      "cursorless.command",
      [command({ name: "highlight", target: rangeOf(hatOn("Alpha"), hatOn("Charlie")) })],
      noCommands,
    );
    expect(answer).toMatchObject({ ran: true, message: "Done" });
    const last = root.querySelector("[data-thread] p:last-child") as HTMLElement;
    (last.firstChild as Text).data = "Charlie asked for the pages again.";
    redrawHighlights();
    const card = root.querySelector("[data-card]") as Element;
    const boxes = highlighted().map((box) => box.getBoundingClientRect());
    expect(boxes.filter((box) => lights(box, card))).toEqual([]);
    const thread = [...root.querySelectorAll("[data-thread] p")].slice(0, 2);
    expect(thread.map((words) => boxes.some((box) => lights(box, words)))).toEqual([true, true]);
  } finally {
    forgetHighlights();
  }
});

test("a copy over the window's lines copies and flashes none of a card page's words drawn between them", async () => {
  await withCardLines(
    `${line(ASKED)}${line(ANSWERED)}`,
    (own, card) => [own[0] as HatLine, card("The notes are ready."), own[1] as HatLine],
    async (hat, _asked, frame) => {
      const { copied, flashed } = await copyAndFlash(rangeOf(hat("Alpha"), hat("Bravo")));
      expect(copied).toEqual([`${ASKED}\nBravo`]);
      expect(flashed.filter((box) => lights(box, frame))).toEqual([]);
    },
  );
});

/** Intent (FORK-1411's review, the captain's answer on copying across a block): a block that names no language is an editor of its own too, and a copy across it holds its lines. */
test.each([
  ["names its language", '<pre class="language-ts" style="margin: 0">'],
  ["names no language", '<pre style="margin: 0">'],
])(
  "a copy from prose above a fenced block that %s to prose below it copies and flashes every line of the block",
  async (_, open) => {
    const root = mount(blockAmidProse(open));
    const { copied, flashed } = await copyAndFlash(rangeOf(hatOn("Before"), hatOn("stop")));
    expect(copied).toEqual([
      "Before the block, read this.\nfunction add(first) {\n  return first;\n}\nAfter the block, stop",
    ]);
    const block = root.querySelector("pre") as Element;
    const rows = new Set(
      flashed.filter((box) => lights(box, block)).map((box) => Math.round(box.top)),
    );
    expect(rows.size).toBe(3);
  },
);

/** Intent (the review of FORK-1667): a scope over several lines inside one block reads the take's words too, which are the block's own lines. */
test("copy funk on a fenced block copies the whole function", async () => {
  mount(
    `${line("Prose around it.")}<pre class="language-ts" style="margin: 0"><code>function add(first) {\n  return first;\n}\n\nconst other = 1;</code></pre>`,
  );
  const { copied } = await copyAndFlash({
    ...hatOn("return"),
    modifiers: [{ type: "containingScope", scopeType: { type: "namedFunction" } }],
  });
  expect(copied).toEqual(["function add(first) {\n  return first;\n}"]);
});

test("a copy across a crewmate's Edit diff copies and flashes its removed, added and unchanged rows", async () => {
  const root = mount(
    `${line("Reading the Settings code first, then adding the toggle.")}<div data-crew-diff=""></div>${line("Adding the Tab stop as well, then photographing it.")}`,
  );
  const diff = root.querySelector("[data-crew-diff]") as HTMLElement;
  // As the Crewmate tab draws an Edit's diff: the language its path names, one row a line.
  diff.dataset.language = codeLanguageOfPath("src/settings/AppearanceTab.tsx") ?? "";
  diff.style.whiteSpace = "pre-wrap";
  for (const [kind, text] of [
    ["context", "    <LayoutRow />"],
    ["removed", "    <ThemeMenuHint />"],
    ["added", '    <Row label="Theme">'],
    ["added", "      <GroupedPills value={theme} onChange={setTheme} />"],
    ["added", "    </Row>"],
    ["context", "    <WashRow />"],
  ] as const) {
    const row = document.createElement("div");
    row.dataset.diff = kind;
    row.textContent = text;
    diff.append(row);
  }
  const { copied, flashed } = await copyAndFlash(rangeOf(hatOn("Reading"), hatOn("photographing")));
  expect(copied).toEqual([
    [
      "Reading the Settings code first, then adding the toggle.",
      "    <LayoutRow />",
      "    <ThemeMenuHint />",
      '    <Row label="Theme">',
      "      <GroupedPills value={theme} onChange={setTheme} />",
      "    </Row>",
      "    <WashRow />",
      "Adding the Tab stop as well, then photographing",
    ].join("\n"),
  ]);
  const rows = [...diff.children];
  expect(rows.map((row) => flashed.some((box) => lights(box, row)))).toEqual([
    true,
    true,
    true,
    true,
    true,
    true,
  ]);
});

/**
 * Intent (FORK-1685's goal): a bring of a range over several lines of the
 * window's own text writes exactly the words a take of it selects, as copy
 * does.
 */

const BOX = `<textarea data-composer-field style="width: 300px"></textarea>`;

/** Says a bring of `source` into the message box, which holds focus, and returns what the box then holds. */
async function bringInto(
  box: HTMLTextAreaElement,
  source: Record<string, unknown>,
): Promise<string> {
  box.focus();
  const answer = await runCommandServerRequest(
    "cursorless.command",
    [command({ name: "replaceWithTarget", source, destination: { type: "implicit" } })],
    noCommands,
  );
  expect(answer).toMatchObject({ ran: true, message: "Done" });
  return box.value;
}

test("a bring over several lines of a thread writes none of the window's words drawn beside it", async () => {
  const root = mount(`${THREAD_BESIDE_CARD}${BOX}`);
  const box = root.querySelector("textarea") as HTMLTextAreaElement;
  expect(await bringInto(box, rangeOf(hatOn("Alpha"), hatOn("Charlie")))).toBe(
    `${ASKED}\n${ANSWERED}\nCharlie`,
  );
});

test("a bring from prose above a fenced block to prose below it writes every line of the block", async () => {
  const root = mount(`${PROSE_AROUND_BLOCK}${BOX}`);
  const box = root.querySelector("textarea") as HTMLTextAreaElement;
  expect(await bringInto(box, rangeOf(hatOn("Before"), hatOn("stop")))).toBe(
    "Before the block, read this.\nfunction add(first) {\n  return first;\n}\nAfter the block, stop",
  );
});

test("a bring of a range over several thread lines and another word writes the range's take, then the word", async () => {
  const root = mount(`${THREAD_BESIDE_CARD}${BOX}`);
  const box = root.querySelector("textarea") as HTMLTextAreaElement;
  const both = {
    type: "list",
    elements: [rangeOf(hatOn("Alpha"), hatOn("Bravo")), hatOn("pages")],
  };
  // Cursorless joins two sources brought to the cursor with the second one's delimiter, a space after a word.
  expect(await bringInto(box, both)).toBe(`${ASKED}\nBravo pages`);
});

/**
 * Intent (FORK-1779's goal): get text of a range over several lines of the
 * window's own text answers exactly the words a take of it selects, as copy
 * and bring do. Talon's get text, scout, call and a bring into a field the
 * engine does not edit all read a target's words through it.
 */

/** Says a get text of `target`, as Talon's get text action asks, and returns the texts it answered. */
async function getTextOf(target: Record<string, unknown>): Promise<unknown> {
  const answer = await runCommandServerRequest(
    "cursorless.command",
    [command({ name: "getText", target })],
    noCommands,
  );
  expect(answer).toMatchObject({ ran: true, message: "Done" });
  return (answer.value as { returnValue?: unknown } | undefined)?.returnValue;
}

test("a get text over several lines of a thread answers none of the window's words drawn beside it", async () => {
  mount(THREAD_BESIDE_CARD);
  expect(await getTextOf(rangeOf(hatOn("Alpha"), hatOn("Charlie")))).toEqual([
    `${ASKED}\n${ANSWERED}\nCharlie`,
  ]);
});

test("a get text from prose above a fenced block to prose below it answers every line of the block", async () => {
  mount(PROSE_AROUND_BLOCK);
  expect(await getTextOf(rangeOf(hatOn("Before"), hatOn("stop")))).toEqual([
    "Before the block, read this.\nfunction add(first) {\n  return first;\n}\nAfter the block, stop",
  ]);
});

test("a bring over several thread lines while a field the engine does not edit holds focus hands Talon the take's words to type", async () => {
  const root = mount(`${THREAD_BESIDE_CARD}<input data-find style="width: 200px">`);
  (root.querySelector("[data-find]") as HTMLInputElement).focus();
  const answer = await runCommandServerRequest(
    "cursorless.command",
    [
      command({
        name: "replaceWithTarget",
        source: rangeOf(hatOn("Alpha"), hatOn("Charlie")),
        destination: { type: "implicit" },
      }),
    ],
    noCommands,
  );
  expect(answer).toMatchObject({ ran: true, message: "Done" });
  expect((answer.value as { fallback?: unknown } | undefined)?.fallback).toEqual({
    action: "insert",
    modifiers: [],
    text: `${ASKED}\n${ANSWERED}\nCharlie`,
  });
});

import { DEFAULT_HATS } from "@shared/hats";
import { expect, test } from "vitest";
import { runCommandServerRequest } from "../../src/renderer/src/commandServer/runRequest";
import { allocateOver } from "../../src/renderer/src/hats/hatAllocator";
import { type HatLine, scanHatLines } from "../../src/renderer/src/hats/hatTargets";
import { trackFrame } from "../../src/renderer/src/plugins/frames/frameFocus";
import {
  command,
  hatOn,
  installDoorPage,
  mount,
  noCommands,
  takeHatTarget,
} from "./cursorlessDoorKit";

/**
 * Intent (FORK-959, from the review of FORK-25 part code-scopes): Cursorless's
 * pairs and its comma-separated item find the characters they name on the
 * window's page, a card's words and a block of code, as in VS Code.
 */

installDoorPage();

const ITEM = { type: "collectionItem" };
const pair = (delimiter: string) => ({ type: "surroundingPair", delimiter });

/** Takes the scope around a hat's word, or, with `at`, around the place that modifier names in it. */
async function take(
  scopeType: Record<string, unknown>,
  target: ReturnType<typeof takeHatTarget>,
  at: Record<string, unknown>[] = [],
) {
  const answer = await runCommandServerRequest(
    "cursorless.command",
    [
      command({
        name: "setSelection",
        target: { ...target, modifiers: [{ type: "containingScope", scopeType }, ...at] },
      }),
    ],
    noCommands,
  );
  expect(answer).toMatchObject({ ran: true, message: "Done" });
}

const selected = () => window.getSelection()?.toString().replaceAll("\n\n", "\n");

test.each([
  ["parentheses", "small", "(small, medium, large)"],
  ["squareBrackets", "north", "[north, south]"],
  ["curlyBrackets", "amber", "{amber}"],
  ["doubleQuotes", "quoted", '"quoted words"'],
  ["any", "south", "[north, south]"],
])("take the %s around a word of the page's third line", async (delimiter, word, expected) => {
  mount(
    `<p>First line of the page.</p><p>Second line, with a comma.</p><p>Pick (small, medium, large) or [north, south] or {amber} or "quoted words" now.</p>`,
  );
  await take(pair(delimiter), hatOn(word));
  expect(selected()).toBe(expected);
});

test("take item on the page selects the one item of the comma list the word is in", async () => {
  mount(`<p>First line of the page.</p><p>Pick (small, very medium, large) now.</p>`);
  await take(ITEM, hatOn("medium"));
  expect(selected()).toBe("very medium");
});

test("a pair that opens on one line of a code block and closes on a later one is taken whole", async () => {
  mount(
    `<p>Prose around it.</p><pre class="language-ts"><code>function add(first, second) {\n  return first + second;\n}</code></pre>`,
  );
  await take(pair("curlyBrackets"), hatOn("return"));
  expect(selected()).toBe("{\n  return first + second;\n}");
});

test("take item and take quad on a later line of a code block select that line's own characters", async () => {
  mount(
    `<p>Prose around it.</p><pre class="language-ts"><code>const one = 1;\nsend(alpha, beta, "two words");</code></pre>`,
  );
  await take(ITEM, hatOn("beta"));
  expect(selected()).toBe("beta");
  await take(pair("doubleQuotes"), hatOn("words"));
  expect(selected()).toBe('"two words"');
});

test("a card's words take their pair and their item through the card's own page", async () => {
  mount(`<p>Window words here.</p>`);
  const scan = scanHatLines();
  const [windowLine] = scan.lines as [HatLine];
  const frame = document.createElement("iframe");
  document.body.append(frame);
  const asked: Record<string, unknown>[] = [];
  const stop = trackFrame({ current: frame }, {
    hatsAct: async (ask: Record<string, unknown>) => {
      asked.push(ask);
      return "done";
    },
    hatsReadSeq: () => 7,
    returnFocus: () => {},
  } as never);
  const text = "Sizes are (small, medium, large) today";
  const cardLine = {
    ...windowLine,
    text,
    owner: {},
    ownerText: text,
    segments: [],
    shown: { from: 0, to: text.length },
    inFrame: { frame, seq: 7, index: 3, scale: 1, writable: 0 },
  } as unknown as HatLine;
  try {
    const hats = allocateOver([windowLine, cardLine], DEFAULT_HATS, { x: 0, y: 0 });
    const hat = hats.find((one) => one.token.text === "medium");
    const target = takeHatTarget(hat && { style: hat.hatStyle, grapheme: hat.grapheme });
    await take(pair("parentheses"), target);
    await take(ITEM, target);
    expect(asked.map(({ act, line, word }) => ({ act, line, word }))).toEqual([
      { act: "take", line: 3, word: "(small, medium, large)" },
      { act: "take", line: 3, word: "medium" },
    ]);
  } finally {
    stop();
    frame.remove();
    scan.release();
  }
});

/** Intent (FORK-959): for a place between characters the engine searches one character to each side, which at a line's start is the line above. */
test("take funk at the start of a block's first word finds the function that starts there", async () => {
  mount(
    `<p>Prose around it.</p><pre class="language-ts"><code>function one() {}\nlast(1);</code></pre>`,
  );
  await take({ type: "namedFunction" }, hatOn("function"), [{ type: "startOf" }]);
  expect(selected()).toBe("function one() {}");
});

/** Intent (FORK-959): each command reads the pairs and items of the text on screen as it speaks, never those an earlier command found. */
test("take round and take item read the page as it is now after it changed since the last command", async () => {
  const root = mount(`<p>Pick (small, medium, large) now.</p>`);
  await take(pair("parentheses"), hatOn("medium"));
  expect(selected()).toBe("(small, medium, large)");

  root.innerHTML = `<p>Another line came in above.</p><p>Then choose (north, south) today.</p>`;
  await take(pair("parentheses"), hatOn("south"));
  expect(selected()).toBe("(north, south)");

  await take(ITEM, hatOn("south"));
  expect(selected()).toBe("south");
  root.innerHTML = `<p>Then choose (amber, violet, green) today.</p>`;
  await take(ITEM, hatOn("violet"));
  expect(selected()).toBe("violet");
});

test("take item in a block whose colors were drawn since the last command selects the words on screen", async () => {
  const root = mount(`<pre class="language-ts"><code>send(alpha, beta);</code></pre>`);
  await take(ITEM, hatOn("beta"));
  expect(selected()).toBe("beta");

  const code = root.querySelector("code") as HTMLElement;
  code.innerHTML = `<span>send</span>(<span>alpha</span>, <span>beta</span>);`;
  await take(ITEM, hatOn("beta"));
  expect(selected()).toBe("beta");
  expect(code.contains(window.getSelection()?.anchorNode ?? null)).toBe(true);
});

test("take round in a message box reads what was typed since the last command", async () => {
  const root = mount(`<textarea style="width: 400px; height: 80px">pick (one, two) now</textarea>`);
  const box = root.querySelector("textarea") as HTMLTextAreaElement;
  box.focus();
  const taken = () => box.value.slice(box.selectionStart, box.selectionEnd);
  await take(pair("parentheses"), hatOn("two"));
  expect(taken()).toBe("(one, two)");

  box.value = "please now pick (three, four) today";
  await take(pair("parentheses"), hatOn("four"));
  expect(taken()).toBe("(three, four)");
  await take(ITEM, hatOn("four"));
  expect(taken()).toBe("four");
});

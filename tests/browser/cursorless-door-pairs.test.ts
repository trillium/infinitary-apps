import { DEFAULT_HATS } from "@shared/hats";
import { expect, test } from "vitest";
import { runCommandServerRequest } from "../../src/renderer/src/commandServer/runRequest";
import { allocateOver } from "../../src/renderer/src/hats/hatAllocator";
import { type HatLine, scanHatLines } from "../../src/renderer/src/hats/hatTargets";
import { CARD_PAGE_WORDS } from "../../src/renderer/src/hats/windowEditor";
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

/** The door's answer to a take of the scope around a hat's word, or, with `at`, around the place that modifier names in it. */
function answerTo(
  scopeType: Record<string, unknown>,
  target: ReturnType<typeof takeHatTarget>,
  at: Record<string, unknown>[] = [],
) {
  return runCommandServerRequest(
    "cursorless.command",
    [
      command({
        name: "setSelection",
        target: { ...target, modifiers: [{ type: "containingScope", scopeType }, ...at] },
      }),
    ],
    noCommands,
  );
}

async function take(...asked: Parameters<typeof answerTo>) {
  expect(await answerTo(...asked)).toMatchObject({ ran: true, message: "Done" });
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

/**
 * Runs `run` over the window's own lines with a stand-in card page's lines put
 * among them by `order`, as the overlay sorts both down the window. `hat` names
 * a word's hat, and `asked` holds what the card's page was asked to do.
 */
async function withCardLines(
  html: string,
  order: (own: HatLine[], card: (text: string) => HatLine) => HatLine[],
  run: (
    hat: (word: string) => ReturnType<typeof takeHatTarget>,
    asked: Record<string, unknown>[],
  ) => Promise<void>,
) {
  mount(html);
  const scan = scanHatLines();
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
  let index = 3;
  const card = (text: string) =>
    ({
      ...(scan.lines[0] as HatLine),
      text,
      owner: {},
      ownerText: text,
      segments: [],
      shown: { from: 0, to: text.length },
      inFrame: { frame, seq: 7, index: index++, scale: 1, writable: 0 },
    }) as unknown as HatLine;
  try {
    const hats = allocateOver(order(scan.lines, card), DEFAULT_HATS, { x: 0, y: 0 });
    await run((word) => {
      const hat = hats.find((one) => one.token.text === word);
      return takeHatTarget(hat && { style: hat.hatStyle, grapheme: hat.grapheme });
    }, asked);
  } finally {
    stop();
    frame.remove();
    scan.release();
  }
}

test("a card's words take their pair and their item through the card's own page", async () => {
  await withCardLines(
    `<p>Window words here.</p>`,
    (own, card) => [...own, card("Sizes are (small, medium, large) today")],
    async (hat, asked) => {
      await take(pair("parentheses"), hat("medium"));
      await take(ITEM, hat("medium"));
      expect(asked.map(({ act, line, word }) => ({ act, line, word }))).toEqual([
        { act: "take", line: 3, word: "(small, medium, large)" },
        { act: "take", line: 3, word: "medium" },
      ]);
    },
  );
});

/** Lines of a card's code that names no language, with two of the window's own drawn at heights between them. */
const beside = (own: HatLine[], card: (text: string) => HatLine): HatLine[] => [
  card("function add(first) {"),
  own[0] as HatLine,
  card("return first;"),
  own[1] as HatLine,
  card("}"),
];
const ROWS = `<p>Panel row one</p><p>Panel row two</p>`;

/** Intent (the review of FORK-959): a take the window cannot make, as in a panel's page, is refused in words, never answered with the words beside it. */
test("take curly over several lines of unnamed code outside the shown card's body is refused with window words beside it", async () => {
  await withCardLines(ROWS, beside, async (hat, asked) => {
    expect(await answerTo(pair("curlyBrackets"), hat("return"))).toEqual({
      ran: false,
      message: CARD_PAGE_WORDS(),
    });
    expect(selected()).toBe("");
    expect(asked).toEqual([]);
  });
});

/** Intent (docs/talon-door.md, "take file"): the whole file is the window's own words, whatever cards its first and last lines are in. */
test("take file selects the window's words when a card holds the first and the last line", async () => {
  await withCardLines(ROWS, beside, async (hat, asked) => {
    await take({ type: "document" }, hat("two"));
    expect(selected()).toBe("Panel row one\nPanel row two");
    expect(asked).toEqual([]);
  });
});

/** Intent (the review of FORK-959): a pair over several of the window's lines holds the words between its two ends, not those of a column beside them. */
test.each([
  ["a block of code that names no language", (code: string) => `<pre>${code}</pre>`],
  [
    "a message that keeps its line breaks",
    (code: string) => `<div style="white-space: pre-wrap">${code}</div>`,
  ],
])("take curly in %s leaves out the column beside it", async (_, column) => {
  mount(
    `<div style="display: flex; line-height: 20px"><div style="width: 300px">${column("function add(first) {\n  return first;\n}")}</div><div><div>Other row one</div><div>Other row two</div><div>Other row three</div><div>Other row four</div></div></div>`,
  );
  await take(pair("curlyBrackets"), hatOn("return"));
  expect(selected()).toBe("{\n  return first;\n}");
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

/** Intent (the review of FORK-928): the hint of an empty box in a card is never text, so the pair and the item below it are found where the card's words are, not nine characters early. */
test.each([
  ["round", pair("parentheses"), "(today or Monday)"],
  ["item", ITEM, "today or Monday"],
])(
  "take %s below a card's empty box with a hint asks the card for the words it names",
  async (_name, scope, word) => {
    await withCardLines(
      `<p>Window words here.</p>`,
      (own, card) => [
        ...own,
        {
          ...card("Your name"),
          empty: { kind: "hint", secret: false, width: 100, height: 16, fontFamily: "sans-serif" },
        } as HatLine,
        card("Please ship it (today or Monday) now"),
      ],
      async (hat, asked) => {
        await take(scope, hat("today"));
        expect(asked.map(({ act, line, word }) => ({ act, line, word }))).toEqual([
          { act: "take", line: 4, word },
        ]);
      },
    );
  },
);

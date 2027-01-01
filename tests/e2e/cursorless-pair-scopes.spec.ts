import { expect, type Locator, type Page, test } from "@playwright/test";
import { CardStore } from "../../src/core/storage/cardStore";
import { openDatabase } from "../../src/core/storage/db";
import { scratchDir } from "../helpers/scratchDirs";
import { cardBody, cardBodyElement } from "./frames";
import { launchApp } from "./launch";
import { promptInput } from "./prompt";
import { cardThread, showCard, shownCard } from "./stack";
import { hatInside, markOf, pastOf, talonClient } from "./talonRequest";

/**
 * Cursorless's pairs ("round", "curly", "quad") and its comma-separated item
 * in the built app (docs/hats.md, "Code scopes"; FORK-959): each takes the
 * characters it names on the window's own page, a card's words and a block of
 * code, and reads the text on screen when it is said, never the text an earlier
 * command read. Copying a range or a pair over several of a card's lines copies
 * and flashes the card's words alone, with the thread's drawn beside them
 * (FORK-1411). Real window keys carry the Talon client's requests.
 */

const SIZES = "Pick a size (small, very medium, large) today";
const COLORS = "Then choose colors (amber, violet) instead";
const PLAIN = "Read the code that names no language";
const BODY = "{\n  return send(first, second);\n}";
const PLAIN_BODY = `{\n${"  call(first);\n".repeat(8)}  return first;\n}`;
const LINES = "Copy the lines of this card";
const LINES_BODY = [
  "Berry opens the first line.",
  "Cherry fills the second line.",
  "Damson sits on the third line.",
  "Elder holds the fourth line.",
  "Fig takes the fifth line.",
  "Grape keeps the sixth line.",
  "Kiwi stays on the seventh line.",
  "Lemon closes the last line.",
];

function seedCards(userDataDir: string): void {
  const db = openDatabase(userDataDir);
  try {
    const cards = new CardStore(db);
    const base = {
      author: "firstmate" as const,
      meta: "firstmate",
      status: "ready" as const,
      createdAt: Date.now(),
      actions: [{ id: "ok", label: "Approve", variant: "primary" as const, default: true }],
    };
    cards.upsert({
      ...base,
      id: "card-pairs-sizes",
      title: SIZES,
      body: `<p>Nothing to pair on this line.</p><p>Sail to (north, far south, east) at dawn.</p><pre><code class="language-ts">function add(first, second) ${BODY}\nnote("two words", third);</code></pre>`,
      priority: 30,
    });
    cards.upsert({
      ...base,
      id: "card-pairs-colors",
      title: COLORS,
      body: "<p>Plain words.</p>",
      priority: 10,
    });
    cards.upsert({
      ...base,
      id: "card-pairs-plain",
      title: PLAIN,
      body: `<pre><code>function plain(first) ${PLAIN_BODY}</code></pre>`,
      priority: 5,
    });
    cards.upsert({
      ...base,
      id: "card-pairs-lines",
      title: LINES,
      body: LINES_BODY.map((line) => `<p>${line}</p>`).join(""),
      priority: 4,
    });
    // The thread opens beside the card level with its title, so its later lines are drawn as high as the card's.
    for (const [who, text] of [
      ["captain", "Read me the lines."],
      ["firstmate", "Here they are, as written."],
      ["captain", "Good, one for each fruit."],
      ["firstmate", "Eight in all."],
    ] as const)
      cards.appendMessage({ cardId: "card-pairs-lines", who, text });
    // The thread opens beside the card, and its later lines are drawn as high as the code's.
    for (const [who, text] of [
      ["captain", "Does it call eight times?"],
      ["firstmate", "Yes, once for each part."],
      ["captain", "Then keep it."],
      ["firstmate", "Kept, alongside the note."],
      ["captain", "Thank you."],
    ] as const)
      cards.appendMessage({ cardId: "card-pairs-plain", who, text });
  } finally {
    db.close();
  }
}

const ROUND = { type: "surroundingPair", delimiter: "parentheses" };
const CURLY = { type: "surroundingPair", delimiter: "curlyBrackets" };
const QUAD = { type: "surroundingPair", delimiter: "doubleQuotes" };
const ITEM = { type: "collectionItem" };

const topOfHat = (page: Page, word: string) =>
  page
    .locator(`[data-hats-overlay] [data-hat-word="${word}"]`)
    .evaluate((hat) => hat.getBoundingClientRect().top);

const windowSelection = (page: Page) => page.evaluate(() => String(window.getSelection()));

const cardSelection = (page: Page, title = SIZES) =>
  cardBody(page, title)
    .locator("body")
    .evaluate(() => String(window.getSelection()).replaceAll("\n\n", "\n"));

/**
 * Records what the window hands the clipboard and every flash box it draws
 * from now on. The system clipboard is shared with everything else on the
 * computer, so the window's own clipboard call is what the journey reads.
 */
async function recordCopies(page: Page): Promise<void> {
  await page.evaluate(() => {
    const kept = window as unknown as { copied: string[]; flashed: DOMRect[] };
    kept.copied = [];
    kept.flashed = [];
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: async (text: string) => void kept.copied.push(text) },
    });
    new MutationObserver((records) => {
      for (const record of records)
        for (const node of record.addedNodes)
          if (node instanceof HTMLElement && node.dataset.cursorlessRange === "flash")
            kept.flashed.push(node.getBoundingClientRect());
    }).observe(document.body, { childList: true, subtree: true });
  });
}

/** What the window handed the clipboard and the flash boxes it drew since the last read. */
const copiesSince = (page: Page) =>
  page.evaluate(() => {
    const kept = window as unknown as { copied: string[]; flashed: DOMRect[] };
    const read = {
      copied: kept.copied.splice(0),
      flashed: kept.flashed.splice(0).map(({ x, y, width, height }) => ({ x, y, width, height })),
    };
    return read;
  });

/**
 * Waits until a card that just opened stops moving. Each move makes the window read the card's page again, and a
 * flash measured against the read before it draws nothing, so a copy right after the card opens can flash nothing
 * though it copies its words (`cardRectsNow` in `frameActs.ts`). The page tells the window 150 ms after a move.
 */
async function cardAtRest(page: Page, card: Locator, word: string) {
  let last = "";
  await expect
    .poll(
      async () => {
        const box = await card.boundingBox();
        const now = JSON.stringify([box?.y, box?.height, await topOfHat(page, word)]);
        const still = now === last;
        last = now;
        return still;
      },
      { timeout: 15_000, intervals: [400] },
    )
    .toBe(true);
}

/** Holds that every flash box lies on `card` and none on `beside`. */
async function flashedOnlyOn(
  flashed: { x: number; y: number; width: number; height: number }[],
  card: Locator,
  beside: Locator,
) {
  const on = (await card.boundingBox()) as { x: number; y: number; width: number; height: number };
  const off = (await beside.boundingBox()) as typeof on;
  const overlaps = (a: typeof on, b: typeof on) =>
    a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
  expect(flashed.length).toBeGreaterThan(0);
  for (const box of flashed) {
    expect(overlaps(box, on), JSON.stringify(box)).toBe(true);
    expect(overlaps(box, off), JSON.stringify(box)).toBe(false);
  }
}

const promptSelection = (page: Page) =>
  promptInput(page).evaluate((field: HTMLTextAreaElement) =>
    field.value.slice(field.selectionStart, field.selectionEnd),
  );

test("pairs, items and ranges select and copy only what they name in the window, a card and its code, as the text on screen reads now", async () => {
  test.setTimeout(240_000);
  const userDataDir = scratchDir("infinitary-pair-scopes-");
  const temp = scratchDir("infinitary-pair-scopes-tmp-");
  seedCards(userDataDir);
  const { app, page, close } = await launchApp({
    userDataDir,
    withMockProvider: true,
    hats: true,
    env: { TMPDIR: temp },
  });
  const talon = talonClient(app, temp);
  const title = (words: string) => shownCard(page, words).locator("[data-card-title]");
  try {
    await talon.ready();
    await showCard(page, SIZES);
    const card = cardBodyElement(page, SIZES);
    // The card's page answers after its title shows, and its words then join the ranking and can take the title's hats.
    await hatInside(page, card, "south");

    await test.step("on the window's own page", async () => {
      await talon.hatsDrawnAgain();
      await talon.take(await hatInside(page, title(SIZES), "medium"), ROUND);
      await expect.poll(() => windowSelection(page)).toBe("(small, very medium, large)");
      await talon.hatsDrawnAgain();
      await talon.take(await hatInside(page, title(SIZES), "medium"), ITEM);
      await expect.poll(() => windowSelection(page)).toBe("very medium");
    });

    await test.step("on a card's words", async () => {
      await talon.hatsDrawnAgain();
      await talon.take(await hatInside(page, card, "south"), ROUND);
      await expect.poll(() => cardSelection(page)).toBe("(north, far south, east)");
      await talon.hatsDrawnAgain();
      await talon.take(await hatInside(page, card, "south"), ITEM);
      await expect.poll(() => cardSelection(page)).toBe("far south");
    });

    await test.step("on a block of code", async () => {
      await hatInside(page, card, "}");
      await talon.hatsDrawnAgain();
      await talon.take(await hatInside(page, card, "return"), CURLY);
      await expect.poll(() => cardSelection(page)).toBe(BODY);
      // The buttons a selection in a card shows cover the line below it, whose words wear no hats until they go.
      await page.keyboard.press("Escape");
      await talon.hatsDrawnAgain();
      await talon.take(await hatInside(page, card, "words"), QUAD);
      await expect.poll(() => cardSelection(page)).toBe('"two words"');
      await talon.hatsDrawnAgain();
      await talon.take(await hatInside(page, card, "third"), ITEM);
      await expect.poll(() => cardSelection(page)).toBe("third");
    });

    await test.step("on another card's title, after the one an earlier command read", async () => {
      await talon.hatsDrawnAgain();
      await talon.take(await hatInside(page, title(SIZES), "small"), ROUND);
      await showCard(page, COLORS);
      await hatInside(page, cardBodyElement(page, COLORS), "Plain");
      await talon.hatsDrawnAgain();
      await talon.take(await hatInside(page, title(COLORS), "violet"), ROUND);
      await expect.poll(() => windowSelection(page)).toBe("(amber, violet)");
    });

    await test.step("over several lines of code that names no language, without the window's words beside it", async () => {
      await showCard(page, PLAIN);
      const code = cardBodyElement(page, PLAIN);
      await hatInside(page, code, "}");
      await hatInside(page, cardThread(page, "card-pairs-plain"), "alongside");
      await talon.hatsDrawnAgain();
      const hat = await hatInside(page, code, "return");
      expect(await topOfHat(page, "alongside")).toBeGreaterThan(await topOfHat(page, "plain"));
      expect(await topOfHat(page, "alongside")).toBeLessThan(await topOfHat(page, "return"));
      const before = await windowSelection(page);
      await talon.take(hat, CURLY);
      await expect.poll(() => cardSelection(page, PLAIN)).toBe(PLAIN_BODY);
      expect(await windowSelection(page)).toBe(before);
    });

    await test.step("copying over several lines of a card copies and flashes the card's words alone, with the thread's beside them", async () => {
      await page.keyboard.press("Escape");
      await recordCopies(page);
      const code = cardBodyElement(page, PLAIN);
      const thread = cardThread(page, "card-pairs-plain");
      await talon.hatsDrawnAgain();
      await talon.copy({
        ...markOf(await hatInside(page, code, "return")),
        modifiers: [{ type: "containingScope", scopeType: CURLY }],
      });
      let copies = await copiesSince(page);
      expect(copies.copied).toEqual([PLAIN_BODY]);
      await flashedOnlyOn(copies.flashed, code, thread);

      await showCard(page, LINES);
      const lines = cardBodyElement(page, LINES);
      const beside = cardThread(page, "card-pairs-lines");
      await hatInside(page, lines, "Lemon");
      await hatInside(page, beside, "Eight");
      expect(await topOfHat(page, "Eight")).toBeGreaterThan(await topOfHat(page, "Berry"));
      expect(await topOfHat(page, "Eight")).toBeLessThan(await topOfHat(page, "Lemon"));
      await cardAtRest(page, lines, "Lemon");
      await talon.hatsDrawnAgain();
      await talon.copy(
        pastOf(await hatInside(page, lines, "Berry"), await hatInside(page, lines, "Lemon")),
      );
      copies = await copiesSince(page);
      expect(copies.copied).toEqual([[...LINES_BODY.slice(0, -1), "Lemon"].join("\n")]);
      await flashedOnlyOn(copies.flashed, lines, beside);
    });

    await test.step("in the message box, typed in between two commands", async () => {
      await promptInput(page).fill("send (alpha, beta) now");
      await talon.hatsDrawnAgain();
      await talon.take(await hatInside(page, promptInput(page), "beta"), ROUND);
      await expect.poll(() => promptSelection(page)).toBe("(alpha, beta)");
      await promptInput(page).fill("please send (gamma, delta) later");
      await talon.hatsDrawnAgain();
      await talon.take(await hatInside(page, promptInput(page), "delta"), ROUND);
      await expect.poll(() => promptSelection(page)).toBe("(gamma, delta)");
    });
  } finally {
    await close();
  }
});

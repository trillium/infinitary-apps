import type { ConversationRound } from "@shared/conversation";
import type { CrewLine } from "@shared/crewTranscript";
import type { Appearance } from "@shared/preferences";
import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { mapEdge } from "../../src/renderer/src/cards/fork_CardMiniMap";
import { MAP_EDGE, MAP_ROOM, MAP_WIDTH } from "../../src/renderer/src/cards/fork_cardMiniMapRoom";
import { fakeBridge } from "./bridge";
import { seededHome, subscribed } from "./freshHome";
import {
  answerStack,
  bodyDrawn,
  cardBodyFrame,
  inCardBody,
  inShown,
  SHOWN_ENTRY,
  showCard,
  stageAtRest,
} from "./stack";
import { openSize, openWindow } from "./window";

/**
 * Intent: the captain's "I would like every card to have a mini-map similar to
 * the way that VS Code does it, where it's a mini map on the right side"
 * (docs/renderer.md, "The card mini-map"). A wide card's body gets a small
 * drawing of itself pinned at its right, with a box over the part in view;
 * its section names scroll the body to their heading, a press and a drag on
 * the map scroll it as VS Code's does, the wheel over it scrolls the body,
 * and the names are one Tab stop, after the body's last control, on the
 * section in view or the one just pressed, that the arrows move through. A regular-width card keeps its whole width, Settings,
 * Appearance turns the map off and on, and the map going while its card
 * stays shown leaves the body its usual 20px right padding. The conversation,
 * which opens at 720px between the regular and wide sizes, gets the map too,
 * and the rounds it does not draw (docs/renderer.md, "Long lists") stand on
 * the map as a block where they sit, as the captain chose for them; so does
 * a task's Crewmate tab, with the lines it does not draw. Data: a crewmate's note on trimming a quarterly export, long enough to
 * scroll, with a table, a drawing and a folded section, and the captain's
 * messages about the same export, and the session of the crewmate that
 * trimmed it.
 */

const WIDE_TITLE = "Trim the quarterly export to the files the team reads";
const NARROW_TITLE = "The export's raw rows can go";
const SECTIONS = ["Why", "What changed", "Before", "After", "How it was checked"] as const;
const FOLDED_HEADING = "Commands";
const SWITCH = "Show a mini-map on wide cards";

const PARAGRAPHS = [
  "The quarterly export holds three files: the report as a spreadsheet, the same figures as a printable page, and the raw rows the reviewers asked for last spring. Only the first two are opened now, and the raw rows take most of the space.",
  "Each export is sent to the finance team on the first Monday of the quarter. They open the spreadsheet to check the totals, print the page for the meeting, and have not opened the raw rows since the spring review ended.",
  "The raw rows are still built every time, which takes eleven minutes of the forty the export runs, and they make the archive four times larger than the two files people read.",
] as const;
const p = (text: string) => `<p>${text}</p>`;
const TABLE =
  "<table><tr><th>File</th><th>Size</th><th>Last opened</th></tr>" +
  "<tr><td>Report spreadsheet</td><td>4 MB</td><td>Monday</td></tr>" +
  "<tr><td>Printable page</td><td>2 MB</td><td>Monday</td></tr>" +
  "<tr><td>Raw rows</td><td>9 MB</td><td>April 14</td></tr></table>";
const FIGURE =
  '<figure aria-label="Archive size"><svg viewBox="0 0 750 90" width="100%" role="img" aria-label="Archive size">' +
  '<rect x="1" y="10" width="560" height="30" rx="4" style="fill:var(--accent-dim);stroke:var(--accent)"/>' +
  '<text x="12" y="30">With raw rows: 15 MB</text>' +
  '<rect x="1" y="50" width="150" height="30" rx="4" style="fill:var(--ok-dim);stroke:var(--ok)"/>' +
  '<text x="12" y="70">Without: 6 MB</text></svg><figcaption>The archive before and after</figcaption></figure>';
const WIDE_BODY = [
  `<h2>${SECTIONS[0]}</h2>`,
  p(PARAGRAPHS[0]),
  p(PARAGRAPHS[1]),
  `<h2>${SECTIONS[1]}</h2>`,
  p(PARAGRAPHS[2]),
  TABLE,
  p(PARAGRAPHS[1]),
  `<h2>${SECTIONS[2]}</h2>`,
  p(PARAGRAPHS[0]),
  FIGURE,
  p(PARAGRAPHS[2]),
  `<h2>${SECTIONS[3]}</h2>`,
  p(PARAGRAPHS[1]),
  p(PARAGRAPHS[0]),
  p(PARAGRAPHS[2]),
  `<details><summary>${SECTIONS[4]}</summary>${p(PARAGRAPHS[2])}<h3>${FOLDED_HEADING}</h3><pre><code>export --skip raw-rows</code></pre>${p(PARAGRAPHS[0])}${p(PARAGRAPHS[1])}</details>`,
].join("");
const NARROW_BODY = PARAGRAPHS.map(p).join("");
const ASKS = [
  "Which files does the quarterly export build?",
  "Who still opens the raw rows?",
  "How long does the export take now?",
] as const;
const START = Date.UTC(2026, 11, 7, 9);
/** Newest first, as the core pages them: the captain's messages about the export and their replies. */
const CONVERSATION: ConversationRound[] = Array.from({ length: 40 }, (_, i) => {
  const n = 40 - i;
  return {
    id: `r${n}`,
    at: START + n * 60_000,
    kind: "message",
    you: ASKS[n % ASKS.length] ?? ASKS[0],
    reply: { text: PARAGRAPHS[n % PARAGRAPHS.length] ?? PARAGRAPHS[0], eligibility: "completed" },
  };
});

/** The task the home seeds (tests/helpers/browserHomes/fork_card-mini-map.ts), whose Crewmate tab shows its session. */
const TASK = "export-files-task";
/** The crewmate's session on the export: its brief, then rounds of reads, test runs and its own words. */
const SESSION: CrewLine[] = Array.from({ length: 300 }, (_, i): CrewLine => {
  const at = START + i * 20_000;
  const id = `l${i + 1}`;
  if (i === 0)
    return {
      kind: "brief",
      id,
      at,
      text: "Goal: trim the quarterly export to the files the team reads.",
    };
  const result = (preview: string) => ({
    ref: `r${i}`,
    lines: 8,
    preview,
    error: false,
    pictures: [],
  });
  if (i % 3 === 0)
    return {
      kind: "tool",
      id,
      at,
      name: "Read",
      target: `src/export/part${i % 12}.ts`,
      reading: "Reading the export's parts",
      result: result("export function buildRawRows(quarter: Quarter) {"),
    };
  if (i % 3 === 1)
    return {
      kind: "tool",
      id,
      at,
      name: "Bash",
      target: "pnpm test export",
      reading: "Running the export's tests",
      result: result(" Tests  22 passed (22)"),
    };
  return { kind: "said", id, at, text: PARAGRAPHS[i % PARAGRAPHS.length] ?? PARAGRAPHS[0] };
});

const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
const box = (element: Element) => element.getBoundingClientRect();
const map = () => document.querySelector<HTMLElement>(`${SHOWN_ENTRY} [data-card-mini-map]`);
const body = () => inShown("[data-card-body]");
/** Each name by its whole heading, which its button keeps as its label when the map cuts its words. */
const names = () =>
  [...(map()?.querySelectorAll<HTMLButtonElement>("[data-card-mini-map-names] button") ?? [])].map(
    (button) => button.getAttribute("aria-label"),
  );
const nameButton = (name: string) =>
  page
    .getByRole("toolbar", { name: "Sections of this card" })
    .getByRole("button", { name, exact: true });
/** The strip a scroll bar takes where bars take room, which the body's padding and the map's edge give up (`--bar-room`). */
const strip = () => MAP_EDGE - mapEdge(document.documentElement);
/** The map's drawing scale: the map's width over the content width of the body it draws. */
function scale(of: HTMLElement = body()): number {
  const style = getComputedStyle(of);
  const content =
    of.clientWidth - Number.parseFloat(style.paddingLeft) - Number.parseFloat(style.paddingRight);
  return MAP_WIDTH / content;
}
/** The box over the part in view, from the map's top. */
function viewOnMap(): { top: number; middle: number; height: number } {
  const view = map()?.querySelector("[data-card-mini-map-view]");
  const on = map();
  if (!view || !on) throw new Error("The map draws no box");
  const rect = box(view);
  return {
    top: rect.top - box(on).top,
    middle: rect.top + rect.height / 2 - box(on).top,
    height: rect.height,
  };
}
/** How far a heading of the card's body sits under the top edge of the body's scroller. */
async function headingBelowTop(name: string): Promise<number> {
  const top = await inCardBody(
    WIDE_TITLE,
    (heading) =>
      [...document.querySelectorAll("h2, h3, summary")]
        .find((each) => each.textContent === heading)
        ?.getBoundingClientRect().top ?? Number.NaN,
    name,
  );
  const frame = cardBodyFrame(WIDE_TITLE) as HTMLIFrameElement;
  return box(frame).top + top - box(body()).top;
}
/** Ink the map's drawing holds: its pixels with any color. */
function inkedPixels(): number {
  const canvas = map()?.querySelector("canvas");
  const paint = canvas?.getContext("2d");
  if (!canvas || !paint) return 0;
  const data = paint.getImageData(0, 0, canvas.width, canvas.height).data;
  let inked = 0;
  for (let at = 3; at < data.length; at += 4) if ((data[at] ?? 0) > 0) inked++;
  return inked;
}
/** The share of the drawing's pixel rows from `from` to `to` (in the map's px) that hold any ink. */
function inkedRowShare(from: number, to: number): number {
  const canvas = map()?.querySelector("canvas");
  const paint = canvas?.getContext("2d");
  if (!canvas || !paint) return 0;
  const ratio = canvas.width / MAP_WIDTH;
  const first = Math.ceil(from * ratio);
  const last = Math.min(canvas.height, Math.floor(to * ratio));
  if (last <= first) return 0;
  const data = paint.getImageData(0, first, canvas.width, last - first).data;
  const row = canvas.width * 4;
  let inked = 0;
  for (let y = 0; y < last - first; y++)
    for (let at = y * row + 3; at < (y + 1) * row; at += 4)
      if ((data[at] ?? 0) > 0) {
        inked++;
        break;
      }
  return inked / (last - first);
}
/** The share of the map's drawing that is inked over `space`, an element in the scroller `of` that the map draws. */
function inkedOver(space: HTMLElement, of: HTMLElement): number {
  const at = box(space);
  const top = at.top - box(of).top - of.clientTop + of.scrollTop;
  return inkedRowShare((top + 4) * scale(of), (top + at.height - 4) * scale(of));
}
async function scrollBodyTo(top: number): Promise<void> {
  body().scrollTop = top;
  await nextFrame();
  await nextFrame();
}

test("a wide card's mini-map is pinned at the body's right, follows and moves its scroll, names its sections, takes keys, leaves a regular card whole, goes with its switch, leaves the body its padding and maps the conversation and the Crewmate tab", async () => {
  const home = subscribed(
    await seededHome({
      notes: [
        { title: WIDE_TITLE, body: WIDE_BODY, width: "full" },
        { title: NARROW_TITLE, body: NARROW_BODY, width: "regular" },
      ],
    }),
  );
  const read = home["inf:settings:appearance:get"];
  if (!read || typeof read === "function") throw new Error("The home reads no appearance");
  let saved: Appearance = read;
  const bridge = fakeBridge(home);
  answerStack(bridge, home);
  bridge.answer("inf:settings:appearance:get", () => saved);
  bridge.answer("inf:settings:appearance:set", (appearance) => {
    saved = appearance;
    return saved;
  });
  await openSize();
  await openWindow(bridge);
  await showCard(WIDE_TITLE);
  await bodyDrawn(WIDE_TITLE);
  await stageAtRest();

  // Section: the map stands in the body's right padding, drawn, with the body's sections as its names.
  await expect.poll(() => names()).toEqual([...SECTIONS]);
  expect(getComputedStyle(body()).paddingRight).toBe(`${20 + MAP_ROOM - strip()}px`);
  const placed = box(map() as HTMLElement);
  expect(placed.width).toBe(MAP_WIDTH);
  expect(placed.right).toBeLessThanOrEqual(
    box(body()).left + body().clientLeft + body().clientWidth,
  );
  expect(placed.left).toBeGreaterThan(box(cardBodyFrame(WIDE_TITLE) as HTMLIFrameElement).right);
  await expect.poll(inkedPixels).toBeGreaterThan(500);
  expect(body().scrollHeight).toBeGreaterThan(body().clientHeight * 1.5);

  // Section: scrolling the body leaves the map where it is, and its box follows the scroll.
  await scrollBodyTo(300);
  expect(box(map() as HTMLElement).top).toBeCloseTo(placed.top, 0);
  expect(box(map() as HTMLElement).left).toBeCloseTo(placed.left, 0);
  expect(viewOnMap().top).toBeCloseTo(300 * scale(), 0);
  expect(viewOnMap().height).toBeCloseTo(body().clientHeight * scale(), 0);

  // Section: pressing a section's name brings its heading to the body's top and makes that name the
  // map's Tab stop, which at the body's start is the first name.
  const buttons = () => [
    ...(map() as HTMLElement).querySelectorAll<HTMLButtonElement>(
      "[data-card-mini-map-names] button",
    ),
  ];
  const stops = () =>
    buttons()
      .filter((button) => button.tabIndex === 0)
      .map((button) => button.getAttribute("aria-label"));
  await scrollBodyTo(0);
  await expect.poll(stops).toEqual([SECTIONS[0]]);
  // Section: no name's words run past its button or the map; one too long is cut with an ellipsis and says the whole heading on hover.
  for (const button of buttons()) {
    expect(button.scrollWidth).toBeLessThanOrEqual(button.clientWidth);
    const whole = button.getAttribute("aria-label") ?? "";
    if (button.textContent !== whole) {
      expect(button.textContent).toMatch(/…$/);
      expect(whole.startsWith((button.textContent ?? "").slice(0, -1))).toBe(true);
      expect(button.title).toBe(whole);
    }
  }
  expect((map() as HTMLElement).scrollWidth).toBeLessThanOrEqual(
    (map() as HTMLElement).clientWidth,
  );
  await userEvent.click(nameButton(SECTIONS[2]));
  await expect.poll(() => headingBelowTop(SECTIONS[2])).toBeCloseTo(8, 0);
  expect(stops()).toEqual([SECTIONS[2]]);

  // Section: Tab from the body's last control lands on the name of the section in view, the names'
  // one Tab stop, before the card's field: when the keys come back to the body with no scroll, when
  // they leave the names for the field and after a scroll. The arrows move among the names with the
  // ring, and Enter goes to the section.
  const toBodyEnd = async () => {
    (cardBodyFrame(WIDE_TITLE) as HTMLIFrameElement).focus({ preventScroll: true });
    await inCardBody(WIDE_TITLE, () =>
      document.querySelector("summary")?.focus({ preventScroll: true }),
    );
  };
  const scrolled = body().scrollTop;
  await toBodyEnd();
  expect(body().scrollTop).toBe(scrolled);
  await expect.poll(stops).toEqual([SECTIONS[2]]);
  await userEvent.keyboard("{Tab}");
  expect(document.activeElement?.textContent).toBe(SECTIONS[2]);
  expect(document.activeElement?.getAttribute("aria-current")).toBe("location");
  await userEvent.keyboard("{ArrowUp}");
  expect(document.activeElement?.textContent).toBe(SECTIONS[1]);
  expect((document.activeElement as HTMLElement).matches(":focus-visible")).toBe(true);
  expect(stops()).toEqual([SECTIONS[1]]);
  // Checked at once, before a later read of the body could move the stop on its own.
  await userEvent.keyboard("{Tab}");
  expect(map()?.contains(document.activeElement)).toBe(false);
  expect(document.activeElement).not.toBe(cardBodyFrame(WIDE_TITLE));
  expect(body().scrollTop).toBe(scrolled);
  expect(stops()).toEqual([SECTIONS[2]]);
  await userEvent.keyboard("{Shift>}{Tab}{/Shift}");
  expect(document.activeElement?.textContent).toBe(SECTIONS[2]);
  await userEvent.keyboard("{ArrowUp}");
  expect(document.activeElement?.textContent).toBe(SECTIONS[1]);
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => headingBelowTop(SECTIONS[1])).toBeCloseTo(8, 0);
  await toBodyEnd();
  await scrollBodyTo(0);
  await expect.poll(stops).toEqual([SECTIONS[0]]);
  await userEvent.keyboard("{Tab}");
  expect(document.activeElement).toBe(buttons()[0]);
  expect(document.activeElement?.getAttribute("aria-current")).toBe("location");

  // Section: a press on the map puts the box's middle under the pointer, and a drag carries it along.
  await scrollBodyTo(0);
  const mapBox = () => box(map() as HTMLElement);
  await userEvent.dragAndDrop(map() as HTMLElement, map() as HTMLElement, {
    sourcePosition: { x: 8, y: 70 },
    targetPosition: { x: 8, y: 70 },
  });
  await expect.poll(() => viewOnMap().middle).toBeCloseTo(70, 0);
  const pressed = body().scrollTop;
  expect(pressed).toBeGreaterThan(0);
  await userEvent.dragAndDrop(map() as HTMLElement, map() as HTMLElement, {
    sourcePosition: { x: 8, y: 70 },
    targetPosition: { x: 8, y: 110 },
    steps: 8,
  });
  await expect.poll(() => viewOnMap().middle).toBeCloseTo(110, 0);
  expect(body().scrollTop).toBeGreaterThan(pressed);
  expect(mapBox().top).toBeCloseTo(placed.top, 0);

  // Section: the wheel over the map scrolls the body.
  await scrollBodyTo(0);
  const before = body().scrollTop;
  (map() as HTMLElement).dispatchEvent(
    new WheelEvent("wheel", { deltaY: 120, bubbles: true, cancelable: true }),
  );
  await expect.poll(() => body().scrollTop).toBeCloseTo(before + 120, 0);

  // Section: in a right-to-left language the map stands at the body's left, clear of the words, and every name is pressable.
  document.documentElement.setAttribute("dir", "rtl");
  await stageAtRest();
  await expect.poll(names).toEqual([...SECTIONS]);
  const flipped = box(map() as HTMLElement);
  expect(flipped.width).toBe(MAP_WIDTH);
  expect(flipped.left).toBeCloseTo(box(body()).left + body().clientLeft + mapEdge(body()), 0);
  expect(box(cardBodyFrame(WIDE_TITLE) as HTMLIFrameElement).left).toBeGreaterThanOrEqual(
    flipped.right,
  );
  const pressable = SECTIONS.map((name) => {
    const at = nameButton(name).query() as HTMLElement;
    const spot = box(at);
    return at.contains(
      document.elementFromPoint(spot.left + spot.width / 2, spot.top + spot.height / 2),
    );
  });
  expect(pressable).toEqual(SECTIONS.map(() => true));
  await userEvent.click(nameButton("After").query() as HTMLElement);
  await expect.poll(() => body().scrollTop).toBeGreaterThan(0);
  await expect
    .poll(() =>
      map()
        ?.querySelector('[data-card-mini-map-names] button[aria-label="After"]')
        ?.getAttribute("aria-current"),
    )
    .toBe("location");
  document.documentElement.setAttribute("dir", "ltr");
  await stageAtRest();

  // Section: opening the folded section draws the map taller and names its heading.
  const drawnHeight =
    (map() as HTMLElement).querySelector("canvas")?.getBoundingClientRect().height ?? 0;
  await inCardBody(WIDE_TITLE, () => {
    const folded = document.querySelector("details");
    if (folded) folded.open = true;
  });
  await expect
    .poll(() => (map() as HTMLElement).querySelector("canvas")?.getBoundingClientRect().height ?? 0)
    .toBeGreaterThan(drawnHeight);
  await expect.poll(() => names()).toContain(FOLDED_HEADING);

  // Section: a regular-width card shows no map and keeps its usual padding.
  await showCard(NARROW_TITLE);
  await bodyDrawn(NARROW_TITLE);
  expect(map()).toBeNull();
  expect(getComputedStyle(body()).paddingRight).toBe(`${20 - strip()}px`);

  // Section: the switch in Settings, Appearance is on in a fresh home, takes the map away and brings it back.
  expect(saved.cardMiniMap).toBeUndefined();
  const flip = async (on: boolean) => {
    await userEvent.click(page.getByRole("button", { name: "Settings", exact: true }));
    await userEvent.click(page.getByRole("tab", { name: "Appearance", exact: true }));
    const toggle = page.getByRole("switch", { name: SWITCH, exact: true });
    await expect.element(toggle).toHaveAttribute("aria-checked", String(!on));
    await userEvent.click(toggle);
    await expect.poll(() => saved.cardMiniMap).toBe(on);
    await userEvent.click(page.getByRole("button", { name: "Back", exact: true }));
    await showCard(WIDE_TITLE);
    await stageAtRest();
  };
  await flip(false);
  expect(map()).toBeNull();
  expect(getComputedStyle(body()).paddingRight).toBe(`${20 - strip()}px`);
  await flip(true);
  await expect.poll(() => names()).toEqual(expect.arrayContaining([...SECTIONS]));
  expect(getComputedStyle(body()).paddingRight).toBe(`${20 + MAP_ROOM - strip()}px`);

  // Section: the map going while the card stays shown, as when the first mate turns it off, gives
  // the body its usual padding back rather than none, and coming back takes its room again.
  const { useShellStore } = await import("../../src/renderer/src/app/store");
  const shownBody = body();
  useShellStore.getState().setCardMiniMap(false);
  await expect.poll(() => map()).toBeNull();
  expect(body()).toBe(shownBody);
  expect(getComputedStyle(body()).paddingRight).toBe(`${20 - strip()}px`);
  useShellStore.getState().setCardMiniMap(true);
  await expect.poll(() => names()).toEqual(expect.arrayContaining([...SECTIONS]));
  expect(getComputedStyle(body()).paddingRight).toBe(`${20 + MAP_ROOM - strip()}px`);

  // Section: the conversation gets the map too.
  bridge.answer("inf:conversation:thread", async () => ({ rounds: CONVERSATION, more: false }));
  useShellStore.getState().openConversation();
  await expect
    .poll(() => document.querySelector(`${SHOWN_ENTRY} [data-conversation]`) !== null)
    .toBe(true);
  await stageAtRest();
  await expect.poll(() => map() !== null).toBe(true);
  expect(getComputedStyle(body()).paddingRight).toBe(`${20 + MAP_ROOM - strip()}px`);
  await expect.poll(inkedPixels).toBeGreaterThan(500);

  // Section: the older rounds, which the conversation opening at its newest does not draw, stand as
  // one space above the drawn ones, and the map inks every row of the drawing where that space sits.
  const undrawn = () =>
    document.querySelector<HTMLElement>(
      `${SHOWN_ENTRY} [data-conversation-rounds] > li:first-child:not([data-conversation-round])`,
    );
  await expect
    .poll(() => (undrawn() ? box(undrawn() as HTMLElement).height : 0))
    .toBeGreaterThan(1000);
  await expect.poll(() => inkedOver(undrawn() as HTMLElement, body())).toBe(1);

  // Section: a task's Crewmate tab, its transcript scrolling in the card, takes the map at its end,
  // standing past the transcript's words from its top, and inks every row of the drawing where the
  // space for the older lines it does not draw sits.
  bridge.answer("inf:tasks:crewmate", () => ({
    taskId: TASK,
    earlier: 0,
    revision: "1",
    lines: SESSION,
  }));
  useShellStore.getState().openCrewmateView(TASK);
  const log = () => document.querySelector<HTMLElement>(`${SHOWN_ENTRY} [data-crew-log]`);
  await expect.poll(() => log()?.querySelector("[data-crew-rows]") != null).toBe(true);
  await stageAtRest();
  await expect.poll(() => map() !== null).toBe(true);
  const transcript = log() as HTMLElement;
  expect(getComputedStyle(transcript).paddingInlineEnd).toBe(`${20 + MAP_ROOM - strip()}px`);
  const contentRight = box(transcript).left + transcript.clientLeft + transcript.clientWidth;
  const onTranscript = box(map() as HTMLElement);
  expect(onTranscript.left).toBeCloseTo(contentRight - mapEdge(transcript) - MAP_WIDTH, 0);
  expect(onTranscript.top).toBeCloseTo(box(transcript).top + transcript.clientTop, 0);
  expect(onTranscript.right).toBeLessThanOrEqual(contentRight);
  const olderLines = () =>
    transcript.querySelector<HTMLElement>(
      "[data-crew-rows] > :first-child:not(:has([data-crew-id]))",
    );
  await expect
    .poll(() => (olderLines() ? box(olderLines() as HTMLElement).height : 0))
    .toBeGreaterThan(1000);
  await expect.poll(() => inkedOver(olderLines() as HTMLElement, transcript)).toBe(1);
  expect([...new Set(bridge.unanswered)]).toEqual([]);
}, 60_000);

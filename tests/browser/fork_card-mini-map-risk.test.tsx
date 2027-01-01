import type { RiskAssessment } from "@shared/risk";
import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { mapEdge } from "../../src/renderer/src/cards/fork_CardMiniMap";
import { MAP_WIDTH } from "../../src/renderer/src/cards/fork_cardMiniMapRoom";
import { MAXIMIZE_LABEL } from "../../src/renderer/src/design/cards/cardSizeWords";
import { fakeBridge } from "./bridge";
import { seededHome, subscribed } from "./freshHome";
import { answerStack, bodyDrawn, inShown, SHOWN_ENTRY, showCard, stageAtRest } from "./stack";
import { openSize, openWindow } from "./window";

/**
 * Intent: the captain's "I would like every card to have a mini-map similar to
 * the way that VS Code does it, where it's a mini map on the right side"
 * (docs/renderer.md, "The card mini-map"), on a card whose risk chart hangs
 * over its body's top end: a merge card, a self-merging story note or a past
 * card. The bug fixed: the chart, drawn above the body, hid the map's top and
 * its first section names and took their presses, and on a maximized card in
 * two columns nearly the whole map. The map now starts under the chart's
 * foot, at the card's width and maximized. Data: a crewmate's Full card on
 * trimming a quarterly export, long enough to scroll, with its declared risk.
 */

const TITLE = "Trim the quarterly export, ready to merge";
const SECTIONS = ["Why", "What changed", "Before", "After", "How it was checked"] as const;
const PARAGRAPHS = [
  "The quarterly export holds three files: the report as a spreadsheet, the same figures as a printable page, and the raw rows the reviewers asked for last spring. Only the first two are opened now, and the raw rows take most of the space.",
  "Each export is sent to the finance team on the first Monday of the quarter. They open the spreadsheet to check the totals, print the page for the meeting, and have not opened the raw rows since the spring review ended.",
  "The raw rows are still built every time, which takes eleven minutes of the forty the export runs, and they make the archive four times larger than the two files people read.",
] as const;
const BODY = SECTIONS.map(
  (section) => `<h2>${section}</h2>${PARAGRAPHS.map((text) => `<p>${text}</p>`).join("")}`,
).join("");
const RISK: RiskAssessment = {
  declared: {
    blast: { level: "medium", why: "The export job and its archive" },
    behavior: { level: "medium", why: "The raw rows stop being built" },
    undo: { level: "low", why: "One flag brings them back" },
    evidence: { level: "low", why: "Two exports compared" },
    sensitivity: { level: "low", why: "No personal data" },
    novelty: { level: "low", why: "A flag the job already reads" },
    deps: { level: "low", why: "Nothing added" },
  },
};

const map = () => document.querySelector<HTMLElement>(`${SHOWN_ENTRY} [data-card-mini-map]`);
const chart = () => document.querySelector<HTMLElement>(`${SHOWN_ENTRY} [data-card-aside]`);

/** Where the map and the chart stand, and which of the map's names a press at its middle reaches. */
function read() {
  const on = map();
  const aside = chart();
  if (!on || !aside) throw new Error("The card draws no map or no chart");
  const body = inShown("[data-card-body]");
  const bodyBox = body.getBoundingClientRect();
  const names = [...on.querySelectorAll<HTMLElement>("[data-card-mini-map-names] button")];
  return {
    map: on.getBoundingClientRect(),
    chart: aside.getBoundingClientRect(),
    contentRight: bodyBox.left + body.clientLeft + body.clientWidth,
    edge: mapEdge(body),
    bodyTop: bodyBox.top + body.clientTop,
    bodyBottom: bodyBox.top + body.clientTop + body.clientHeight,
    names: names.map((name) => name.getAttribute("aria-label")),
    pressable: names.map((name) => {
      const at = name.getBoundingClientRect();
      return name.contains(
        document.elementFromPoint(at.left + at.width / 2, at.top + at.height / 2),
      );
    }),
  };
}

/** The map in the body's end column from its top, clear of the chart beside it and inside the body's view, every name pressable. */
function expectClear(): void {
  const at = read();
  expect(at.map.left).toBeCloseTo(at.contentRight - at.edge - MAP_WIDTH, 0);
  expect(at.chart.right).toBeLessThanOrEqual(at.map.left);
  expect(at.map.top).toBeCloseTo(at.bodyTop, 0);
  expect(at.map.bottom).toBeLessThanOrEqual(at.bodyBottom + 0.5);
  expect(at.names.length).toBeGreaterThan(0);
  expect(at.pressable).toEqual(at.names.map(() => true));
}

test("a card's mini-map stands beside its risk chart, at the card's width and maximized, with every name pressable", async () => {
  const home = subscribed(await seededHome({ title: TITLE, body: BODY, risk: RISK }));
  const bridge = fakeBridge(home);
  answerStack(bridge, home);
  bridge.answer("inf:cards:seen-update", { ok: true });
  await openSize();
  await openWindow(bridge);
  await showCard(TITLE);
  await bodyDrawn(TITLE);
  await stageAtRest();
  await expect
    .poll(() => map()?.querySelectorAll("[data-card-mini-map-names] button").length)
    .toBe(SECTIONS.length);

  // Section: at the card's own width.
  expectClear();

  // Section: maximized, where the map is shortest.
  const maximize = page
    .getByRole("button", { name: MAXIMIZE_LABEL, exact: true })
    .query() as HTMLElement;
  maximize.focus();
  await userEvent.keyboard("{Enter}");
  await stageAtRest();
  await expect
    .poll(() => document.querySelector("[data-card-layer][data-card-maximized]") !== null)
    .toBe(true);
  await expect.poll(() => (map()?.getBoundingClientRect().height ?? 0) > 0).toBe(true);
  expectClear();
}, 60_000);

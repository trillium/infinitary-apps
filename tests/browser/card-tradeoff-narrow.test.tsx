import type { CardAction } from "@shared/cards";
import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { seededHome, subscribed } from "./freshHome";
import { bodyDrawn, inCardBody, stageAtRest } from "./stack";
import { openSize, openWindow } from "./window";

/**
 * The captain's report on a review card on the iPhone: "the card UI is
 * extremely large, too large for the graph it shows and the item choices as
 * small in comparison". Its two-heading tradeoff chart squeezed a three by
 * three plane into the phone's width, each option a slim column of small
 * words. A chart too narrow for three readable columns lists its options
 * instead, each the chart's width at the size of the question's other rows,
 * with each heading's level under its words, and a press anywhere on a row
 * picks it; a Mac window's regular card keeps the plane. The seed
 * (tests/helpers/browserHomes/card-tradeoff-narrow.ts) shows this decision in
 * a window whose look chose Radar, the drawing with a plane.
 */
const TITLE = "How to test the status agent before merge";
const ACTIONS: CardAction[] = [
  { id: "later", label: "Not now", variant: "secondary" },
  { id: "send", label: "Send my choice", variant: "primary", default: true },
];
const BODY = `<p>The review left one choice open: how the status agent's change is tried before it merges.</p>
<fieldset><legend>How should the status agent be tested before merge?</legend>
<label><input type="radio" name="trial" value="switch" required data-inf-current> Switch the server to the branch build, as planned</label>
<label><input type="radio" name="trial" value="load" required data-inf-recommended> Load only the new background service to test; install it after merge</label>
<label><input type="radio" name="trial" value="checks" required> Merge on the build checks; switch the server and check it after merge</label>
<label><input type="radio" name="trial" value="other" required data-inf-write-in> Something else</label>
<table data-inf-tradeoff>
<tr><td></td><th>Reliability</th><th>Assurance</th></tr>
<tr data-inf-option="switch"><td>Switch the server</td><td data-inf-level="low">the server runs a branch build</td><td data-inf-level="high">tried live before merge</td></tr>
<tr data-inf-option="load"><td>Load only the service</td><td data-inf-level="high">the server stays as it is</td><td data-inf-level="medium">the service tried alone</td></tr>
<tr data-inf-option="checks"><td>Merge on checks</td><td data-inf-level="high">nothing changes before merge</td><td data-inf-level="low">tried only after merge</td></tr>
</table></fieldset>`;

/** A phone's browser, as the web view's own phone tests draw it (docs/web-view.md, "A phone's width"). */
const PHONE = { width: 402, height: 874 };

/**
 * The chart as drawn: the plane's box, how many axis names show, the size
 * of the Something else row's words, and each option's mark in order with
 * its box, its words' size and each shown heading's name with the count of
 * pips drawn in the first pip's color (the first always shows a level).
 */
const drawn = () =>
  inCardBody(TITLE, () => {
    const plane = document.querySelector("[data-inf-tradeoff-plane]")?.getBoundingClientRect();
    const other = [...document.querySelectorAll("label")].find(
      (label) => label.textContent?.trim() === "Something else",
    );
    if (!plane || !other) throw new Error("The card drew no plane or no Something else row");
    return {
      plane: { left: Math.round(plane.left), width: Math.round(plane.width) },
      axes: [...document.querySelectorAll("[data-inf-tradeoff-axis]")].filter(
        (axis) => axis.getClientRects().length > 0,
      ).length,
      rowSize: getComputedStyle(other).fontSize,
      marks: [...document.querySelectorAll<HTMLElement>("[data-inf-tradeoff-pick]")].map((mark) => {
        const box = mark.getBoundingClientRect();
        const words = mark.querySelector("[data-inf-tradeoff-words]") as Element;
        return {
          option: mark.getAttribute("data-inf-tradeoff-pick"),
          left: Math.round(box.left),
          width: Math.round(box.width),
          size: getComputedStyle(words).fontSize,
          levels: [...mark.querySelectorAll("[data-inf-tradeoff-level]")]
            .filter((level) => level.getClientRects().length > 0)
            .map((level) => {
              const pips = [...level.querySelectorAll("i")].map(
                (pip) => getComputedStyle(pip).backgroundColor,
              );
              return [level.textContent, pips.filter((pip) => pip === pips[0]).length];
            }),
        };
      }),
    };
  });

/** The option the question has picked, and the marks drawn picked. */
const picked = () =>
  inCardBody(TITLE, () => ({
    checked: document.querySelector<HTMLInputElement>('input[name="trial"]:checked')?.value ?? null,
    marks: [...document.querySelectorAll("[data-inf-tradeoff-picked]")].map((mark) =>
      mark.getAttribute("data-inf-tradeoff-pick"),
    ),
  }));

test("a two-heading tradeoff chart lists its options at a phone's width, and a Mac window's card keeps the plane", async () => {
  const bridge = fakeBridge(
    subscribed(await seededHome({ title: TITLE, body: BODY, actions: ACTIONS })),
  );
  await openSize();
  await openWindow(bridge);
  await bodyDrawn(TITLE);
  await stageAtRest();

  // Section: the Mac window's regular card draws the plane: both axes, each
  // option in its own column, and no levels under its words.
  const wide = await drawn();
  expect(wide.axes).toBe(2);
  expect(new Set(wide.marks.map((mark) => mark.left)).size).toBe(3);
  for (const mark of wide.marks) {
    expect(mark.width, `${mark.option} sits in one column`).toBeLessThan(wide.plane.width / 2);
    expect(mark.levels).toEqual([]);
  }

  // Section: at a phone's width the chart lists its options in the order
  // the plane reads them, top row first, each the chart's width at the size
  // of the question's other rows, with each heading's level as its pips.
  await page.viewport(PHONE.width, PHONE.height);
  await expect.poll(async () => (await drawn()).axes).toBe(0);
  const narrow = await drawn();
  expect(narrow.marks.map((mark) => [mark.option, mark.levels])).toEqual([
    [
      "checks",
      [
        ["Reliability", 3],
        ["Assurance", 1],
      ],
    ],
    [
      "load",
      [
        ["Reliability", 3],
        ["Assurance", 2],
      ],
    ],
    [
      "switch",
      [
        ["Reliability", 1],
        ["Assurance", 3],
      ],
    ],
  ]);
  for (const mark of narrow.marks) {
    expect([mark.left, mark.width], `${mark.option} spans the chart`).toEqual([
      narrow.plane.left,
      narrow.plane.width,
    ]);
    expect(mark.size, `${mark.option}'s words`).toBe(narrow.rowSize);
  }

  // Section: a press at a listed row's far end, beyond where its plane
  // column ended, picks its option.
  const frame = document.querySelector<HTMLIFrameElement>(`iframe[title="${TITLE} body"]`);
  if (!frame) throw new Error("The card's body frame is missing");
  const row = await inCardBody(TITLE, () => {
    const box = document.querySelector('[data-inf-tradeoff-pick="load"]')?.getBoundingClientRect();
    if (!box) throw new Error("The chart drew no mark for load");
    return { x: box.right - 8, y: box.top + box.height / 2 };
  });
  expect(await picked()).toEqual({ checked: null, marks: [] });
  await userEvent.click(page.elementLocator(frame), { position: row });
  await expect.poll(picked).toEqual({ checked: "load", marks: ["load"] });
});

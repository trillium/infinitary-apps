import { expect, test } from "vitest";
import { page } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { seededHome } from "./freshHome";
import { bodyDrawn, inCardBody } from "./stack";
import { openSize, openWindow } from "./window";

/**
 * A picture group marked new draws the same New tag a single figure marked
 * new draws, and still shows its lead alone on its line with the other
 * pictures under it (docs/card-authoring.md, "Something new" and "Groups").
 * The bug this guards: the group's line break and the New tag were one
 * generated box, so a marked group's tag drew as an empty line about 4 px
 * tall and its first thumbnail moved up beside the lead.
 */

const TITLE = "Two new settings screens";

const SINGLE = {
  path: "shots/desktop-settings.png",
  alt: "The desktop settings screen",
  width: 1200,
  height: 600,
};
// A narrow lead: a thumbnail fits beside it, so only the group's line break keeps it under the lead.
const GROUP = [
  { path: "shots/phone-general.png", alt: "The phone's general settings", width: 180, height: 390 },
  { path: "shots/phone-accounts.png", alt: "The phone's accounts", width: 180, height: 390 },
  { path: "shots/phone-alerts.png", alt: "The phone's alerts", width: 180, height: 390 },
];

test("a picture group marked new draws the single figure's New tag and keeps its lead on its own line", async () => {
  const bridge = fakeBridge(await seededHome({ title: TITLE, single: SINGLE, group: GROUP }));
  bridge.answer("inf:cards:seen-update", { ok: true });
  await openSize();
  await openWindow(bridge);
  await expect.element(page.getByRole("region", { name: TITLE, exact: true })).toBeVisible();
  await bodyDrawn(TITLE);

  const read = await inCardBody(TITLE, async () => {
    await Promise.all([...document.images].map((image) => image.decode()));
    const round = (value: number) => Math.round(value * 100) / 100;
    const tag = (figure: Element) => {
      const style = getComputedStyle(figure, "::before");
      // A generated box is not in the DOM: a hidden probe anchored to it is measured instead.
      const mark = "data-browser-pseudo-box";
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(`[${mark}]::before { anchor-name: --browser-pseudo-box; }`);
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
      figure.setAttribute(mark, "");
      const probe = document.createElement("div");
      probe.style.cssText =
        "position: fixed; visibility: hidden; margin: 0; position-anchor: --browser-pseudo-box;" +
        " left: anchor(left); top: anchor(top);" +
        " width: anchor-size(width); height: anchor-size(height);";
      document.documentElement.append(probe);
      const box = probe.getBoundingClientRect();
      probe.remove();
      figure.removeAttribute(mark);
      document.adoptedStyleSheets = document.adoptedStyleSheets.filter((each) => each !== sheet);
      const at = figure.getBoundingClientRect();
      return {
        content: style.content,
        background: style.backgroundColor,
        border: [style.borderTopWidth, style.borderTopStyle, style.borderTopColor],
        radius: style.borderTopLeftRadius,
        padding: style.padding,
        font: [style.fontFamily, style.fontSize],
        color: style.color,
        box: {
          x: round(box.x - at.x),
          y: round(box.y - at.y),
          width: round(box.width),
          height: round(box.height),
        },
      };
    };
    const [single, group] = [...document.querySelectorAll("[data-inf-new]")];
    if (!single || !group) throw new Error("The body drew fewer than two figures marked new");
    return {
      single: tag(single),
      group: tag(group),
      pictures: [...group.querySelectorAll(":scope > img")].map((image) => {
        const box = image.getBoundingClientRect();
        return { top: box.top, bottom: box.bottom };
      }),
    };
  });

  expect(read.single.content).toBe('"New"');
  expect(read.group).toEqual(read.single);
  const [lead, ...thumbnails] = read.pictures;
  if (!lead) throw new Error("The group drew no lead");
  expect(thumbnails).toHaveLength(GROUP.length - 1);
  for (const thumbnail of thumbnails) expect(thumbnail.top).toBeGreaterThanOrEqual(lead.bottom);
  expect([...new Set(bridge.unanswered)]).toEqual([]);
});

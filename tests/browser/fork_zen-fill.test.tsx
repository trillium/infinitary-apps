import type { Appearance, ShellPreferences } from "@shared/preferences";
import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { MAXIMIZE_LABEL } from "../../src/renderer/src/design/cards/cardSizeWords";
import { fakeBridge } from "./bridge";
import { seededHome, subscribed } from "./freshHome";
import { answerStack, bodyDrawn, showCard, stageAtRest } from "./stack";
import { openWindow } from "./window";

/**
 * Intent (FORK-905, part zen-fill, the builder's spec on the approved plan): under html[data-zen] the card and the
 * message box fill the screen. Content stands 16 px from the screen's edges; the message box 12 px from the foot
 * with 24 px above it; the card takes maximizedPlacement in the room above the box; the list (440) stands at the
 * screen's edge with the card between; hiding the columns gives the card the whole width, and hiding the message
 * box lets it run to 16 px from the foot. Measured at 1920 x 1080, 1440 x 900 and 960 x 640.
 */

const TITLE = "Compare the two release plans";
const SHORT = "Keep the old blog addresses";
const ASK = "Which release plan should we ship?";
const REPLY = "I recommend the second plan; it keeps billing and login in one release.";
const BODY = Array.from(
  { length: 80 },
  (_, at) => `<p>Part ${at}. The first plan ships the login fix on Tuesday.</p>`,
).join("");

const root = document.documentElement;
const shell = () => import("../../src/renderer/src/app/store");

/** An element's box in the page, or null when it is not drawn. */
function box(selector: string) {
  const found = document.querySelector<HTMLElement>(selector);
  if (!found || found.getBoundingClientRect().width === 0) return null;
  const at = found.getBoundingClientRect();
  return {
    left: Math.round(at.left),
    top: Math.round(at.top),
    width: Math.round(at.width),
    height: Math.round(at.height),
    bottom: Math.round(at.bottom),
  };
}
const layer = () => box("[data-card-layer]");
const dock = () => box("[data-prompt-dock]");
const list = () => box('[data-view-column="list"]');
/** The card's own surface, which ends at its words when the card is short. */
const surface = () => box('[data-card-layer] [data-stage-entry="shown"] [data-card-surface]');

async function settle() {
  await stageAtRest();
  await new Promise((resolve) => setTimeout(resolve, 150));
  await stageAtRest();
}
const size = async (width: number, height: number) => {
  await page.viewport(width, height);
  await settle();
};

test("in Zen the card, its columns and the message box fill the screen at three sizes", {
  timeout: 90000,
}, async () => {
  const home = subscribed(
    await seededHome({ title: TITLE, body: BODY, shortTitle: SHORT, ask: ASK, reply: REPLY }),
  );
  const bridge = fakeBridge(home);
  answerStack(bridge, home);
  const read = home["inf:settings:appearance:get"] as Appearance;
  const appearance: Appearance = { ...read, zen: true, zenOffered: true };
  const prefs = home["inf:shell:preferences"] as ShellPreferences;
  bridge.answer("inf:settings:appearance:get", () => appearance);
  bridge.answer("inf:shell:preferences", () => ({ ...prefs, appearance }));
  await page.viewport(1920, 1080);
  await openWindow(bridge);
  await showCard(TITLE);
  await bodyDrawn(TITLE);
  await expect.poll(() => root.hasAttribute("data-zen")).toBe(true);
  await settle();

  const pager = () => box("[data-card-pager-lane] > div");

  // Section: 1920 x 1080. The list stands at the left edge, the card fills the room between it and the right edge,
  // 24 px of air stands between the card's foot and the message box, and the box's foot is 12 px up.
  expect(list()).toMatchObject({ left: 16, top: 16, width: 440 });
  expect(layer()).toMatchObject({ left: 16 + 440 + 16, top: 16, width: 1432 });
  expect(dock()).toMatchObject({ bottom: 1080 - 12, height: 52 });
  expect(surface()).toMatchObject({ top: 16, height: 976 });
  expect((surface()?.bottom ?? 0) + 24).toBe(dock()?.top);
  // The pager stands inside the card's foot, at its right, under the thread.
  expect(pager()).not.toBeNull();
  expect((pager()?.bottom ?? 0) <= (surface()?.bottom ?? 0)).toBe(true);
  expect((pager()?.left ?? 0) > (surface()?.left ?? 0) + (surface()?.width ?? 0) / 2).toBe(true);
  // The band is the thread side's alone (its reply slot), so the words' column runs to the card's foot.
  const shown = '[data-card-layer] [data-stage-entry="shown"]';
  const padding = (selector: string) =>
    getComputedStyle(document.querySelector(selector) as HTMLElement).paddingBottom;
  expect(padding(`${shown} [data-card-surface]`)).toBe("0px");
  expect(padding(`${shown} [data-card-reply-slot]`)).toBe("36px");
  // The list reaches the card's full height: its column and its own surface, which its usual 528 px cap no longer stops.
  expect(list()).toMatchObject({ height: 976 });
  expect(box('[data-view-column="list"] > *')).toMatchObject({ top: 16, height: 976 });
  // The last turn, seeded with a round, gives its lane back while the card is up.
  expect(document.querySelector("[data-last-turn-slot]")?.checkVisibility()).toBe(false);
  expect(Number.parseFloat(getComputedStyle(root).getPropertyValue("--last-turn-lane")) || 0).toBe(
    0,
  );

  // Section: 1440 x 900. The list folds and the card is the screen less 16 px at each edge.
  await size(1440, 900);
  expect(list()).toBeNull();
  expect(layer()).toMatchObject({ left: 16, top: 16, width: 1408 });
  expect(dock()?.bottom).toBe(900 - 12);
  expect(surface()).toMatchObject({ top: 16, height: 900 - 16 - 88 });

  // Section: 960 x 640.
  await size(960, 640);
  expect(layer()).toMatchObject({ left: 16, top: 16, width: 928 });
  expect(dock()?.bottom).toBe(640 - 12);
  expect(surface()).toMatchObject({ top: 16, height: 640 - 16 - 88 });

  // Section: the conversation stands in the list's place, 560 px at the right edge, and the card takes the rest.
  await size(1920, 1080);
  const { useShellStore } = await shell();
  useShellStore.getState().focusColumn("conversation");
  await settle();
  expect(list()).toBeNull();
  expect(box('[data-view-column="conversation"]')).toMatchObject({
    left: 1920 - 16 - 560,
    top: 16,
    width: 560,
    height: 976,
  });
  // The conversation's own card reaches the column's height; its usual cap stopped it at 820 px of 1080.
  expect(box('[data-view-column="conversation"] > *')).toMatchObject({ top: 16, height: 976 });
  expect(layer()).toMatchObject({ left: 16, top: 16, width: 1312 });
  useShellStore.getState().focusColumn("list");
  await settle();

  // Section: hiding the columns gives the card 1888 px at 1920 x 1080.
  useShellStore.setState({ sideBySideViews: false });
  await settle();
  expect(list()).toBeNull();
  expect(layer()).toMatchObject({ left: 16, top: 16, width: 1888 });
  expect(dock()?.bottom).toBe(1080 - 12);

  // Section: hiding the message box (a maximized card puts it aside) lets the card run to 16 px from the foot.
  await userEvent.click(page.getByRole("button", { name: MAXIMIZE_LABEL }));
  await settle();
  expect(root.hasAttribute("data-card-maximized")).toBe(true);
  expect(layer()).toMatchObject({ left: 16, top: 16, width: 1888 });
  expect(surface()?.bottom).toBe(1080 - 16);

  // Section: a short card ends at its words.
  await userEvent.keyboard("{Escape}");
  await settle();
  await showCard(SHORT);
  await settle();
  expect(surface()).not.toBeNull();
  expect(surface()?.height ?? Number.POSITIVE_INFINITY).toBeLessThan(400);
  // It keeps no band: the surface ends at its words, with nothing kept under them for the pager.
  expect(document.querySelector("[data-card-envelope]")?.hasAttribute("data-zen-reach")).toBe(
    false,
  );
  expect(padding(`${shown} [data-card-surface]`)).toBe("0px");
  expect(document.querySelector(`${shown} [data-card-reply-slot]`)).not.toBeNull();
  expect(padding(`${shown} [data-card-reply-slot]`)).toBe("0px");

  // Section: with no card up the message box stands where it did, 12 px from the foot.
  bridge.push("inf:cards", []);
  await settle();
  expect(document.querySelector("[data-card-layer]")).toBeNull();
  expect(dock()?.bottom).toBe(1080 - 12);
});

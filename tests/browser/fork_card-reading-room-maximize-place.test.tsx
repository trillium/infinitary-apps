import type { Appearance, ShellPreferences } from "@shared/preferences";
import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { seededHome, subscribed } from "./freshHome";
import { answerStack, bodyDrawn, inCardBody, inShown, showCard, stageAtRest } from "./stack";
import { openWindow } from "./window";

// The card-maximize journey's promise, "its reading place intact": Maximize keeps the part being read in view.
// A part only partly in view above the card's top edge must not become that place when two columns and the side thread open,
// and a part that stands whole in view must stay in view even when Maximize lands it at the foot of a column.

const TITLE = "Compare the two release plans";
const PARTS = 60;
const BODY =
  `<p>I recommend the second plan: it keeps billing and login in one release.</p>` +
  `<fieldset><legend>Which plan should ship?</legend>` +
  `<label><input type="radio" name="plan" value="one"> Ship Tuesday</label>` +
  `<label><input type="radio" name="plan" value="two"> Wait a week</label>` +
  `<label><input type="radio" name="plan" value="else" data-inf-write-in> Something else</label></fieldset>` +
  Array.from(
    { length: PARTS },
    (_, n) =>
      `<p data-part="${n + 1}">Part ${n + 1}. The first plan ships the login fix on Tuesday, and the second waits a week for the billing review so both land together.</p>`,
  ).join("");

const body = () => inShown("[data-card-body]");
const away = () => document.documentElement.hasAttribute("data-card-bars-away");

test("a part that starts in view stays in view when Maximize turns two columns on", {
  timeout: 90000,
}, async () => {
  const home = subscribed(await seededHome({ title: TITLE, body: BODY }));
  const bridge = fakeBridge(home);
  answerStack(bridge, home);
  const read = home["inf:settings:appearance:get"] as Appearance;
  const appearance: Appearance = { ...read, defaultCardSize: "usual" };
  const prefs = home["inf:shell:preferences"] as ShellPreferences;
  bridge.answer("inf:settings:appearance:get", () => appearance);
  bridge.answer("inf:shell:preferences", () => ({ ...prefs, appearance }));
  bridge.answer("inf:window:control", { maximized: false });
  await page.viewport(1280, 820);
  await openWindow(bridge);
  await showCard(TITLE);
  await bodyDrawn(TITLE);
  await stageAtRest();

  const frame = () => inShown("[data-card-body] iframe") as HTMLIFrameElement;
  const usualWidth = Math.round(frame().getBoundingClientRect().width);
  const edge = () => body().getBoundingClientRect().top - frame().getBoundingClientRect().top;
  const partBounds = (part: number) =>
    inCardBody(
      TITLE,
      (n) => {
        const rect = (
          document.querySelector(`[data-part="${n}"]`) as Element
        ).getBoundingClientRect();
        return { top: rect.top, bottom: rect.bottom };
      },
      part,
    );
  // Leave only the last 6 px of part 8 above the body's edge, so part 9 is the first part that starts in view.
  const eighth = await partBounds(8);
  body().scrollTop +=
    frame().getBoundingClientRect().top + eighth.bottom - (body().getBoundingClientRect().top + 6);
  await new Promise((done) => setTimeout(done, 300));
  expect((await partBounds(8)).bottom).toBeGreaterThan(edge());
  const reading = await inCardBody(
    TITLE,
    (top) =>
      Number(
        [...document.querySelectorAll<HTMLElement>("[data-part]")].find(
          (part) => part.getBoundingClientRect().top >= top - 1,
        )?.dataset.part ?? 0,
      ),
    edge(),
  );
  expect(reading).toBe(9);

  const startsInView = async (part: number) => {
    const scroller = body();
    const pageElement = scroller.querySelector("iframe");
    if (!pageElement) return false;
    const top = scroller.getBoundingClientRect().top - pageElement.getBoundingClientRect().top;
    const at = (await partBounds(part)).top;
    return at >= top - 1 && at <= top + scroller.clientHeight;
  };
  await userEvent.click(inShown("[data-card-size-toggle]"));
  await stageAtRest();
  await expect
    .poll(
      () => inCardBody(TITLE, () => document.documentElement.getAttribute("data-inf-columns")),
      {
        timeout: 15_000,
      },
    )
    .toBe("");
  await expect.poll(() => startsInView(reading), { timeout: 5000 }).toBe(true);
  expect(away()).toBe(false);

  // Restore, then scroll so part 8 stands whole at the top of the card: it must stay in view when
  // Maximize turns two columns on, even where it lands at the foot of the left column.
  await userEvent.click(inShown("[data-card-size-toggle]"));
  await stageAtRest();
  await expect
    .poll(() => inCardBody(TITLE, () => document.documentElement.getAttribute("data-inf-columns")))
    .toBeNull();
  const eighthTop = (await partBounds(8)).top;
  body().scrollTop += eighthTop - (edge() + 4);
  await new Promise((done) => setTimeout(done, 300));
  expect((await partBounds(8)).top).toBeGreaterThan(edge());
  await userEvent.click(inShown("[data-card-size-toggle]"));
  await stageAtRest();
  await expect
    .poll(
      () => inCardBody(TITLE, () => document.documentElement.getAttribute("data-inf-columns")),
      { timeout: 15_000 },
    )
    .toBe("");
  await expect.poll(() => startsInView(8), { timeout: 5000 }).toBe(true);
  // Let the layout-place window close before scrolling on.
  await new Promise((done) => setTimeout(done, 1700));

  // Read deep in the two-column card, narrow the frame as a restore does before its width message
  // arrives, then restore: the part being read must stay in view.
  body().scrollTop = Math.round((body().scrollHeight - body().clientHeight) * 0.85);
  await new Promise((done) => setTimeout(done, 300));
  const deep = await inCardBody(
    TITLE,
    (top) =>
      Number(
        [...document.querySelectorAll<HTMLElement>("[data-part]")].find(
          (part) => part.getBoundingClientRect().top >= top - 1,
        )?.dataset.part ?? 0,
      ),
    edge(),
  );
  expect(deep).toBeGreaterThan(15);
  frame().style.width = `${usualWidth}px`;
  await new Promise((done) => setTimeout(done, 300));
  inShown("[data-card-body]").closest<HTMLElement>("[data-stage-entry]")?.focus();
  await userEvent.keyboard("{Escape}");
  await stageAtRest();
  await expect
    .poll(() => inCardBody(TITLE, () => document.documentElement.getAttribute("data-inf-columns")))
    .toBeNull();
  await expect.poll(() => startsInView(deep), { timeout: 5000 }).toBe(true);
  frame().style.width = "";
});

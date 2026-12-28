import type { CardAction } from "@shared/cards";
import type { Appearance } from "@shared/preferences";
import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { seededHome, subscribed } from "./freshHome";
import { bodyDrawn, inCardBody, stageAtRest } from "./stack";
import { openSize, openWindow } from "./window";

/**
 * FORK-1286, the captain on a review card's three-heading radar: "I don't
 * really find that any more easy to understand than a bar chart ... what it
 * would look like if we had the representation of this graphic be like a
 * horizontal bar chart instead", and then to swap the drawing "as like
 * appearance options". A window with nothing chosen draws each option once
 * with a bar per heading filled to its level, the recommended option's in the
 * accent; a press on an option picks it; a phone's width puts the bars under
 * the words; and Settings, Appearance, Tradeoff charts switches the same card
 * to the radar by keyboard. The question is that review card's first, with
 * the computer's name left out; the seed
 * (tests/helpers/browserHomes/card-tradeoff-bars.ts) shows it.
 */
const TITLE = "Review: guard installing a model that passed";
const ACTIONS: CardAction[] = [
  { id: "later", label: "Not now", variant: "secondary" },
  { id: "send", label: "Send my choice", variant: "primary", default: true },
];
const BODY = `<p>The review left one choice open: how installing a model that passed is guarded.</p>
<fieldset><legend>How should installing a model that passed be guarded?</legend>
<label><input type="radio" name="install_guard" value="as-built" required data-inf-current> Leave it as built: install by voice is always refused <span class="inf-muted">no change</span></label>
<label><input type="radio" name="install_guard" value="any-device" required> Let any of your own devices install, like other calls <span class="inf-muted">small</span></label>
<label><input type="radio" name="install_guard" value="install-token" required data-inf-recommended> Add an install-only token, set up once on each Mac <span class="inf-muted">small to medium</span></label>
<label><input type="radio" name="install_guard" value="something-else" data-inf-write-in> Something else</label>
<table data-inf-tradeoff>
<tr><td></td><th>User experience</th><th>Security</th><th>Ship fast</th></tr>
<tr data-inf-option="as-built"><td>As built</td><td data-inf-level="low">install by voice never works</td><td data-inf-level="high">nothing new can install</td><td data-inf-level="high">nothing to build</td></tr>
<tr data-inf-option="any-device"><td>Any of your devices</td><td data-inf-level="high">install works from every device</td><td data-inf-level="medium">any signed-in device can install</td><td data-inf-level="high">a small change</td></tr>
<tr data-inf-option="install-token"><td>Install-only token</td><td data-inf-level="high">install works where it is set up</td><td data-inf-level="high">only a token holder installs</td><td data-inf-level="medium">a setup step on each Mac</td></tr>
</table></fieldset>`;

/** A phone's browser, as the web view's own phone tests draw it (docs/web-view.md, "A phone's width"). */
const PHONE = { width: 402, height: 874 };

/**
 * The chart as drawn: which drawing, and each option in order with its words'
 * box, its bars' box and each heading's shown name with the count of steps
 * drawn in its first step's color (the first step always shows a level) and
 * that color.
 */
const drawn = () =>
  inCardBody(TITLE, () => ({
    chart: document
      .querySelector("[data-inf-tradeoff-chart]")
      ?.getAttribute("data-inf-tradeoff-chart"),
    options: [...document.querySelectorAll<HTMLElement>("[data-inf-tradeoff-pick]")].map((mark) => {
      const words = mark.querySelector("[data-inf-tradeoff-words]")?.getBoundingClientRect();
      const bars = mark.querySelector("[data-inf-tradeoff-bars]")?.getBoundingClientRect();
      const names = [...mark.querySelectorAll("[data-inf-tradeoff-bar-name]")].filter(
        (name) => name.getClientRects().length > 0,
      );
      const firstStep = mark.querySelector("[data-inf-tradeoff-bar] i");
      return {
        option: mark.getAttribute("data-inf-tradeoff-pick"),
        words: words && { right: Math.round(words.right), bottom: Math.round(words.bottom) },
        bars: bars && { left: Math.round(bars.left), top: Math.round(bars.top) },
        levels: [...mark.querySelectorAll("[data-inf-tradeoff-bar]")].map((bar, i) => {
          const steps = [...bar.querySelectorAll("i")].map(
            (step) => getComputedStyle(step).backgroundColor,
          );
          return [names[i]?.textContent, steps.filter((step) => step === steps[0]).length];
        }),
        fill: firstStep && getComputedStyle(firstStep).backgroundColor,
      };
    }),
  }));

/** The option the question has picked, and the options drawn picked. */
const picked = () =>
  inCardBody(TITLE, () => ({
    checked:
      document.querySelector<HTMLInputElement>('input[name="install_guard"]:checked')?.value ??
      null,
    marks: [...document.querySelectorAll("[data-inf-tradeoff-picked]")].map((mark) =>
      mark.getAttribute("data-inf-tradeoff-pick"),
    ),
  }));

test("a tradeoff table draws as bars, picks by a press, stacks at a phone's width and switches to the radar in Appearance", async () => {
  const home = subscribed(await seededHome({ title: TITLE, body: BODY, actions: ACTIONS }));
  const read = home["inf:settings:appearance:get"];
  if (!read || typeof read === "function") throw new Error("The home reads no appearance");
  let saved: Appearance = read;
  const bridge = fakeBridge(home);
  bridge.answer("inf:settings:appearance:get", () => saved);
  bridge.answer("inf:settings:appearance:set", (appearance) => {
    saved = appearance;
    return saved;
  });
  await openSize();
  await openWindow(bridge);
  await bodyDrawn(TITLE);
  await stageAtRest();

  // Section: each option once, in the table's order, its words beside a bar
  // per heading with as many steps filled as its level, low one and high
  // three, and only the recommended option's bars in another color.
  const wide = await drawn();
  expect(wide.chart).toBe("bars");
  expect(wide.options.map((each) => [each.option, each.levels])).toEqual([
    [
      "as-built",
      [
        ["User experience", 1],
        ["Security", 3],
        ["Ship fast", 3],
      ],
    ],
    [
      "any-device",
      [
        ["User experience", 3],
        ["Security", 2],
        ["Ship fast", 3],
      ],
    ],
    [
      "install-token",
      [
        ["User experience", 3],
        ["Security", 3],
        ["Ship fast", 2],
      ],
    ],
  ]);
  const [asBuilt, anyDevice, token] = wide.options;
  expect(anyDevice?.fill).toBe(asBuilt?.fill);
  expect(token?.fill).not.toBe(asBuilt?.fill);
  for (const each of wide.options) {
    expect(each.bars?.left, `${each.option}'s bars sit right of its words`).toBeGreaterThan(
      each.words?.right ?? Number.POSITIVE_INFINITY,
    );
  }
  expect(new Set(wide.options.map((each) => each.bars?.left)).size, "the bars line up").toBe(1);

  // Section: a press on an option's words picks the question's own option.
  const frame = document.querySelector<HTMLIFrameElement>(`iframe[title="${TITLE} body"]`);
  if (!frame) throw new Error("The card's body frame is missing");
  const words = await inCardBody(TITLE, () => {
    const box = document
      .querySelector('[data-inf-tradeoff-pick="any-device"] [data-inf-tradeoff-words]')
      ?.getBoundingClientRect();
    if (!box) throw new Error("The chart drew no words for any-device");
    return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
  });
  expect(await picked()).toEqual({ checked: null, marks: [] });
  await userEvent.click(page.elementLocator(frame), { position: words });
  await expect.poll(picked).toEqual({ checked: "any-device", marks: ["any-device"] });

  // Section: at a phone's width each option's bars sit under its words.
  await page.viewport(PHONE.width, PHONE.height);
  await expect
    .poll(async () =>
      (await drawn()).options.every(
        (each) => (each.bars?.top ?? 0) >= (each.words?.bottom ?? Number.POSITIVE_INFINITY),
      ),
    )
    .toBe(true);
  await openSize();

  // Section: Settings, Appearance, Tradeoff charts reads Bars; the arrow key
  // chooses Radar, which is saved, and the card draws its radar.
  await userEvent.click(page.getByRole("button", { name: "Settings", exact: true }));
  await userEvent.click(page.getByRole("tab", { name: "Appearance", exact: true }));
  const charts = page.getByRole("radiogroup", { name: "Tradeoff charts", exact: true });
  const bars = charts.getByRole("radio", { name: "Bars", exact: true });
  await expect.element(bars).toBeChecked();
  (bars.element() as HTMLElement).focus();
  await userEvent.keyboard("{ArrowRight}");
  await expect.element(charts.getByRole("radio", { name: "Radar", exact: true })).toBeChecked();
  await expect.poll(() => saved.tradeoffChart).toBe("radar");
  await userEvent.keyboard("{Escape}");
  await expect.poll(async () => (await drawn()).chart).toBe("radar");
});

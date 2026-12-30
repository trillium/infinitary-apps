import { expect, test } from "vitest";
import { commands, page } from "vitest/browser";
import { figureDocument } from "../../src/listen/renderer/figureFrame";
import { figuresOf } from "../../src/listen/shared/figures";

/**
 * FORK-1286 draws a card's tradeoff table as bars wherever no window's look
 * chose the radar (docs/card-authoring.md, "The tradeoff chart"). Two readers
 * draw a card outside the window's own frame, each with a stylesheet of its
 * own: a client copy page, which a client reads in any browser
 * (docs/client-copy.md), and Infinitary Listen's figure frame
 * (docs/listen.md). Each must carry the bars' style, or a bar's steps draw
 * nothing and no level shows. The phones' card page has the window's
 * stylesheet and no look to read, so it names the bars itself. The question
 * is the review card the captain pointed at, with the computer's name left
 * out.
 */
const TITLE = "Review: guard installing a model that passed";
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

/** The table's levels as steps filled, low one and high three, option by option. */
const FILLED = [
  ["as-built", [1, 3, 3]],
  ["any-device", [3, 2, 3]],
  ["install-token", [3, 3, 2]],
];

/** A phone's browser, where a client copy is read (client-copy-pictures.test.ts). */
const PHONE = { width: 390, height: 844 };

/** `html` drawn in a frame of the test's page, as a browser draws the file. */
async function framed(html: string): Promise<Document> {
  const frame = document.createElement("iframe");
  frame.style.cssText = "position:fixed;inset:0;width:100%;height:100%;border:0";
  const loaded = new Promise((done) => frame.addEventListener("load", done, { once: true }));
  frame.srcdoc = html;
  document.body.append(frame);
  await loaded;
  return frame.contentDocument as Document;
}

/**
 * Each option's bars as drawn: per heading, how many of its steps draw wider
 * than nothing in its first step's color (the first step always shows a
 * level).
 */
function bars(body: Document) {
  const view = body.defaultView as Window;
  return [
    ...body.querySelectorAll('[data-inf-tradeoff-chart="bars"] [data-inf-tradeoff-pick]'),
  ].map((mark) => [
    mark.getAttribute("data-inf-tradeoff-pick"),
    [...mark.querySelectorAll("[data-inf-tradeoff-bar]")].map((bar) => {
      const steps = [...bar.querySelectorAll("i")].map((step) => ({
        wide: step.getBoundingClientRect().width > 0,
        color: view.getComputedStyle(step).backgroundColor,
      }));
      const first = steps[0]?.color;
      return steps.filter((step) => step.wide && step.color === first).length;
    }),
  ]);
}

test("a client copy page draws a card's tradeoff table as bars filled to each level", async () => {
  const html = await commands.clientCopyPage([{ title: TITLE, body: BODY, pictures: [] }]);
  await page.viewport(PHONE.width, PHONE.height);
  const pageDocument = await framed(html);
  const card = pageDocument.querySelector<HTMLIFrameElement>(`iframe[title="${TITLE}"]`);
  if (!card?.contentDocument) throw new Error(`The page drew no card called ${TITLE}`);
  await expect.poll(() => bars(card.contentDocument as Document)).toEqual(FILLED);
});

test("Infinitary Listen draws a card's tradeoff table as bars filled to each level", async () => {
  const figures = figuresOf(BODY, new Map());
  const body = await framed(figureDocument(figures.html, "en", "ltr", "dark"));
  await expect.poll(() => bars(body)).toEqual(FILLED);
});

test("the phones' card page draws a card's tradeoff table as bars", async () => {
  window.webkit = { messageHandlers: { cardHost: { postMessage: async () => null } } };
  await import("../../ios/Infinitary/CardRuntime/cardHost");
  await window.phoneCard.mount({
    body: BODY,
    theme: "dark",
    fill: [],
    readOnly: false,
    actions: [],
    width: "wide",
  });
  // The card's frame shares no origin with its page, so its markup is read as the page wrote it.
  const markup = document.querySelector<HTMLIFrameElement>("iframe[srcdoc*='install_guard']");
  const drawn = new DOMParser().parseFromString(markup?.srcdoc ?? "", "text/html");
  expect(
    [...drawn.querySelectorAll("[data-inf-tradeoff-chart]")].map((chart) => [
      chart.getAttribute("data-inf-tradeoff-chart"),
      chart.querySelectorAll("[data-inf-tradeoff-bar]").length,
    ]),
  ).toEqual([["bars", 9]]);
});

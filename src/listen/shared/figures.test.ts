import { DomUtils, parseDocument } from "htmlparser2";
import { describe, expect, it } from "vitest";
import { figuresOf, pictureNamesOf } from "./figures";

// The captain's ask for Infinitary Listen (docs/listen.md): "I only really
// need the charts the card is suggesting". The journey shows a card's own
// drawings alone; these are the other figures a card carries. The question
// is a real one the captain answered (which pages a kept browser sign-in
// keeps), as a reviewer wrote it under the marked-table rules.

const QUESTION = "Which pages should stay signed in for later tasks along with the site?";
const TRADEOFF = `<p>Keep only the pages the site sent you through.</p>
<fieldset><legend>${QUESTION}</legend>
<label><input type="radio" name="via" value="as-built" required data-inf-current> Keep every page you open while you hold control <span class="inf-muted">no further change</span></label>
<label><input type="radio" name="via" value="redirects-only" required data-inf-recommended> Keep only pages the site sent you through, not ones you opened <span class="inf-muted">medium</span></label>
<label><input type="radio" name="via" value="something-else" data-inf-write-in> Something else</label>
<table data-inf-tradeoff>
<tr><th></th><th>Security</th><th>Reliability</th><th>Ship fast</th></tr>
<tr data-inf-option="as-built"><th>Keep every page</th><td data-inf-level="low">later tasks open your mail</td><td data-inf-level="high">every sign-in still works</td><td data-inf-level="high">ready now</td></tr>
<tr data-inf-option="redirects-only"><th>Only pages the site sent you through</th><td data-inf-level="high">pages you opened stay yours</td><td data-inf-level="high">every sign-in still works</td><td data-inf-level="medium">a medium change</td></tr>
</table>
<p>My pick: only pages the site sent you through.</p></fieldset>`;

/** A picture the home minted for a card of task 81a74948, as a crewmate's card names it. */
const MINTED = "81a74948-0123456789abcdef0123456789abcdef.png";
const PICTURES = `<p>The stack now draws the merged card's tile.</p>
<figure class="inf-pictures"><img src="app-frame://images/${MINTED}" alt="The tile under the reply"><figcaption>After</figcaption></figure>
<p>As the issue showed it: <img src="https://example.com/issue-screenshot.png" alt="Reported"></p>`;

/** The elements of `html` the test names, as the frame would hold them. */
function elements(html: string, ...names: string[]) {
  return DomUtils.findAll((node) => names.includes(node.name), parseDocument(html).children);
}

describe("figuresOf", () => {
  // FORK-1286: Listen draws the tradeoff chart as bars, as every reader without a window's look does.
  it("draws a tradeoff table as bars at each option's levels, captioned with its question, and no control", () => {
    const figures = figuresOf(TRADEOFF, new Map());
    expect(figures.count).toBe(1);
    const charts = elements(figures.html, "div").filter(
      (one) => one.attribs["data-inf-tradeoff-chart"] !== undefined,
    );
    expect(charts.map((one) => one.attribs["data-inf-tradeoff-chart"])).toEqual(["bars"]);
    const levels = elements(figures.html, "span").flatMap((one) =>
      one.attribs["data-inf-tradeoff-bar"] === undefined
        ? []
        : [one.attribs["data-inf-tradeoff-bar"]],
    );
    expect(levels).toEqual(["low", "high", "high", "high", "high", "medium"]);
    expect(elements(figures.html, "figcaption").map((one) => DomUtils.textContent(one))).toEqual([
      QUESTION,
    ]);
    expect(elements(figures.html, "input", "label", "table", "legend")).toHaveLength(0);
    expect(figures.html).not.toContain("My pick");
  });

  it("shows a minted picture from its bytes and leaves out a picture from anywhere else", () => {
    expect(pictureNamesOf(PICTURES)).toEqual([MINTED]);
    const figures = figuresOf(PICTURES, new Map([[MINTED, "data:image/png;base64,iVBORw0KGgo="]]));
    expect(figures.count).toBe(1);
    expect(elements(figures.html, "img").map((one) => one.attribs.src)).toEqual([
      "data:image/png;base64,iVBORw0KGgo=",
    ]);
    // Without its bytes, the minted picture leaves nothing to draw.
    expect(figuresOf(PICTURES, new Map()).html).not.toContain("<img");
  });

  it("leaves a folded figure folded and keeps nothing that runs or links", () => {
    const body = `<figure aria-label="Load by hour" onclick="steal()"><svg viewBox="0 0 10 10"><a href="https://example.com"><rect width="5" height="5"/></a><script>steal()</script></svg><button>Zoom</button></figure>
<details><summary>Evidence</summary><figure><svg viewBox="0 0 4 4"><circle r="2"/></svg></figure></details>`;
    const figures = figuresOf(body, new Map());
    expect(figures.count).toBe(1);
    expect(figures.html).not.toMatch(/onclick|href|<script|<button|steal/);
    expect(figures.html).toContain("<rect");
  });
});

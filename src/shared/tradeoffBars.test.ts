import { DomUtils, parseDocument } from "htmlparser2";
import { describe, expect, it } from "vitest";
import { cardBodyMarkup } from "./cardBodyMarkup";
import type { CardNote } from "./cardNotes";
import { noteWhere } from "./cardNoteWhere";
import { cardNavigationParts } from "./cardParts";
import { cardWindowLength } from "./cardSize";
import { DEFAULT_TRADEOFF_CHART, TRADEOFF_CHARTS } from "./tradeoffChartStyle";

// FORK-1286, the captain on a review card's three-heading radar: "I don't really
// find that any more easy to understand than a bar chart ... what it would look
// like if we had the representation of this graphic be like a horizontal bar
// chart instead", then to "swap the visualization ... as like appearance
// options", since the card supplies the table and the app draws it. The
// question is that review card's first, its options and levels as the reviewer
// wrote them, with the computer's name left out.

const QUESTION = `<fieldset><legend>How should installing a model that passed be guarded?</legend>
<label><input type="radio" name="install_guard" value="as-built" required data-inf-current> Leave it as built: install by voice is always refused <span class="inf-muted">no change</span></label>
<label><input type="radio" name="install_guard" value="any-device" required> Let any of your own devices install, like other calls <span class="inf-muted">small</span></label>
<label><input type="radio" name="install_guard" value="install-token" required data-inf-recommended> Add an install-only token, set up once on each Mac <span class="inf-muted">small to medium</span></label>
<label><input type="radio" name="install_guard" value="something-else" data-inf-write-in> Something else</label>
<table data-inf-tradeoff>
<tr><td></td><th>User experience</th><th>Security</th><th>Ship fast</th></tr>
<tr data-inf-option="as-built"><td>As built</td><td data-inf-level="low">install by voice never works</td><td data-inf-level="high">nothing new can install</td><td data-inf-level="high">nothing to build</td></tr>
<tr data-inf-option="any-device"><td>Any of your devices</td><td data-inf-level="high">install works from every device</td><td data-inf-level="medium">any signed-in device can install</td><td data-inf-level="high">a small change</td></tr>
<tr data-inf-option="install-token"><td>Install-only token</td><td data-inf-level="high">install works where it is set up</td><td data-inf-level="high">only a token holder installs</td><td data-inf-level="medium">a setup step on each Mac</td></tr>
</table>
<p>Pick: install-only token. It keeps install guarded; it costs a one-time setup per Mac.</p></fieldset>`;

/** The same question weighed under two headings, User experience and Security. */
const TWO_HEADINGS = QUESTION.replace("<th>Ship fast</th>", "").replace(
  /<td data-inf-level="(?:high|medium)">(?:nothing to build|a small change|a setup step on each Mac)<\/td>/g,
  "",
);

type Node = { attribs?: Record<string, string>; children?: Node[] };

/** Each option the chart draws, in order: its value, its pills' marks, and each bar's heading and level. */
function options(html: string) {
  const document = parseDocument(html) as unknown as Node;
  const chart = DomUtils.findOne(
    (node) => node.attribs?.["data-inf-tradeoff-chart"] !== undefined,
    document.children as never,
  ) as unknown as Node | null;
  const marks = DomUtils.findAll(
    (node) => node.attribs?.["data-inf-tradeoff-pick"] !== undefined,
    (chart?.children ?? []) as never,
  ) as unknown as Node[];
  return {
    chart: chart?.attribs?.["data-inf-tradeoff-chart"],
    options: marks.map((mark) => {
      const bars = DomUtils.findAll(
        (node) => node.attribs?.["data-inf-tradeoff-bar"] !== undefined,
        mark.children as never,
      ) as unknown as Node[];
      const names = DomUtils.findAll(
        (node) => node.attribs?.["data-inf-tradeoff-bar-name"] !== undefined,
        mark.children as never,
      );
      return {
        option: mark.attribs?.["data-inf-tradeoff-pick"],
        current: mark.attribs?.["data-inf-tradeoff-current"] !== undefined,
        recommended: mark.attribs?.["data-inf-tradeoff-recommended"] !== undefined,
        bars: bars.map((bar, i) => [
          DomUtils.textContent(names[i] as never),
          bar.attribs?.["data-inf-tradeoff-bar"],
        ]),
      };
    }),
  };
}

describe("a tradeoff table drawn as bars", () => {
  it("draws each option once in the table's order, with a bar per heading at the option's level", () => {
    const html = cardBodyMarkup(QUESTION, [], DEFAULT_TRADEOFF_CHART).html;
    expect(options(html)).toEqual({
      chart: "bars",
      options: [
        {
          option: "as-built",
          current: true,
          recommended: false,
          bars: [
            ["User experience", "low"],
            ["Security", "high"],
            ["Ship fast", "high"],
          ],
        },
        {
          option: "any-device",
          current: false,
          recommended: false,
          bars: [
            ["User experience", "high"],
            ["Security", "medium"],
            ["Ship fast", "high"],
          ],
        },
        {
          option: "install-token",
          current: false,
          recommended: true,
          bars: [
            ["User experience", "high"],
            ["Security", "high"],
            ["Ship fast", "medium"],
          ],
        },
      ],
    });
    // Each option's words are its label's own, and the table as written folds under the chart.
    expect(html).toContain(
      '<span data-inf-tradeoff-words>Add an install-only token, set up once on each Mac <span class="inf-muted">small to medium</span></span>',
    );
    expect(html).toContain(
      "<details data-inf-tradeoff-table><summary>The tradeoff as a table</summary><table data-inf-tradeoff",
    );
  });

  it("draws two headings as bars too, rather than the plane", () => {
    expect(options(cardBodyMarkup(TWO_HEADINGS, [], DEFAULT_TRADEOFF_CHART).html)).toMatchObject({
      chart: "bars",
      options: [
        {
          option: "as-built",
          bars: [
            ["User experience", "low"],
            ["Security", "high"],
          ],
        },
        {
          option: "any-device",
          bars: [
            ["User experience", "high"],
            ["Security", "medium"],
          ],
        },
        {
          option: "install-token",
          bars: [
            ["User experience", "high"],
            ["Security", "high"],
          ],
        },
      ],
    });
  });

  it("draws the radar and the plane for a window whose look chose Radar", () => {
    expect(options(cardBodyMarkup(QUESTION, [], "radar").html).chart).toBe("radar");
    expect(options(cardBodyMarkup(TWO_HEADINGS, [], "radar").html).chart).toBe("scatter");
  });

  // FORK-2120: upstream's shared page test presses an option where upstream's drawing puts it, and
  // its cards name no drawing. Bars there put a row as wide as the card under the press instead.
  it("leaves upstream's drawing to a caller that names none", () => {
    expect(options(cardBodyMarkup(QUESTION).html).chart).toBe("radar");
    expect(options(cardBodyMarkup(TWO_HEADINGS).html).chart).toBe("scatter");
  });

  // The core measures every card before it is shown, so the captain never sees one that cannot
  // open (cardSize.ts): a window drawing the radar receives the longer markup.
  it("is measured for the window at its longer drawing", () => {
    const radar = cardBodyMarkup(QUESTION, [], "radar").html.length;
    expect(radar).toBeGreaterThan(cardBodyMarkup(QUESTION, [], "bars").html.length);
    expect(cardWindowLength(QUESTION)).toBeGreaterThanOrEqual(radar);
  });

  // A note the captain makes on a card is counted over the text their window drew, and the core
  // names its place from that count, so each drawing a window may show must place it. The words
  // are the first option's on the chart, which the radar draws after that option's headings and
  // the bars before them, so the two drawings count them at different characters.
  it.each(TRADEOFF_CHARTS)("places a note picked on the chart under the %s drawing", (chart) => {
    const [part] = cardNavigationParts(QUESTION);
    if (!part) throw new Error("the question is no part");
    const drawn = DomUtils.findOne(
      (node) => node.attribs?.["data-inf-target"] === String(part.start),
      parseDocument(cardBodyMarkup(QUESTION, [], chart).html).children as never,
    );
    const text = DomUtils.textContent(drawn as never);
    const excerpt = "always refused";
    const start = text.indexOf(excerpt);
    const note: CardNote = {
      start: part.start,
      key: part.key,
      kind: "text",
      excerpt,
      span: { start, end: start + excerpt.length },
      comment: "refused even from my own Mac?",
      line: 1,
    };
    expect(noteWhere({ body: QUESTION }, note)).toEqual({
      found: true,
      line: "Leave it as built: install by voice is always refused no change",
      question: "How should installing a model that passed be guarded?",
    });
  });
});

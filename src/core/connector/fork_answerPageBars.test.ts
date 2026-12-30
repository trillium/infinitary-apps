import { DomUtils, parseDocument } from "htmlparser2";
import { expect, it } from "vitest";
import { cardPage } from "./answerPage";

/**
 * FORK-1286 draws a card's tradeoff table as bars for every reader without a
 * window's look (docs/card-authoring.md, "The tradeoff chart"), and a client's
 * answer page is one. The page names the bars itself, since the card's markup
 * draws upstream's radar for a caller that names nothing.
 */
const BODY = `<fieldset><legend>Which poster goes up?</legend>
<label><input type="radio" name="poster" value="photo" data-inf-recommended> The photo</label>
<label><input type="radio" name="poster" value="drawing"> The drawing</label>
<table data-inf-tradeoff>
<tr><td></td><th>Easy to read</th><th>Ready soon</th><th>Low cost</th></tr>
<tr data-inf-option="photo"><td>Photo</td><td data-inf-level="high">large words</td><td data-inf-level="high">done today</td><td data-inf-level="medium">one print</td></tr>
<tr data-inf-option="drawing"><td>Drawing</td><td data-inf-level="medium">small words</td><td data-inf-level="low">next week</td><td data-inf-level="high">no print</td></tr>
</table></fieldset>`;

it("draws a card's tradeoff table as bars on a client's answer page", () => {
  const page = parseDocument(
    cardPage({
      card: { id: "card-poster", title: "The poster", body: BODY, actions: [] },
      style: "",
    }),
  );
  const frame = DomUtils.findOne((node) => node.name === "iframe", page.children);
  const body = parseDocument(frame?.attribs.srcdoc ?? "");
  const charts = DomUtils.findAll(
    (node) => node.attribs["data-inf-tradeoff-chart"] !== undefined,
    body.children,
  );
  expect(charts.map((chart) => chart.attribs["data-inf-tradeoff-chart"])).toEqual(["bars"]);
});

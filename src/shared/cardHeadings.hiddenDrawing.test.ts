import { parseDocument } from "htmlparser2";
import { describe, expect, it } from "vitest";
import { type DomNode, textOf } from "./cardHeadings";

// FORK-115, part tall-step-diagrams: a step diagram's hidden top-to-bottom drawing repeats the
// wide one's words, so a reader that lists a card's words reads them once.
const DRAWINGS =
  '<figure aria-label="Steps"><svg data-inf-drawing="wide"><text>Lint</text></svg>' +
  '<svg data-inf-drawing="tall" style="display:none"><text>Lint</text></svg></figure>';

describe("a diagram's hidden drawing", () => {
  it("adds no words to the text of a figure, which lists each word once", () => {
    const figure = parseDocument(DRAWINGS).children[0] as unknown as DomNode;
    expect(textOf(figure).trim()).toBe("Lint");
  });
});

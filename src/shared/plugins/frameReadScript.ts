import { FRAME_READ_LINE_MAX, FRAME_READ_LINES_MAX } from "./bridge";
import { FRAME_READ_RULE } from "./frameRead.generated";

/**
 * Trusted bridge code for reading a card aloud (docs/card-authoring.md, "Reading a card aloud"). On `read` the bridge
 * hands out the body's lines in drawn order by the shared reading rule the phone runs too (`src/shared/readAloud.ts`),
 * with the document's language; while the host's `reading` is on, a click on a line that is not a control names it
 * in `read-jump` and still does what it does. The rule lives inside the bridge's closure, so the body's scripts
 * cannot reach it.
 */
export const FRAME_READ_SCRIPT = `
  ${FRAME_READ_RULE}
  // The last read's owners, which a click names a line by, and whether the host reads them now. Named apart from
  // the bridge's own reading function, the height it reports, which a var of that name would replace.
  var aloud = { map: null, on: false };
  function readLines(seq) {
    var map = infReadAloud.readBody(document.body || document.documentElement);
    aloud.map = map;
    var lines = map.lines.slice(0, ${FRAME_READ_LINES_MAX}).map(function (line) {
      var text = line.text.slice(0, ${FRAME_READ_LINE_MAX});
      return line.recommended ? { text: text, recommended: true } : { text: text };
    });
    post({ type: "read-lines", seq: seq, lines: lines, language: (document.documentElement.lang || "").slice(0, 64) });
  }
  document.addEventListener("click", function (event) {
    if (!aloud.on || !aloud.map || !(event.target instanceof Element)) return;
    var line = infReadAloud.lineAt(aloud.map, event.target);
    if (line >= 0 && line < ${FRAME_READ_LINES_MAX}) post({ type: "read-jump", line: line });
  }, true);
`;

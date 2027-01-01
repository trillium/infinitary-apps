import { z } from "zod";

/**
 * A card page's headings for a screen's place (docs/screens.md, "Moving what a
 * screen shows"). They come two ways: with the words of a `find-read`, so a
 * mark can reach them, or alone on `headings-read`, which leaves the page's
 * one finding, and whoever has it open, as it is, and can open the closed
 * sections over one of them where no mark may.
 */

/** The page's half, which `readFind` (./frameFindScript.ts) calls with the words it walked. */
export const FRAME_HEADINGS_SCRIPT = `// The page's headings and every other element with an id (level 0, an anchor), each with the span of its words in the text read (so a mark reaches it), its id and its top in the page; an element with an id and no words is handed out with its top alone.
  function readHeadings(nodes, starts, limit) {
    var found = [], elements = document.querySelectorAll("h1,h2,h3,h4,h5,h6,[id]"), from = 0, headings = 0, anchors = 0;
    for (var h = 0; h < elements.length && (headings < 200 || anchors < 200); h++) {
      var el = elements[h], first = -1, last = -1, heading = /^H[1-6]$/.test(el.tagName);
      // Elements come in page order, so each scan resumes where the nodes before this element end.
      while (from < nodes.length && !el.contains(nodes[from]) && (el.compareDocumentPosition(nodes[from]) & Node.DOCUMENT_POSITION_PRECEDING)) from++;
      for (var n = from; n < nodes.length && starts[n] < limit; n++) {
        if (el.contains(nodes[n])) { if (first < 0) first = n; last = n; }
        else if (first >= 0 || (el.compareDocumentPosition(nodes[n]) & Node.DOCUMENT_POSITION_FOLLOWING)) break;
      }
      // A kind whose cap is reached is passed over, so the other still reaches every element.
      if (heading ? headings >= 200 : anchors >= 200) continue;
      // A closed section still answers with boxes, so only checkVisibility tells its contents are not drawn.
      var drawn = typeof el.checkVisibility === "function" ? el.checkVisibility() : el.getClientRects().length > 0, top = drawn ? Math.max(0, el.getBoundingClientRect().top + window.scrollY) : undefined;
      if (first < 0) {
        if (!heading && el.id && drawn) { anchors++; found.push({ text: "", level: 0, start: 0, end: 0, id: el.id.slice(0, 100), top: top }); }
        continue;
      }
      var start = starts[first], end = Math.min(limit, starts[last] + nodes[last].data.length);
      if (end <= start) continue;
      var entry = { text: (el.textContent || "").replace(/\\s+/g, " ").trim().slice(0, 200), level: heading ? Number(el.tagName.charAt(1)) : 0, start: start, end: end };
      if (!entry.text) continue;
      if (el.id) entry.id = el.id.slice(0, 100);
      if (top !== undefined) entry.top = top;
      if (heading) headings++; else anchors++;
      found.push(entry);
    }
    return found;
  }
  function postHeadings(seq, nodes, starts, limit, open) {
    var folds = [], at = starts.indexOf(open);
    for (var el = at < 0 ? null : nodes[at].parentElement; el; el = el.parentElement) if (el.tagName === "DETAILS" && !el.open) folds.push({ fold: el, style: el.getAttribute("style") });
    // No script sees an opening fold's slide (reveals.css), so these open with none: each top read is then where its heading rests.
    folds.forEach(function (one) { one.fold.style.setProperty("--dur-fast", "0ms"); one.fold.open = true; });
    var headings = readHeadings(nodes, starts, limit);
    folds.forEach(function (one) { if (one.style === null) one.fold.removeAttribute("style"); else one.fold.setAttribute("style", one.style); });
    if (folds.length) resize();
    post({ type: "page-headings", seq: seq, headings: headings });
  }`;

/** The headings and anchors (level 0) with their spans in the page's words, ids and tops; `wordsMax` is the longest text read. */
export const frameHeadingsSchema = (wordsMax: number) =>
  z
    .array(
      z.object({
        text: z.string().max(200),
        level: z.number().int().min(0).max(6),
        start: z.number().int().nonnegative().max(wordsMax),
        end: z.number().int().nonnegative().max(wordsMax),
        id: z.string().max(100).optional(),
        top: z.number().finite().nonnegative().max(1_000_000).optional(),
      }),
    )
    .max(400);

export type FrameHeading = z.infer<ReturnType<typeof frameHeadingsSchema>>[number];

/** The window's ask for the headings alone, with the number its answer carries back. */
export type FrameHeadingsRead = {
  type: "headings-read";
  document: string;
  seq: number;
  /** Where the words of one heading or anchor start: the closed sections holding it open first, so the answer has its top. */
  open?: number;
};

/**
 * The page's answer to a `headings-read` of that number. The bridge's own
 * schema (./bridge.ts) hands in its version marker, correlation id and longest
 * text, so this file needs nothing from it.
 */
export const frameHeadingsMessage = <F extends z.ZodType, S extends z.ZodType>(
  fm: F,
  seq: S,
  wordsMax: number,
) =>
  z.object({
    fm,
    type: z.literal("page-headings"),
    document: z.string(),
    seq,
    headings: frameHeadingsSchema(wordsMax),
  });

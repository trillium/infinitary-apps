import { FRAME_HATS_EDIT_MAX, FRAME_HATS_LINE_MAX, FRAME_HATS_LINES_MAX } from "./bridge";

/**
 * Trusted bridge code for Cursorless hats on a card's page, a panel or the
 * file viewer (docs/hats.md, "Cards, panels and files"), spliced into
 * `FRAME_BRIDGE_SCRIPT` (./frameScript.ts). The window owns the hats: on
 * `hats-read` the bridge hands out the lines of words its page shows inside the
 * part of the frame that shows in the window, on `hats-place` it answers where
 * each hat's character sits, and on `hats-act` it selects a word, clicks the
 * link or button around it, or edits a text box. The messages come only from
 * the window, for the current document, so the page's own script cannot start
 * them; what the bridge hands out is the page's own text, which the page's
 * script could always read, and a forged answer from the page reaches only the
 * hats drawn over that one frame.
 *
 * A line is the unit Annotate lights: a paragraph, a bullet or a table row,
 * across the bold words and links inside it. Every box that is not inline
 * stands alone, so a button or a flex item is a line of its own. This is the
 * same grouping as `scanHatLines` in the window (src/renderer/src/hats/
 * hatTargets.ts); keep the two together. A text box whose value is secret
 * (a password or a one-time code) is never read, placed or edited.
 */
export const FRAME_HATS_SCRIPT = `
  var hatsRound = { seq: 0, lines: [] };
  var hatsIds = new WeakMap();
  var hatsNextId = 1;
  var HATS_REJECT = "script,style,noscript,template,svg,title,select,option,[data-inf-hats-mirror]";
  var HATS_FIELD_TYPES = /^(text|search|email|url|tel)$/;
  var HATS_SECRET = /(password|one-time-code|cc-number|cc-csc)/;
  var HATS_FOLLOW = "a[href], button, [role=button], [role=link], [role=tab], summary, label, [data-inf-action], [data-inf-draft]";
  function hatsIdOf(thing) {
    var id = hatsIds.get(thing);
    if (!id) { id = hatsNextId++; hatsIds.set(thing, id); }
    return id;
  }
  function hatsFieldOf(node) {
    if (node.localName === "textarea") return !HATS_SECRET.test(node.autocomplete || "") ? node : null;
    if (node.localName !== "input" || !HATS_FIELD_TYPES.test(node.type || "text")) return null;
    return HATS_SECRET.test(node.autocomplete || "") ? null : node;
  }
  function hatsSeen(element, memo) {
    var known = memo.get(element);
    if (known !== undefined) return known;
    var style = getComputedStyle(element), parent = element.parentElement;
    var ok = style.display !== "none" && style.visibility === "visible" && Number.parseFloat(style.opacity) > 0.05 && (!parent || hatsSeen(parent, memo));
    memo.set(element, ok);
    return ok;
  }
  function hatsInline(element, memo) {
    var known = memo.get(element);
    if (known !== undefined) return known;
    var display = getComputedStyle(element).display;
    var inline = display === "inline" || display === "contents";
    memo.set(element, inline);
    return inline;
  }
  function hatsUnit(element, memo) {
    var at = element;
    while (at.parentElement && at.localName !== "td" && at.localName !== "th" && hatsInline(at, memo)) at = at.parentElement;
    return ((at.localName === "td" || at.localName === "th") && at.closest("tr")) || at;
  }
  // The box that clips this element's words: every ancestor that hides or scrolls its overflow, cut to the part that shows.
  function hatsClip(element, view, memo) {
    var known = memo.get(element);
    if (known !== undefined) return known;
    var parent = element.parentElement;
    var clip = parent ? hatsClip(parent, view, memo) : view;
    var style = getComputedStyle(element);
    if (parent && (style.overflowX !== "visible" || style.overflowY !== "visible")) {
      var box = element.getBoundingClientRect();
      var left = Math.max(clip.left, box.left), top = Math.max(clip.top, box.top);
      clip = { left: left, top: top, right: Math.max(left, Math.min(clip.right, box.right)), bottom: Math.max(top, Math.min(clip.bottom, box.bottom)) };
    }
    memo.set(element, clip);
    return clip;
  }
  function hatsMirror(field) {
    var style = getComputedStyle(field), rect = field.getBoundingClientRect(), mirror = document.createElement("div");
    ["fontFamily", "fontSize", "fontWeight", "fontStyle", "letterSpacing", "lineHeight", "textTransform", "textIndent", "paddingTop", "paddingRight", "paddingBottom", "paddingLeft", "borderTopWidth", "borderRightWidth", "borderBottomWidth", "borderLeftWidth", "tabSize"].forEach(function (name) { mirror.style[name] = style[name]; });
    var borders = Number.parseFloat(style.borderLeftWidth) + Number.parseFloat(style.borderRightWidth);
    mirror.style.position = "fixed"; mirror.style.left = rect.left + "px"; mirror.style.top = rect.top + "px";
    mirror.style.boxSizing = "border-box"; mirror.style.width = (field.clientWidth + (Number.isFinite(borders) ? borders : 0)) + "px";
    mirror.style.visibility = "hidden"; mirror.style.pointerEvents = "none";
    mirror.style.whiteSpace = field.localName === "textarea" ? "pre-wrap" : "pre"; mirror.style.overflowWrap = "break-word";
    mirror.setAttribute("data-inf-hats-mirror", "");
    mirror.textContent = field.value;
    document.body.appendChild(mirror);
    return mirror;
  }
  // A line is cut from its run at each newline of preformatted text and nowhere else.
  function hatsSplit(run) {
    var cuts = [], start = 0;
    if (run.pre) {
      for (var at = run.text.indexOf("\\n"); at >= 0; at = run.text.indexOf("\\n", at + 1)) { cuts.push([start, at]); start = at + 1; }
    }
    cuts.push([start, run.text.length]);
    return cuts;
  }
  function hatsPieces(run, start, end) {
    var pieces = [];
    run.segments.forEach(function (segment) {
      var from = Math.max(start, segment.at), to = Math.min(end, segment.at + segment.length);
      if (to > from) pieces.push({ node: segment.node, from: from - segment.at, to: to - segment.at, at: from - start, element: segment.element });
    });
    return pieces;
  }
  // The characters of a line that show inside its clip and the box of the first one; null when none shows.
  function hatsShownOf(pieces, clip, shift, range) {
    var fits = function (rect) {
      var x = rect.left + rect.width / 2, y = rect.top + shift + rect.height / 2;
      return x >= clip.left && x <= clip.right && y >= clip.top && y <= clip.bottom;
    };
    var from = -1, to = -1, first = null;
    pieces.forEach(function (piece) {
      range.setStart(piece.node, piece.from); range.setEnd(piece.node, piece.to);
      var whole = range.getBoundingClientRect();
      if (!whole.width && !whole.height) return;
      var inside = whole.left >= clip.left && whole.right <= clip.right && whole.top + shift >= clip.top && whole.bottom + shift <= clip.bottom;
      if (!inside && (whole.right < clip.left || whole.left > clip.right || whole.bottom + shift < clip.top || whole.top + shift > clip.bottom)) return;
      for (var k = piece.from; k < piece.to; k++) {
        if (!inside) {
          range.setStart(piece.node, k); range.setEnd(piece.node, k + 1);
          var box = range.getBoundingClientRect();
          if ((!box.width && !box.height) || !fits(box)) continue;
        }
        var line = piece.at + k - piece.from;
        if (from < 0) {
          range.setStart(piece.node, k); range.setEnd(piece.node, k + 1);
          var char = range.getBoundingClientRect();
          if (!/\\S/.test(piece.node.data.charAt(k)) || (!char.width && !char.height)) continue;
          from = line; first = { left: char.left, width: char.width, top: char.top + shift, height: char.height, element: piece.element };
        }
        to = line + 1;
      }
    });
    return from < 0 ? null : { from: from, to: to, first: first };
  }
  function hatsRead(data) {
    var view = data.view;
    if (!view || ![view.left, view.top, view.right, view.bottom].every(Number.isFinite)) return;
    var seenMemo = new Map(), inlineMemo = new Map(), clipMemo = new Map(), runs = [], run = null;
    var walk = document.createTreeWalker(document.body || document.documentElement, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
      acceptNode: function (node) {
        if (node.nodeType !== 1) return NodeFilter.FILTER_ACCEPT;
        if (node.matches(HATS_REJECT)) return NodeFilter.FILTER_REJECT;
        return node.localName === "textarea" || node.localName === "input" ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
      }
    });
    var total = 0;
    for (var node = walk.nextNode(); node && total < ${FRAME_HATS_LINES_MAX} * 4; node = walk.nextNode()) {
      if (node.nodeType === 1) {
        run = null;
        var field = hatsFieldOf(node);
        if (field && field.value && hatsSeen(field, seenMemo) && field.getClientRects().length) { runs.push({ field: field, text: field.value, pre: true }); total++; }
        continue;
      }
      var element = node.parentElement;
      if (!element || !node.data || element.localName === "textarea" || !hatsSeen(element, seenMemo) || !element.getClientRects().length) continue;
      var unit = hatsUnit(element, inlineMemo);
      if (!run || run.unit !== unit) {
        run = { unit: unit, text: "", segments: [], pre: /^pre/.test(getComputedStyle(unit).whiteSpace), cell: null };
        runs.push(run); total++;
      }
      var cell = element.closest("td, th");
      if (run.segments.length && cell !== run.cell) run.text += " ";
      run.cell = cell;
      var words = run.pre ? node.data : node.data.replace(/\\n/g, " ");
      run.segments.push({ node: node, at: run.text.length, length: node.data.length, element: element });
      run.text += words;
    }
    var range = document.createRange(), lines = [], flat = [], values = [], mirrors = [];
    var mirrorOf = new Map();
    runs.forEach(function (one) {
      var owner = hatsIdOf(one.field || one.unit);
      var shift = 0, clip, element;
      if (one.field) {
        element = one.field;
        var mirror = hatsMirror(one.field); mirrors.push(mirror);
        mirrorOf.set(one.field, mirror);
        one.segments = [{ node: mirror.firstChild, at: 0, length: one.text.length, element: one.field }];
        shift = -one.field.scrollTop;
        var box = one.field.getBoundingClientRect();
        clip = { left: Math.max(view.left, box.left), top: Math.max(view.top, box.top), right: Math.min(view.right, box.right), bottom: Math.min(view.bottom, box.bottom) };
        if (values.length < 64) values.push([owner, one.text.slice(0, ${FRAME_HATS_LINE_MAX} * 8)]);
      } else {
        element = one.unit;
        clip = hatsClip(one.unit, view, clipMemo);
      }
      hatsSplit(one).forEach(function (cut) {
        if (lines.length >= ${FRAME_HATS_LINES_MAX}) return;
        var text = one.text.slice(cut[0], Math.min(cut[1], cut[0] + ${FRAME_HATS_LINE_MAX}));
        if (!/\\S/.test(text)) return;
        var pieces = hatsPieces(one, cut[0], cut[0] + text.length);
        var elementClip = one.field ? clip : pieces.length ? hatsClip(pieces[0].element, view, clipMemo) : clip;
        var shown = hatsShownOf(pieces, one.field ? clip : elementClip, shift, range);
        if (!shown) return;
        var hit = document.elementFromPoint(shown.first.left + shown.first.width / 2, shown.first.top + shown.first.height / 2);
        if (!hit || !(element.contains(hit) || hit.contains(element) || shown.first.element.contains(hit) || hit.contains(shown.first.element))) return;
        flat.push({ pieces: pieces, text: text, field: one.field || null, base: cut[0], shift: shift });
        lines.push({
          owner: owner, base: one.field || one.pre ? cut[0] : 0, text: text, from: shown.from, to: Math.min(shown.to, text.length),
          top: shown.first.top, left: shown.first.left, font: Number.parseFloat(getComputedStyle(shown.first.element).fontSize) || 14,
          field: one.field ? (one.field.readOnly || one.field.disabled ? 2 : 1) : 0
        });
      });
    });
    mirrors.forEach(function (mirror) { mirror.remove(); });
    hatsRound = { seq: data.seq, lines: flat };
    post({ type: "hats-lines", document: documentId, seq: data.seq, lines: lines, values: values });
  }
  function hatsPlace(data) {
    var mirrors = new Map(), points = [], range = document.createRange();
    if (data.seq !== hatsRound.seq || !Array.isArray(data.at)) { post({ type: "hats-placed", document: documentId, seq: data.seq, points: [] }); return; }
    data.at.slice(0, ${FRAME_HATS_LINES_MAX} * 64).forEach(function (hat) {
      var line = Array.isArray(hat) ? hatsRound.lines[hat[0]] : null, at = Array.isArray(hat) ? hat[1] : -1, point = null;
      if (line && Number.isSafeInteger(at) && at >= 0 && at < line.text.length) {
        var piece = line.pieces.filter(function (one) { return at >= one.at && at < one.at + (one.to - one.from); })[0];
        var node = piece && piece.node;
        if (piece && line.field) {
          if (!line.field.isConnected) piece = null;
          else {
            var mirror = mirrors.get(line.field) || hatsMirror(line.field);
            mirrors.set(line.field, mirror);
            node = mirror.firstChild;
          }
        }
        if (piece && node && node.isConnected) {
          try {
            range.setStart(node, piece.from + at - piece.at); range.setEnd(node, piece.from + at - piece.at + 1);
            var rect = range.getBoundingClientRect();
            point = [rect.left + rect.width / 2, rect.top + line.shift];
          } catch (e) { point = null; }
        }
      }
      points.push(point);
    });
    mirrors.forEach(function (mirror) { mirror.remove(); });
    post({ type: "hats-placed", document: documentId, seq: data.seq, points: points });
  }
  function hatsEdit(field, from, to, text) {
    field.focus({ preventScroll: true });
    field.setSelectionRange(from, to);
    var done = text ? document.execCommand && document.execCommand("insertText", false, text) : document.execCommand && document.execCommand("delete");
    if (done) return;
    field.setRangeText(text, from, to, "end");
    field.dispatchEvent(new Event("input", { bubbles: true }));
  }
  function hatsAct(data) {
    var line = data.seq === hatsRound.seq && Number.isSafeInteger(data.line) ? hatsRound.lines[data.line] : null;
    var reply = function (result) { post({ type: "hats-acted", document: documentId, seq: data.seq, result: result }); };
    if (!line) { reply("moved"); return; }
    var from = data.from, to = data.to, word = typeof data.word === "string" ? data.word : "";
    if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to) || from < 0 || to < from || to > line.text.length || line.text.slice(from, from + word.length) !== word || !word) { reply("moved"); return; }
    if (line.field) {
      var current = line.field.value.slice(line.base + from, line.base + from + word.length);
      if (!line.field.isConnected || current !== word) { reply("moved"); return; }
    } else if (!line.pieces.every(function (piece) { return piece.node.isConnected; })) { reply("moved"); return; }
    if (data.act === "edit") {
      var text = typeof data.text === "string" ? data.text : "";
      if (!line.field || text.length > ${FRAME_HATS_EDIT_MAX}) { reply("locked"); return; }
      if (line.field.readOnly || line.field.disabled) { reply("locked"); return; }
      hatsEdit(line.field, line.base + from, line.base + to, text);
      reply("done");
      return;
    }
    var first = line.pieces.filter(function (piece) { return from >= piece.at && from < piece.at + (piece.to - piece.from); })[0];
    if (data.act === "follow") {
      var control = first && first.element.closest(HATS_FOLLOW);
      if (!control) { reply("none"); return; }
      control.click();
      reply("done");
      return;
    }
    if (line.field) {
      line.field.focus({ preventScroll: true });
      line.field.setSelectionRange(line.base + from, line.base + to);
      reply("done");
      return;
    }
    var last = line.pieces.filter(function (piece) { return to > piece.at && to <= piece.at + (piece.to - piece.from); })[0];
    var selection = window.getSelection();
    if (!first || !last || !selection) { reply("moved"); return; }
    var span = document.createRange();
    span.setStart(first.node, first.from + from - first.at);
    span.setEnd(last.node, last.from + to - last.at);
    selection.removeAllRanges();
    selection.addRange(span);
    reply("done");
  }
`;

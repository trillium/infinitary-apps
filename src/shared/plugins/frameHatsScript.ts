import { CODE_LANGUAGE_ALIASES } from "../codeLanguages";
import { FRAME_HATS_EDIT_MAX, FRAME_HATS_LINE_MAX, FRAME_HATS_LINES_MAX } from "./bridge";

/**
 * Trusted bridge code for Cursorless hats on a card's page, or a panel
 * (docs/hats.md, "Cards and panels"), spliced into
 * `FRAME_BRIDGE_SCRIPT` (./frameScript.ts). The window owns the hats: on
 * `hats-read` the bridge hands out the lines of words its page shows inside the
 * part of the frame that shows in the window, on `hats-place` it answers where
 * each hat's character sits, and on `hats-act` it selects a word, clicks the
 * link or button around it, or edits a text box. The messages come only from
 * the window, for the current document, so the page's own script cannot start
 * them; what the bridge hands out is the page's own text, which the page's
 * script could always read, and a forged answer from the page reaches only the
 * hats drawn over that one frame. `hats-read` and `hats-space` also carry Line
 * height for hats' spacing, which the bridge sets on the page's lines.
 *
 * A line is the unit Annotate lights: a paragraph, a bullet or a table row,
 * across the bold words and links inside it. Every box that is not inline
 * stands alone, so a button or a flex item is a line of its own. This is the
 * same grouping as `scanHatLines` in the window (src/renderer/src/hats/
 * hatTargets.ts); keep the two together. A text box whose value is secret
 * (a password or a one-time code) is never read, placed or edited; it and every
 * empty box get one line that names the box itself (its hint, its name or a
 * tag, as `fork_emptyBoxes.ts` words them), whose hat only takes the cursor there,
 * and a secret box's line is never written to.
 */
export const FRAME_HATS_SCRIPT = `
  var hatsRound = { seq: 0, lines: [] };
  var hatsPast = [];
  // The window keeps the placement that was current 30 s ago beside newer ones, so a read is kept for 30 s after a newer read replaced it, however long it stood before; the count only bounds memory.
  var HATS_PAST_MS = 30000, HATS_PAST_MAX = 256;
  var hatsIds = new WeakMap();
  var hatsNextId = 1;
  var HATS_REJECT = "script,style,noscript,template,svg,title,select,option,[data-inf-hats-mirror]";
  var HATS_FIELD_TYPES = /^(text|search|url|tel)$/;
  var HATS_SECRET = /(password|one-time-code|cc-number|cc-csc)/;
  var HATS_BOX_TYPES = /^(text|search|url|tel|email|password|number)$/;
  var hatsHost = null, hatsShadow = null, hatsArmed = false, hatsTimer = 0;
  var hatsSheet = null, hatsLeading = null, hatsOwn = null;
  var HATS_FOLLOW = "a[href], button, [role=button], [role=link], [role=tab], summary, label, [data-inf-action], [data-inf-draft]";
  var HATS_LANGUAGES = ${JSON.stringify(CODE_LANGUAGE_ALIASES)};
  function hatsIdOf(thing) {
    var id = hatsIds.get(thing);
    if (!id) { id = hatsNextId++; hatsIds.set(thing, id); }
    return id;
  }
  // The block of code a unit is in and the language its pre or code names, as the window's own scan reads it (codeBlockOf in hatTargets.ts); null for any other words.
  function hatsCodeOf(unit) {
    var pre = unit.closest("pre");
    if (!pre) return null;
    var names = [];
    [pre, pre.querySelector("code")].forEach(function (element) {
      if (!element) return;
      names.push(element.getAttribute("data-language") || "");
      Array.prototype.forEach.call(element.classList, function (name) { names.push(name); });
    });
    for (var at = 0; at < names.length; at++) {
      var word = names[at].toLowerCase().replace(/^(language|lang)[-_:]/, "");
      if (Object.prototype.hasOwnProperty.call(HATS_LANGUAGES, word)) return [hatsIdOf(pre), HATS_LANGUAGES[word]];
    }
    return null;
  }
  function hatsFieldOf(node) {
    if (node.localName === "textarea") return !HATS_SECRET.test(node.autocomplete || "") ? node : null;
    if (node.localName !== "input" || !HATS_FIELD_TYPES.test(node.type || "text")) return null;
    return HATS_SECRET.test(node.autocomplete || "") ? null : node;
  }
  // Every box a person types in, a secret one included: the empty box's hat names the box, never its value.
  function hatsBoxOf(node) {
    if (node.localName === "textarea") return node;
    return node.localName === "input" && HATS_BOX_TYPES.test(node.type || "text") ? node : null;
  }
  function hatsIsSecret(box) {
    return box.type === "password" || HATS_SECRET.test(box.autocomplete || "");
  }
  function hatsNameOf(box) {
    var direct = (box.getAttribute("aria-label") || "").trim();
    if (direct) return direct;
    var by = box.getAttribute("aria-labelledby");
    if (by) {
      var named = by.split(/\\s+/).map(function (id) { var one = document.getElementById(id); return one ? (one.textContent || "").trim() : ""; }).filter(Boolean).join(" ");
      if (named) return named;
    }
    var labels = box.labels ? Array.prototype.slice.call(box.labels) : [];
    for (var at = 0; at < labels.length; at++) {
      var text = (labels[at].textContent || "").trim();
      if (text) return text;
    }
    return (box.title || "").trim();
  }
  // What names an empty box for a hat: its hint, or its name or a one-letter tag, or nothing under "bare".
  function hatsEmptyName(box, mode) {
    var hint = (box.placeholder || "").trim();
    if (hint) return { kind: "hint", text: hint.slice(0, ${FRAME_HATS_LINE_MAX}) };
    if (mode === "bare") return null;
    var name = hatsNameOf(box);
    if (mode !== "tag" && name) return { kind: "name", text: name.slice(0, ${FRAME_HATS_LINE_MAX}) };
    var named = /\\p{L}/u.exec(name);
    var kind = box.localName === "input" ? (box.type || "text").charAt(0) : "t";
    return { kind: "tag", text: named ? named[0].toLowerCase() : /\\p{L}/u.test(kind) ? kind : "t" };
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
  // The measuring copies live in a shadow root of their own, so adding and removing one is no change the page's other watchers see.
  function hatsRoot() {
    if (!hatsHost) {
      hatsHost = document.createElement("div");
      hatsHost.setAttribute("data-inf-hats-mirror", "");
      hatsHost.style.cssText = "position:fixed;left:0;top:0;width:0;height:0;overflow:hidden;pointer-events:none;visibility:hidden";
      hatsShadow = hatsHost.attachShadow({ mode: "closed" });
      document.documentElement.appendChild(hatsHost);
      hatsWatch.takeRecords();
      if (typeof sizeWatch !== "undefined") sizeWatch.takeRecords();
      if (typeof keyWatch !== "undefined") keyWatch.takeRecords();
    }
    return hatsShadow;
  }
  // The part of a text box its words show in: Chromium cuts a one-line box's words off inside its padding, and shows a box of many lines' words in its padding too.
  function hatsSight(field) {
    var box = field.getBoundingClientRect(), left = box.left, right = box.right;
    if (field.localName === "input") {
      var style = getComputedStyle(field);
      left = box.left + field.clientLeft + (Number.parseFloat(style.paddingLeft) || 0);
      right = box.left + field.clientLeft + field.clientWidth - (Number.parseFloat(style.paddingRight) || 0);
    }
    return { left: left, top: box.top, right: right, bottom: box.bottom };
  }
  // The copy sits as far up and to the side as the box is scrolled, so a character's rectangle in it is where the box draws that character.
  function hatsMirror(field, words, kind) {
    var style = getComputedStyle(field), rect = field.getBoundingClientRect(), mirror = document.createElement("div");
    ["fontFamily", "fontSize", "fontWeight", "fontStyle", "letterSpacing", "lineHeight", "textTransform", "textIndent", "paddingTop", "paddingRight", "paddingBottom", "paddingLeft", "borderTopWidth", "borderRightWidth", "borderBottomWidth", "borderLeftWidth", "tabSize", "direction"].forEach(function (name) { mirror.style[name] = style[name]; });
    // The page lays a hint out by the box's ::placeholder style, which may center it.
    if (kind === "hint") mirror.style.textAlign = getComputedStyle(field, "::placeholder").textAlign;
    var borders = Number.parseFloat(style.borderLeftWidth) + Number.parseFloat(style.borderRightWidth);
    mirror.style.position = "fixed"; // A hint is drawn unscrolled, even in a secret box whose hidden value is scrolled.
    var scrolled = typeof words !== "string";
    mirror.style.left = (rect.left - (scrolled ? field.scrollLeft : 0)) + "px"; mirror.style.top = (rect.top - (scrolled ? field.scrollTop : 0)) + "px";
    mirror.style.boxSizing = "border-box"; mirror.style.width = (field.clientWidth + (Number.isFinite(borders) ? borders : 0)) + "px";
    mirror.style.visibility = "hidden"; mirror.style.pointerEvents = "none";
    mirror.style.whiteSpace = field.localName === "textarea" ? "pre-wrap" : "pre"; mirror.style.overflowWrap = "break-word";
    mirror.setAttribute("data-inf-hats-mirror", "");
    mirror.textContent = typeof words === "string" ? words : field.value;
    hatsRoot().appendChild(mirror);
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
  function hatsShownOf(pieces, clipFor, range) {
    var fits = function (rect, clip) {
      var x = rect.left + rect.width / 2, y = rect.top + rect.height / 2;
      return x >= clip.left && x <= clip.right && y >= clip.top && y <= clip.bottom;
    };
    var from = -1, to = -1, first = null;
    pieces.forEach(function (piece) {
      var clip = clipFor(piece);
      range.setStart(piece.node, piece.from); range.setEnd(piece.node, piece.to);
      var whole = range.getBoundingClientRect();
      if (!whole.width && !whole.height) return;
      var inside = whole.left >= clip.left && whole.right <= clip.right && whole.top >= clip.top && whole.bottom <= clip.bottom;
      if (!inside && (whole.right < clip.left || whole.left > clip.right || whole.bottom < clip.top || whole.top > clip.bottom)) return;
      for (var k = piece.from; k < piece.to; k++) {
        if (!inside) {
          range.setStart(piece.node, k); range.setEnd(piece.node, k + 1);
          var box = range.getBoundingClientRect();
          if ((!box.width && !box.height) || !fits(box, clip)) continue;
        }
        var line = piece.at + k - piece.from;
        if (from < 0) {
          range.setStart(piece.node, k); range.setEnd(piece.node, k + 1);
          var char = range.getBoundingClientRect();
          if (!/\\S/.test(piece.node.data.charAt(k)) || (!char.width && !char.height)) continue;
          from = line; first = { left: char.left, width: char.width, top: char.top, height: char.height, element: piece.element };
        }
        to = line + 1;
      }
    });
    return from < 0 ? null : { from: from, to: to, first: first };
  }
  // Each read arms one message: the first scroll or change after it tells the window, a moment later, so its hats follow; the window's next read arms it again.
  function hatsTellMoved() {
    if (!hatsArmed || hatsTimer) return;
    hatsTimer = setTimeout(function () {
      hatsTimer = 0;
      hatsArmed = false;
      post({ type: "hats-moved", document: documentId });
    }, 150);
  }
  // Typing, a picture that loads and a transition or animation that ends move words without a mutation or a scroll; a cursor that moves ranks the hats from somewhere else.
  ["scroll", "input", "transitionend", "animationend", "load", "selectionchange", "focusin", "focusout"].forEach(function (name) { window.addEventListener(name, hatsTellMoved, true); });
  // The window hears only its own load; an element's load stops at the document.
  document.addEventListener("load", hatsTellMoved, true);
  var hatsWatch = new MutationObserver(hatsTellMoved);
  hatsWatch.observe(document.documentElement, { childList: true, subtree: true, characterData: true, attributes: true });
  // Line height for hats (docs/hats.md): every line of the page takes the
  // window's spacing, a multiple of its own font size, as the window's own
  // lines do (hats.css), and the type tokens with it; an inline style still
  // wins. A drawing keeps the page's own spacing, read before the sheet goes
  // in: no hat is drawn in one (HATS_REJECT), and text sized to fill a box of
  // its own would grow out of it. The rule lives in a constructed sheet, so it
  // adds no node the page or its watchers see, and the page's own values reach
  // it through its rules, never its text. The page's height changes with it,
  // which moves words without a mutation, so it tells the window as a scroll
  // does. The biggest hat with the highest lift asks about 4.5, so 10 bounds
  // only a wrong value.
  function hatsSpace(leading) {
    var next = typeof leading === "number" && Number.isFinite(leading) && leading >= 1 && leading <= 10 ? leading : null;
    if (next === hatsLeading || typeof CSSStyleSheet !== "function" || !document.adoptedStyleSheets) return;
    if (hatsLeading === null) hatsOwn = hatsOwnSpacing();
    hatsLeading = next;
    if (!hatsSheet) hatsSheet = new CSSStyleSheet();
    var others = Array.prototype.filter.call(document.adoptedStyleSheets, function (sheet) { return sheet !== hatsSheet; });
    if (next === null) document.adoptedStyleSheets = others;
    else {
      hatsSheet.replaceSync(":root { --leading-body: " + next + "; --leading-tight: " + next + "; } :root body :not(#inf-hats-line-height):not(svg, svg *) { line-height: " + next + "; } :where(svg:not(svg *)) {}");
      for (var name in hatsOwn) hatsSheet.cssRules[2].style.setProperty(name, hatsOwn[name]);
      document.adoptedStyleSheets = others.concat([hatsSheet]);
    }
    hatsTellMoved();
  }
  // The body's line height as a multiple of its font size, as a drawing inherits it.
  function hatsOwnSpacing() {
    var root = getComputedStyle(document.documentElement);
    var body = document.body ? getComputedStyle(document.body) : null;
    var size = body ? parseFloat(body.fontSize) : NaN;
    var height = body ? parseFloat(body.lineHeight) : NaN;
    return {
      "--leading-body": root.getPropertyValue("--leading-body").trim() || "initial",
      "--leading-tight": root.getPropertyValue("--leading-tight").trim() || "initial",
      "line-height": size > 0 && height > 0 ? String(height / size) : "normal",
    };
  }
  function hatsRead(data) {
    hatsArmed = true;
    // The lines are spaced before they are read, so a hat is placed where it is drawn.
    hatsSpace(data.leading);
    var view = data.view;
    var emptyMode = data.empty === "tag" || data.empty === "bare" || data.empty === "off" ? data.empty : "name";
    if (!view || ![view.left, view.top, view.right, view.bottom].every(Number.isFinite)) return;
    var seenMemo = new Map(), inlineMemo = new Map(), clipMemo = new Map(), viewMemo = new Map(), unitRuns = new Map(), runs = [], run = null;
    var inView = function (element) {
      var known = viewMemo.get(element);
      if (known === undefined) {
        var box = element.getBoundingClientRect();
        known = box.bottom >= view.top && box.top <= view.bottom && box.right >= view.left && box.left <= view.right;
        viewMemo.set(element, known);
      }
      return known;
    };
    var walk = document.createTreeWalker(document.body || document.documentElement, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
      acceptNode: function (node) {
        if (node.nodeType !== 1) return NodeFilter.FILTER_ACCEPT;
        if (node.matches(HATS_REJECT)) return NodeFilter.FILTER_REJECT;
        // A closed details shows only its summary; its other elements are not read.
        if (node.parentElement && node.parentElement.localName === "details" && !node.parentElement.open && node.localName !== "summary") return NodeFilter.FILTER_REJECT;
        return node.localName === "textarea" || node.localName === "input" || node.localName === "br" ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
      }
    });
    var total = 0;
    for (var node = walk.nextNode(); node && total < ${FRAME_HATS_LINES_MAX} * 4; node = walk.nextNode()) {
      if (node.nodeType === 1) {
        if (node.localName === "br") {
          if (run) run.text += run.pre ? "\\n" : " ";
          continue;
        }
        run = null;
        var box = hatsBoxOf(node);
        if (box && inView(box) && hatsSeen(box, seenMemo) && box.getClientRects().length) {
          // A secret box is never read: its hat is for taking the cursor there, whatever it holds.
          var secret = hatsIsSecret(box);
          if (secret || !box.value) {
            // A disabled box cannot take focus, so a hat on it would answer done and move nothing.
            if (box.disabled || emptyMode === "off") continue;
            var named = hatsEmptyName(box, emptyMode);
            if (named) { runs.push({ field: box, text: named.text, pre: true, empty: named.kind, secret: secret }); total++; }
            continue;
          }
        }
        var field = hatsFieldOf(node);
        if (field && field.value && inView(field) && hatsSeen(field, seenMemo) && field.getClientRects().length) { runs.push({ field: field, text: field.value, pre: true }); total++; }
        continue;
      }
      var element = node.parentElement;
      if (!element || !node.data || element.localName === "textarea" || !hatsSeen(element, seenMemo) || !element.getClientRects().length) continue;
      // The hidden text of a closed details still measures, so its state decides: only its summary shows.
      if (element.localName === "details" && !element.open) continue;
      var unit = hatsUnit(element, inlineMemo);
      // In view is the unit's judgment, not the piece's: a link scrolled out of a showing paragraph keeps its characters in the line, so offsets never shift.
      if (!inView(unit)) continue;
      // White space only keeps the words of an open run apart; it never opens a run or counts toward the budget.
      if (!/\\S/.test(node.data) && (!run || run.unit !== unit)) continue;
      if (!run || run.unit !== unit) {
        var index = unitRuns.get(unit) || 0;
        unitRuns.set(unit, index + 1);
        run = { unit: unit, index: index, text: "", segments: [], pre: /^pre/.test(getComputedStyle(unit).whiteSpace), cell: null };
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
    runs.forEach(function (one) {
      var owner = hatsIdOf(one.field || one.unit);
      var code = one.field ? null : hatsCodeOf(one.unit);
      var clip = null, element, clipFor;
      if (one.field) {
        element = one.field;
        var mirror = hatsMirror(one.field, one.empty ? one.text : undefined, one.empty); mirrors.push(mirror);
        one.segments = [{ node: mirror.firstChild, at: 0, length: one.text.length, element: one.field }];
        var sight = hatsSight(one.field);
        clip = { left: Math.max(view.left, sight.left), top: Math.max(view.top, sight.top), right: Math.min(view.right, sight.right), bottom: Math.min(view.bottom, sight.bottom) };
        clipFor = function () { return clip; };
        if (!one.empty && values.length < 64) values.push([owner, one.text.slice(0, ${FRAME_HATS_LINE_MAX} * 8)]);
      } else {
        element = one.unit;
        clipFor = function (piece) { return hatsClip(piece.element, view, clipMemo); };
      }
      hatsSplit(one).forEach(function (cut) {
        if (lines.length >= ${FRAME_HATS_LINES_MAX}) return;
        var text = one.text.slice(cut[0], Math.min(cut[1], cut[0] + ${FRAME_HATS_LINE_MAX}));
        if (!/\\S/.test(text)) return;
        var pieces = hatsPieces(one, cut[0], cut[0] + text.length);
        var shown = hatsShownOf(pieces, clipFor, range);
        if (!shown) return;
        var hit = document.elementFromPoint(shown.first.left + shown.first.width / 2, shown.first.top + shown.first.height / 2);
        if (!hit || !(element.contains(hit) || hit.contains(element) || shown.first.element.contains(hit) || hit.contains(shown.first.element))) return;
        flat.push({ pieces: pieces, text: text, field: one.field || null, base: cut[0], pre: one.pre, code: code, empty: one.empty || null });
        lines.push({
          owner: owner, base: (one.index || 0) * 10000000 + (one.field || one.pre ? cut[0] : 0), text: text, from: shown.from, to: Math.min(shown.to, text.length),
          top: shown.first.top, left: shown.first.left, font: Number.parseFloat(getComputedStyle(shown.first.element).fontSize) || 14,
          field: one.field ? (one.secret || one.field.readOnly || one.field.disabled ? 2 : 1) : 0,
          code: code,
          empty: one.empty || undefined, secret: one.secret ? true : undefined,
          room: one.empty ? Math.max(0, one.field.clientWidth - Number.parseFloat(getComputedStyle(one.field).paddingLeft) - Number.parseFloat(getComputedStyle(one.field).paddingRight)) : undefined,
          tall: one.empty ? shown.first.height : undefined
        });
      });
    });
    mirrors.forEach(function (mirror) { mirror.remove(); });
    var now = Date.now();
    hatsRound.until = now;
    hatsPast = hatsPast.concat(hatsRound).filter(function (past) { return now - past.until < HATS_PAST_MS; }).slice(-HATS_PAST_MAX);
    hatsRound = { seq: data.seq, lines: flat };
    var cursor = hatsCursor(flat), read = { type: "hats-lines", document: documentId, seq: data.seq, lines: lines, values: values };
    if (cursor) read.cursor = cursor;
    post(read);
  }
  // Where the page's cursor is, as a line of the read and a place in it, which the window ranks hats from: the caret of the text box that holds focus, the card cursor's character while it is drawn, the caret of the text box the page last focused, or the end a selection was made toward. None in a secret box, or off the lines read.
  function hatsCursor(flat) {
    var active = document.activeElement;
    var box = active && (active.localName === "input" || active.localName === "textarea");
    // A caret put in a box leaves the card cursor drawn, so the box wins while the page holds focus; once focus goes back to the card, the page still names the box active, and the card cursor wins. The card cursor draws no selection, so only its own place says where it is (FRAME_VISUAL_SCRIPT).
    if (visual.mode === "cursor" && !(box && document.hasFocus())) return visual.c ? hatsTextPlace(flat, visual.c.node, visual.c.offset) : null;
    if (box) {
      var field = hatsFieldOf(active);
      var at = field && (field.selectionDirection === "backward" ? field.selectionStart : field.selectionEnd);
      if (!field || !Number.isSafeInteger(at)) return null;
      for (var i = 0; i < flat.length; i++) {
        if (flat[i].field === field && at >= flat[i].base && at <= flat[i].base + flat[i].text.length) return [i, at - flat[i].base];
      }
      return null;
    }
    var selection = window.getSelection();
    return selection ? hatsTextPlace(flat, selection.focusNode, selection.focusOffset) : null;
  }
  function hatsTextPlace(flat, node, offset) {
    if (!node || node.nodeType !== 3) return null;
    for (var j = 0; j < flat.length; j++) {
      if (flat[j].field) continue;
      for (var k = 0; k < flat[j].pieces.length; k++) {
        var piece = flat[j].pieces[k], place = piece.at + offset - piece.from;
        if (piece.node === node && offset >= piece.from && offset <= piece.to && place <= flat[j].text.length) return [j, place];
      }
    }
    return null;
  }
  // The page's own scrollers that hold an element, nearest first, then the page itself when it scrolls.
  function hatsScrollers(element) {
    var out = [], page = document.scrollingElement;
    for (var at = element.parentElement; at && at !== document.body && at !== document.documentElement; at = at.parentElement) {
      var overflow = getComputedStyle(at).overflowY;
      if ((overflow === "auto" || overflow === "scroll") && at.scrollHeight > at.clientHeight) out.push(at);
    }
    if (page && page.scrollHeight > page.clientHeight) out.push(page);
    return out;
  }
  // Puts the box from TOP to BOTTOM at BLOCK of what each scroller of the page shows, less the reading margin the window's own bringIntoView keeps (the --space-6 token, at most a quarter of the sight); with no block, a box out of sight moves only as far as its nearer edge. The page never scrolls the window: the window measures the words and moves its own.
  function hatsScrollTo(element, top, bottom, block) {
    hatsScrollers(element).forEach(function (scroller) {
      var start = scroller === document.scrollingElement ? 0 : scroller.getBoundingClientRect().top + scroller.clientTop;
      var end = start + scroller.clientHeight, context = parseFloat(getComputedStyle(scroller).getPropertyValue("--space-6")) || 24, margin = Math.min(context, Math.max(0, (end - start) / 4));
      start += margin; end -= margin;
      if (!block && top >= start && bottom <= end) return;
      var move = block === "start" ? top - start : block === "end" ? bottom - end : block === "center" ? (top + bottom - start - end) / 2 : top < start || bottom - top > end - start ? top - start : bottom - end;
      var before = scroller.scrollTop;
      scroller.scrollTop += move;
      top -= scroller.scrollTop - before; bottom -= scroller.scrollTop - before;
    });
  }
  // The rectangles of characters AT to TO of a line, which the window draws a flash or highlight over; none when no end was asked for. A text box's are cut to the part of it that shows: the words it has scrolled out of sight lie outside it, over other text.
  function hatsBoxes(line, at, to, mirrors, range) {
    var out = [];
    if (!line || !Number.isSafeInteger(at) || !Number.isSafeInteger(to) || at < 0 || to <= at || to > line.text.length) return out;
    line.pieces.forEach(function (piece) {
      var start = Math.max(at, piece.at), end = Math.min(to, piece.at + (piece.to - piece.from));
      var node = piece.node, sight = null;
      if (end <= start || out.length >= 64) return;
      if (line.field) {
        if (!line.field.isConnected) return;
        sight = hatsSight(line.field);
        var mirror = mirrors.get(line.field) || hatsMirror(line.field, line.empty ? line.text : undefined, line.empty);
        mirrors.set(line.field, mirror);
        node = mirror.firstChild;
      }
      if (!node || !node.isConnected) return;
      try {
        range.setStart(node, piece.from + start - piece.at); range.setEnd(node, piece.from + end - piece.at);
        Array.prototype.forEach.call(range.getClientRects(), function (rect) {
          var left = rect.left, top = rect.top, width = rect.width, height = rect.height;
          if (sight) {
            left = Math.max(left, sight.left); top = Math.max(top, sight.top);
            width = Math.min(rect.right, sight.right) - left; height = Math.min(rect.bottom, sight.bottom) - top;
            if (width <= 0 || height <= 0) return;
          }
          if (out.length < 64) out.push([left, top, width, height]);
        });
      } catch (e) { return; }
    });
    return out;
  }
  // The read of that number: the newest, or one kept for 30 seconds after a newer one replaced it.
  function hatsRoundOf(seq) {
    return seq === hatsRound.seq ? hatsRound : hatsPast.filter(function (past) { return past.seq === seq; })[0];
  }
  function hatsPlace(data) {
    var mirrors = new Map(), points = [], boxes = [], range = document.createRange();
    // A spoken phrase measures in the read it began with, as hatsAct acts in it; a kept read's words are measured only while they still read as they did.
    var round = hatsRoundOf(data.seq);
    if (!round || !Array.isArray(data.at)) { post({ type: "hats-placed", document: documentId, seq: data.seq, points: [], boxes: [] }); return; }
    data.at.slice(0, ${FRAME_HATS_LINES_MAX} * 64).forEach(function (hat) {
      var line = Array.isArray(hat) ? round.lines[hat[0]] : null, at = Array.isArray(hat) ? hat[1] : -1, point = null;
      if (line && round !== hatsRound && !hatsStill(line, at, Array.isArray(hat) && hat[2] !== undefined ? hat[2] : at + 1)) line = null;
      if (line && Number.isSafeInteger(at) && at >= 0 && at < line.text.length) {
        var piece = line.pieces.filter(function (one) { return at >= one.at && at < one.at + (one.to - one.from); })[0];
        var node = piece && piece.node;
        if (piece && line.field) {
          if (!line.field.isConnected) piece = null;
          else {
            var mirror = mirrors.get(line.field) || hatsMirror(line.field, line.empty ? line.text : undefined, line.empty);
            mirrors.set(line.field, mirror);
            node = mirror.firstChild;
          }
        }
        if (piece && node && node.isConnected) {
          try {
            range.setStart(node, piece.from + at - piece.at); range.setEnd(node, piece.from + at - piece.at + 1);
            var rect = range.getBoundingClientRect();
            point = [rect.left + rect.width / 2, rect.top];
          } catch (e) { point = null; }
        }
      }
      points.push(point);
      boxes.push(hatsBoxes(line, Array.isArray(hat) ? hat[1] : -1, Array.isArray(hat) ? hat[2] : undefined, mirrors, range));
    });
    mirrors.forEach(function (mirror) { mirror.remove(); });
    post({ type: "hats-placed", document: documentId, seq: data.seq, points: points, boxes: boxes });
  }
  function hatsEdit(field, from, to, text) {
    field.focus({ preventScroll: true });
    field.setSelectionRange(from, to);
    var before = field.value;
    // execCommand edits whichever box holds focus, so it runs only when this one does.
    var done = document.activeElement === field && (text ? document.execCommand && document.execCommand("insertText", false, text) : document.execCommand && document.execCommand("delete"));
    if (done && field.value !== before) return;
    field.setRangeText(text, from, to, "end");
    field.dispatchEvent(new Event("input", { bubbles: true }));
  }
  // The words of the line from FROM to TO still read as they did when the window asked: a node rewritten in place is a different word.
  function hatsLive(line, from, to) {
    return line.pieces.every(function (piece) {
      if (!piece.node.isConnected) return false;
      var start = Math.max(from, piece.at), end = Math.min(to, piece.at + (piece.to - piece.from));
      if (end <= start) return true;
      var live = piece.node.data.slice(piece.from + start - piece.at, piece.from + end - piece.at);
      return (line.pre ? live : live.replace(/\\n/g, " ")) === line.text.slice(start, end);
    });
  }
  // The characters FROM to TO of a line, a text box's included, still read as they did at the read.
  function hatsStill(line, from, to) {
    if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to) || from < 0 || to <= from || to > line.text.length) return false;
    if (line.field) return line.field.isConnected && line.field.value.slice(line.base + from, line.base + to) === line.text.slice(from, to);
    return hatsLive(line, from, to);
  }
  // Writes into the text box the page holds focus in, never a secret one: the window's bring from a card's box.
  function hatsInsert(data) {
    var reply = function (result) { post({ type: "hats-acted", document: documentId, seq: data.seq, result: result }); };
    var box = document.activeElement && hatsFieldOf(document.activeElement);
    var text = typeof data.text === "string" ? data.text : "";
    if (!box) { reply("none"); return; }
    if (!text || text.length > ${FRAME_HATS_EDIT_MAX} || box.readOnly || box.disabled) { reply("locked"); return; }
    hatsEdit(box, box.selectionStart, box.selectionEnd, text);
    reply("done");
  }
  // Where a hat line's character is in visualWords' text, the character visual mode draws; null when that character is not shown or the read no longer says what the page does.
  function hatsVisualAt(words, line, at, step) {
    var piece = line.pieces.filter(function (one) { return at >= one.at && at < one.at + (one.to - one.from); })[0];
    if (!piece) return null;
    var index = visualIndex(words, piece.node, piece.from + at - piece.at);
    if (index === null || !visualHas(words, index)) return null;
    // The read shows a source newline as a space except in preformatted text.
    var shownChar = words.text[index];
    if ((line.pre || shownChar !== "\\n" ? shownChar : " ") !== line.text[at]) return null;
    var code = words.text.charCodeAt(index);
    if (step < 0 && code >= 0xdc00 && code <= 0xdfff && index > 0) index -= 1;
    return index;
  }
  // A Cursorless take, pre or post on a card body's read-only words starts the body's visual mode or its cursor (docs/hats.md, "Cursorless on the card cursor"). Like every act it names words of the read and is refused when they moved; the window's own cursor request answers the draw (cardTake.ts), and no words are posted.
  function hatsMark(data, line, from, to, reply, round) {
    if (line.field) { reply("none"); return; }
    var tail = line, tailTo = to;
    if (data.lineEnd !== undefined) {
      tail = Number.isSafeInteger(data.lineEnd) && data.lineEnd > data.line ? round.lines[data.lineEnd] : null;
      tailTo = data.endTo;
      var endWord = typeof data.endWord === "string" ? data.endWord : "";
      if (!tail || tail.field || !Number.isSafeInteger(tailTo) || tailTo > tail.text.length || !endWord || endWord.length > tailTo || tail.text.slice(tailTo - endWord.length, tailTo) !== endWord || !hatsLive(tail, tailTo - endWord.length, tailTo)) { reply("moved"); return; }
    }
    var words = visualWords();
    var a = hatsVisualAt(words, line, from, 1), c = hatsVisualAt(words, tail, tailTo - 1, -1);
    // The place after a word that ends its block (before a line break, at a cell's end) holds a space only the read adds; the cursor goes on the word's last shown character instead.
    if (data.act === "cursor" && a === null) { for (var back = from - 1; back >= 0 && a === null; back--) a = hatsVisualAt(words, line, back, 1); c = a; }
    if (a === null || c === null || c < a || (data.act === "cursor" && c !== a)) { reply("moved"); return; }
    visual.vim = data.vim === true;
    visual.page = Number(data.page) > 0 ? Number(data.page) : 400;
    visual.goal = null; visual.typingFrom = null; visual.typingField = null; visual.clicked = null; visual.kept = null;
    // A take ends Point at as a click on a word does, and replaces any cursor or selection already drawn.
    if (annotation.mode) { annotation.mode = false; annotation.current = null; paintAnnotations(); post({ type: "point-exit" }); }
    var drawn;
    if (data.act === "cursor") drawn = cursorDraw(words, a, { focus: "card" });
    else {
      if (document.activeElement === document.body || !document.activeElement) { document.body.tabIndex = -1; document.body.focus({ preventScroll: true }); }
      drawn = visualDraw(words, a, c);
    }
    reply(drawn ? "done" : "moved");
  }
  // An empty box's hat names the box itself: taking it puts the caret in the box, and only a box that can be written takes words.
  function hatsActEmpty(line, data, reply) {
    var box = line.field;
    if (!box || !box.isConnected) { reply("moved"); return; }
    if (data.act === "scroll") {
      var block = data.block === "start" || data.block === "center" || data.block === "end" ? data.block : null;
      var rect = box.getBoundingClientRect();
      hatsScrollTo(box, rect.top, rect.bottom, block);
      reply("done");
      return;
    }
    if (data.act === "edit") {
      var text = typeof data.text === "string" ? data.text : "";
      if (!text || text.length > ${FRAME_HATS_EDIT_MAX} || box.readOnly || box.disabled || hatsIsSecret(box)) { reply("locked"); return; }
      if (box.value) { reply("moved"); return; }
      hatsEdit(box, 0, 0, text);
      reply("done");
      return;
    }
    if (data.act === "fold") {
      var section = box.closest("details");
      if (!section) { reply("none"); return; }
      section.open = typeof data.open === "boolean" ? data.open : !section.open;
      reply("done");
      return;
    }
    if (data.act !== "take" && data.act !== "caret" && data.act !== "follow") { reply("none"); return; }
    box.focus({ preventScroll: true });
    try { box.setSelectionRange(0, 0); } catch (e) { /* an email or number box has no caret to place */ }
    reply("done");
  }
  function hatsAct(data) {
    if (data.act === "insert") { hatsInsert(data); return; }
    // A spoken phrase names the hats drawn when it began, which an earlier read may hold; each line is still checked live below.
    var round = hatsRoundOf(data.seq);
    var line = round && Number.isSafeInteger(data.line) ? round.lines[data.line] : null;
    var reply = function (result) { post({ type: "hats-acted", document: documentId, seq: data.seq, result: result }); };
    if (!line) { reply("moved"); return; }
    if (line.empty) { hatsActEmpty(line, data, reply); return; }
    var from = data.from, to = data.to, word = typeof data.word === "string" ? data.word : "";
    // A take may run on to a later line, both in one block of code or both in none; the later line is checked as the first is.
    var tail = null;
    if (data.lineEnd !== undefined && data.act === "take") {
      tail = data.act === "take" && Number.isSafeInteger(data.lineEnd) && data.lineEnd > data.line ? round.lines[data.lineEnd] : null;
      var endWord = typeof data.endWord === "string" ? data.endWord : "";
      if (!tail || tail.field || line.field || !line.code !== !tail.code || (line.code && tail.code[0] !== line.code[0]) || !Number.isSafeInteger(data.endTo) || data.endTo < 1 || data.endTo > tail.text.length || to !== line.text.length || !endWord || tail.text.slice(0, data.endTo) !== endWord || !hatsLive(tail, 0, data.endTo)) { reply("moved"); return; }
    }
    // A caret, or an insertion, is a place between characters: the word names the characters beside it.
    var empty = from === to && (data.act === "caret" || data.act === "edit");
    if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to) || from < 0 || to < from || to > line.text.length) { reply("moved"); return; }
    if (empty) {
      var near = [Math.max(0, from - 1), Math.min(line.text.length, from + 1)];
      if (!line.field || line.text.slice(near[0], near[1]) !== word) { reply("moved"); return; }
      if (!line.field.isConnected || line.field.value.slice(line.base + near[0], line.base + near[1]) !== word) { reply("moved"); return; }
    } else if (line.text.slice(from, from + word.length) !== word || !word) { reply("moved"); return; }
    else if (line.field) {
      var current = line.field.value.slice(line.base + from, line.base + from + word.length);
      if (!line.field.isConnected || current !== word) { reply("moved"); return; }
    } else if (!hatsLive(line, from, to)) { reply("moved"); return; }
    if (data.act === "visual" || data.act === "cursor") { hatsMark(data, line, from, to, reply, round); return; }
    if (data.act === "caret") {
      line.field.focus({ preventScroll: true });
      line.field.setSelectionRange(line.base + from, line.base + from);
      reply("done");
      return;
    }
    if (data.act === "edit") {
      var text = typeof data.text === "string" ? data.text : "";
      if (!line.field || text.length > ${FRAME_HATS_EDIT_MAX}) { reply("locked"); return; }
      if (line.field.readOnly || line.field.disabled) { reply("locked"); return; }
      hatsEdit(line.field, line.base + from, line.base + to, text);
      reply("done");
      return;
    }
    var first = line.pieces.filter(function (piece) { return from >= piece.at && from < piece.at + (piece.to - piece.from); })[0];
    if (data.act === "scroll") {
      var target = line.field || (first && first.element);
      if (!target) { reply("moved"); return; }
      var block = data.block === "start" || data.block === "center" || data.block === "end" ? data.block : null;
      var mirrors = new Map(), rects = hatsBoxes(line, from, to, mirrors, document.createRange());
      mirrors.forEach(function (mirror) { mirror.remove(); });
      var box = target.getBoundingClientRect(), top = box.top, bottom = box.bottom;
      if (rects.length) {
        top = Math.min.apply(null, rects.map(function (rect) { return rect[1]; }));
        bottom = Math.max.apply(null, rects.map(function (rect) { return rect[1] + rect[3]; }));
      }
      hatsScrollTo(target, top, bottom, block);
      reply("done");
      return;
    }
    if (data.act === "fold") {
      var section = first && first.element.closest("details");
      if (!section) { reply("none"); return; }
      section.open = typeof data.open === "boolean" ? data.open : !section.open;
      reply("done");
      return;
    }
    if (data.act === "follow") {
      var control = first && first.element.closest(HATS_FOLLOW);
      // A word in a text box has no control to press; following it puts the caret there, as a click does.
      if (!control && line.field) {
        line.field.focus({ preventScroll: true });
        line.field.setSelectionRange(line.base + from, line.base + from);
        reply("done");
        return;
      }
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
    var end = tail ? data.endTo : to;
    var last = (tail || line).pieces.filter(function (piece) { return end > piece.at && end <= piece.at + (piece.to - piece.from); })[0];
    var selection = window.getSelection();
    if (!first || !last || !selection) { reply("moved"); return; }
    var span = document.createRange();
    span.setStart(first.node, first.from + from - first.at);
    span.setEnd(last.node, last.from + end - last.at);
    selection.removeAllRanges();
    selection.addRange(span);
    reply("done");
  }
`;

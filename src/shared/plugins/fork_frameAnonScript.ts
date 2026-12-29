import { ANON_WORD_MIN } from "../fork_anonMask";

/** The most texts one `anon-text` message carries; a page with more sends several. */
export const FRAME_ANON_TEXTS_MAX = 2000;
/** The most characters one `anon-text` message carries in all; a longer text is never sent, and stays as written. */
export const FRAME_ANON_CHARS_MAX = 4 * 1024 * 1024;

/**
 * Trusted bridge code for anon mode in a card's or a panel's page
 * (docs/fork_anon-mode.md, "Cards and panels"). The names anon mode hides never
 * enter the page, whose own scripts could read them: while the host's
 * `anon` says on, the bridge hands out each text the page shows (`anon-text`)
 * as it is drawn and changed, and the host answers with only the texts that
 * read otherwise in anon mode (`anon-mark`), which the bridge writes in
 * place and says it wrote (`anon-marked`). A text waits unseen, drawn in no
 * color by the CSS Custom Highlight API, from the moment it is drawn until
 * its answer, so a name never shows first and hides after. Off puts back
 * every text as written. The page's text boxes and editable parts keep what
 * a person types, and the bridge's Copy takes a block's words as written
 * (`anonPlainText`).
 */
export const FRAME_ANON_SCRIPT = `
  var anon = { on: false, seq: 0, sent: {}, latest: new WeakMap(), texts: new WeakMap(), attributes: new WeakMap(), queue: [], queued: false, whole: false, watch: null, waiting: null };
  var ANON_ATTRIBUTES = ["title", "aria-label", "alt", "placeholder"];
  var ANON_KEPT = "script, style, textarea, noscript, template, [contenteditable]";
  function anonKept(element) {
    return !element || element.closest(ANON_KEPT) !== null || element.isContentEditable === true;
  }
  function anonVisit(from, text, element) {
    if (!from) return;
    if (from.nodeType === 3) { if (!anonKept(from.parentElement)) text(from); return; }
    if (from.nodeType !== 1 || anonKept(from)) return;
    element(from);
    var walk = document.createTreeWalker(from, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode: function (node) {
        return node.nodeType === 1 && (node.matches(ANON_KEPT) || node.isContentEditable === true) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
      }
    });
    for (var node = walk.nextNode(); node; node = walk.nextNode()) {
      if (node.nodeType === 3) text(node); else element(node);
    }
  }
  function anonWaitSet() {
    if (anon.waiting || !globalThis.CSS || !CSS.highlights || typeof Highlight !== "function") return anon.waiting;
    var style = document.createElement("style");
    style.textContent = "::highlight(inf-anon-wait){color:transparent;text-decoration-color:transparent;text-shadow:none}";
    (document.head || document.documentElement).appendChild(style);
    anon.waiting = { highlight: new Highlight(), ranges: new Map() };
    CSS.highlights.set("inf-anon-wait", anon.waiting.highlight);
    return anon.waiting;
  }
  function anonWait(node) {
    var waiting = anonWaitSet();
    if (!waiting || waiting.ranges.has(node)) return;
    var range = document.createRange();
    range.selectNodeContents(node);
    waiting.ranges.set(node, range);
    waiting.highlight.add(range);
  }
  function anonUnwait(node) {
    var waiting = anon.waiting;
    var range = waiting && waiting.ranges.get(node);
    if (!range) return;
    waiting.highlight.delete(range);
    waiting.ranges.delete(node);
  }
  function anonQueueText(node) {
    var was = anon.texts.get(node);
    // The bridge's own write coming back: what it replaced stays the original.
    if (was && node.data === was.shown) return;
    if (was) anon.texts.delete(node);
    if (node.data.length < ${ANON_WORD_MIN} || node.data.length > ${FRAME_ANON_CHARS_MAX}) return;
    anon.queue.push({ node: node, text: node.data });
    anonWait(node);
    anonSchedule();
  }
  function anonQueueAttribute(element, name) {
    var value = element.getAttribute(name);
    var held = anon.attributes.get(element);
    var was = held && held[name];
    if (value === null || (was && value === was.shown)) return;
    if (was) delete held[name];
    if (value.length < ${ANON_WORD_MIN} || value.length > ${FRAME_ANON_CHARS_MAX}) return;
    anon.queue.push({ element: element, name: name, text: value });
    anonSchedule();
  }
  function anonQueueElement(element) {
    for (var i = 0; i < ANON_ATTRIBUTES.length; i++) {
      if (element.hasAttribute(ANON_ATTRIBUTES[i])) anonQueueAttribute(element, ANON_ATTRIBUTES[i]);
    }
  }
  function anonSchedule() {
    if (anon.queued) return;
    anon.queued = true;
    queueMicrotask(anonFlush);
  }
  function anonFlush() {
    anon.queued = false;
    if (!anon.on) { anon.queue = []; return; }
    // A whole read answers even with no text, so the host hears the page is written.
    var whole = anon.whole;
    anon.whole = false;
    while (anon.queue.length || whole) {
      whole = false;
      var items = [], texts = [], chars = 0;
      while (anon.queue.length && items.length < ${FRAME_ANON_TEXTS_MAX} && chars + anon.queue[0].text.length <= ${FRAME_ANON_CHARS_MAX}) {
        var item = anon.queue.shift();
        if (item.node) anon.latest.set(item.node, anon.seq + 1);
        items.push(item);
        texts.push(item.text);
        chars += item.text.length;
      }
      var seq = ++anon.seq;
      anon.sent[seq] = items;
      post({ type: "anon-text", seq: seq, texts: texts });
    }
  }
  function anonQuiet() {
    if (anon.watch) anon.watch.takeRecords();
    if (typeof keyWatch !== "undefined") keyWatch.takeRecords();
    if (typeof sizeWatch !== "undefined") sizeWatch.takeRecords();
  }
  function anonMark(data) {
    var items = anon.sent[data.seq];
    if (!items) return;
    delete anon.sent[data.seq];
    var edits = Array.isArray(data.edits) ? data.edits : [];
    var changed = false;
    for (var k = 0; k < edits.length; k++) {
      var edit = edits[k];
      if (!Array.isArray(edit) || !Number.isSafeInteger(edit[0]) || typeof edit[1] !== "string") continue;
      var item = items[edit[0]];
      if (!item) continue;
      if (item.node) {
        if (item.node.data !== item.text) continue;
        anon.texts.set(item.node, { original: item.text, shown: edit[1] });
        item.node.data = edit[1];
      } else {
        if (item.element.getAttribute(item.name) !== item.text) continue;
        var held = anon.attributes.get(item.element) || {};
        held[item.name] = { original: item.text, shown: edit[1] };
        anon.attributes.set(item.element, held);
        item.element.setAttribute(item.name, edit[1]);
      }
      changed = true;
    }
    // A text that changed again stays unseen until the answer about its newest words.
    for (var i = 0; i < items.length; i++) if (items[i].node && anon.latest.get(items[i].node) === data.seq) anonUnwait(items[i].node);
    // The same words in their place: masking is not the page changing.
    anonQuiet();
    if (changed) resize();
    post({ type: "anon-marked", seq: data.seq });
  }
  function anonRestore() {
    anonVisit(document.documentElement, function (node) {
      var was = anon.texts.get(node);
      if (was && node.data === was.shown) node.data = was.original;
      anon.texts.delete(node);
    }, function (element) {
      var held = anon.attributes.get(element);
      if (!held) return;
      for (var name in held) if (element.getAttribute(name) === held[name].shown) element.setAttribute(name, held[name].original);
      anon.attributes.delete(element);
    });
    anon.sent = {};
    anon.queue = [];
    if (anon.waiting) { anon.waiting.highlight.clear(); anon.waiting.ranges.clear(); }
    anonQuiet();
  }
  function anonSet(on) {
    anonRestore();
    anon.on = on === true;
    if (!anon.on) {
      if (anon.watch) { anon.watch.disconnect(); anon.watch = null; }
      resize();
      return;
    }
    if (!anon.watch) {
      anon.watch = new MutationObserver(function (records) {
        if (!anon.on) return;
        records.forEach(function (record) {
          if (record.type === "characterData") {
            if (!anonKept(record.target.parentElement)) anonQueueText(record.target);
          } else if (record.type === "attributes") {
            if (record.attributeName && !anonKept(record.target)) anonQueueAttribute(record.target, record.attributeName);
          } else {
            Array.prototype.forEach.call(record.addedNodes, function (node) {
              if (node.isConnected) anonVisit(node, anonQueueText, anonQueueElement);
            });
          }
        });
      });
      anon.watch.observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ANON_ATTRIBUTES });
    }
    anonVisit(document.documentElement, anonQueueText, anonQueueElement);
    anon.whole = true;
    anonSchedule();
  }
  // A block's words as written, for the bridge's Copy: what a person copies is never the mask.
  function anonPlainText(block) {
    if (!anon.on) return block.innerText;
    var put = [];
    anonVisit(block, function (node) {
      var was = anon.texts.get(node);
      if (was && node.data === was.shown) { node.data = was.original; put.push([node, was.shown]); }
    }, function () {});
    var text = block.innerText;
    for (var i = 0; i < put.length; i++) put[i][0].data = put[i][1];
    anonQuiet();
    return text;
  }
`;

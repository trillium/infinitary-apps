(function() {
  "use strict";
  const INLINE = /* @__PURE__ */ new Set([
    "a",
    "abbr",
    "b",
    "bdi",
    "bdo",
    "cite",
    "code",
    "data",
    "del",
    "dfn",
    "em",
    "i",
    "ins",
    "kbd",
    "mark",
    "q",
    "s",
    "samp",
    "small",
    "span",
    "strong",
    "sub",
    "sup",
    "time",
    "u",
    "var",
    "wbr",
    "br",
    "label"
  ]);
  const SKIPPED = /* @__PURE__ */ new Set([
    "script",
    "style",
    "template",
    "noscript",
    "svg",
    "canvas",
    "button",
    "input",
    "select",
    "textarea",
    "option",
    "datalist",
    "audio",
    "video",
    "iframe",
    "object",
    "embed",
    "head",
    "meta",
    "link",
    "title"
  ]);
  const BLOCK_TEXT = /* @__PURE__ */ new Set([
    "p",
    "h1",
    "h2",
    "h3",
    "h4",
    "h5",
    "h6",
    "blockquote",
    "pre",
    "dt",
    "dd",
    "li",
    "figcaption",
    "summary",
    "legend"
  ]);
  const OPTION_INPUTS = "input[type=radio], input[type=checkbox]";
  function say(runs) {
    const said = { text: "", spots: [] };
    let gap;
    for (const { text, node } of runs) {
      for (let offset = 0; offset < text.length; offset++) {
        const spot = node && { node, offset };
        if (/\s/.test(text.charAt(offset))) {
          gap ??= { spot };
          continue;
        }
        if (gap && said.text) {
          said.text += " ";
          said.spots.push(gap.spot);
        }
        gap = void 0;
        said.text += text.charAt(offset);
        said.spots.push(spot);
      }
    }
    return said;
  }
  const named = (element, attribute) => [
    { text: element.getAttribute(attribute) ?? "", node: element }
  ];
  function hidden(element) {
    if (element.hasAttribute("hidden") || element.getAttribute("aria-hidden") === "true") return true;
    const style = element.ownerDocument.defaultView?.getComputedStyle(element);
    return style?.display === "none" || style?.visibility === "hidden";
  }
  function words(node) {
    if (node.nodeType === 3) return [{ text: node.textContent ?? "", node }];
    if (!(node instanceof Element) || hidden(node)) return [];
    const name = node.localName;
    if (SKIPPED.has(name)) return [];
    if (name === "br") return [{ text: " " }];
    if (name === "img") return named(node, "alt");
    return Array.from(node.childNodes).flatMap(words);
  }
  function hasBlock(element) {
    return Array.from(element.children).some((child) => {
      const name = child.localName;
      if (SKIPPED.has(name) || hidden(child)) return false;
      return !INLINE.has(name) && name !== "img";
    });
  }
  function optionWords(input) {
    const own = input.closest("label");
    if (own) return words(own);
    const id = input.getAttribute("id");
    const label = id ? input.ownerDocument.querySelector(`label[for="${CSS.escape(id)}"]`) : null;
    return label ? words(label) : named(input, "aria-label");
  }
  function readBody(root) {
    const lines = [];
    const owners = [];
    const spots = [];
    const add = (said, owner, extra = {}) => {
      if (!said.text) return;
      lines.push({ text: said.text, ...extra });
      owners.push(owner);
      spots.push(said.spots);
    };
    const read = (runs, owner, extra) => add(say(runs), owner, extra);
    function walk(element) {
      if (element.localName === "select") {
        choose(element);
        return;
      }
      if (hidden(element) || SKIPPED.has(element.localName) || element.hasAttribute("data-inf-revision-offer"))
        return;
      const name = element.localName;
      if (name === "figure") figure(element);
      else if (name === "details") details(element);
      else if (name === "fieldset") fieldset(element);
      else if (name === "table") table(element);
      else if (name === "img") read(named(element, "alt"), element);
      else if (BLOCK_TEXT.has(name) && !hasBlock(element)) {
        read(words(element), element);
        chooseWithin(element);
      } else if (name === "label" && element.querySelector(OPTION_INPUTS) === null) {
        read(words(element), element);
        chooseWithin(element);
      } else run(element);
    }
    function run(element) {
      let pending = [];
      const flush = () => {
        read(pending, element);
        pending = [];
      };
      for (const child of Array.from(element.childNodes)) {
        if (child instanceof Element && !INLINE.has(child.localName) && child.localName !== "img") {
          flush();
          walk(child);
        } else if (child instanceof Element && child.localName === "img") {
          flush();
          walk(child);
        } else {
          pending.push(...words(child));
          if (child instanceof Element && !hidden(child)) {
            if (child.querySelector("select")) {
              flush();
              chooseWithin(child);
            }
          }
        }
      }
      flush();
    }
    function figure(element) {
      read(named(element, "aria-label"), element);
      for (const child of Array.from(element.children)) {
        if (child.localName === "figcaption") continue;
        walk(child);
      }
      const caption = element.querySelector(":scope > figcaption");
      if (caption && !hidden(caption)) read(words(caption), caption);
    }
    function details(element) {
      const summary = element.querySelector(":scope > summary");
      if (element.hasAttribute("data-inf-tradeoff-table")) {
        for (const child of Array.from(element.children)) if (child !== summary) walk(child);
        return;
      }
      if (summary) read(words(summary), summary);
      if (!element.hasAttribute("open")) return;
      for (const child of Array.from(element.children)) if (child !== summary) walk(child);
    }
    function fieldset(element) {
      for (const child of Array.from(element.children)) {
        if (child.localName === "legend") read(words(child), child);
        else if (child.matches(OPTION_INPUTS) || child.localName === "label" || child.querySelector(OPTION_INPUTS))
          options(child);
        else walk(child);
      }
    }
    function options(box) {
      const inputs = box.matches(OPTION_INPUTS) ? [box] : Array.from(box.querySelectorAll(OPTION_INPUTS));
      for (const input of inputs) {
        if (hidden(input.closest("label") ?? input)) continue;
        const label = input.closest("label");
        const marked = input.hasAttribute("data-inf-recommended") || label?.hasAttribute("data-inf-recommended");
        read(optionWords(input), label ?? input, marked ? { recommended: true } : {});
      }
      chooseWithin(box);
    }
    function chooseWithin(element) {
      for (const select of Array.from(element.querySelectorAll("select"))) choose(select);
    }
    function choose(select) {
      for (let up = select; up; up = up.parentElement) if (hidden(up)) return;
      for (const option of Array.from(select.querySelectorAll("option"))) {
        if (option.getAttribute("value") === "" || hidden(option)) continue;
        read(
          [{ text: option.textContent ?? "", node: select }],
          option,
          option.hasAttribute("data-inf-recommended") ? { recommended: true } : {}
        );
      }
    }
    function table(element) {
      for (const row of Array.from(element.querySelectorAll("tr"))) {
        if (hidden(row)) continue;
        const line = { text: "", spots: [] };
        for (const cell of Array.from(row.children)) {
          const said = say(words(cell));
          if (!said.text) continue;
          if (line.text) {
            line.text += ", ";
            line.spots.push(void 0, void 0);
          }
          line.text += said.text;
          line.spots.push(...said.spots);
        }
        add(line, row);
      }
    }
    run(root);
    return { lines, owners, spots };
  }
  function standIn(node) {
    const at = node instanceof Element ? node : node.parentElement;
    if (!at) return void 0;
    const option = at.closest("label[data-inf-tradeoff-charted]");
    const fold = at.closest("details:not([open])");
    if (option || fold?.hasAttribute("data-inf-tradeoff-table")) {
      const value = option?.querySelector("input")?.value ?? at.closest("[data-inf-option]")?.getAttribute("data-inf-option");
      const scope = at.closest("fieldset") ?? at.ownerDocument;
      return Array.from(scope.querySelectorAll("[data-inf-tradeoff-pick]")).find(
        (mark) => mark.getAttribute("data-inf-tradeoff-pick") === value
      ) ?? scope.querySelector("[data-inf-tradeoff-chart]") ?? void 0;
    }
    const name = fold?.querySelector(":scope > summary");
    return name && !name.contains(at) ? name : void 0;
  }
  function shownWords(spots, from, to) {
    const shown = /* @__PURE__ */ new Set();
    let first;
    let last;
    const close = () => {
      if (!first || !last || !first.node.isConnected) return;
      const instead = standIn(first.node);
      if (instead) shown.add(instead);
      else if (first.node instanceof Element) shown.add(first.node);
      else if (last.offset < (first.node.textContent ?? "").length) {
        const range = document.createRange();
        range.setStart(first.node, first.offset);
        range.setEnd(last.node, last.offset + 1);
        shown.add(range);
      }
    };
    for (const spot of spots.slice(from, to)) {
      if (!spot) continue;
      if (first?.node !== spot.node) {
        close();
        first = spot;
      }
      last = spot;
    }
    close();
    return Array.from(shown);
  }
  const INTERACTIVE = "a, button, input, select, textarea, label, [role=button]";
  const LIGHT = "inf-read";
  const LIT = "data-inf-read-lit";
  const STYLE = `::highlight(${LIGHT}){background:var(--accent-dim)}[${LIT}]{background:var(--accent-dim)!important;border-radius:var(--radius-xs);box-shadow:0 0 0 3px var(--accent-dim),0 0 0 4px var(--line-2)}`;
  function install(win) {
    if (win === win.top) return;
    const handler = win.webkit?.messageHandlers?.cardRead;
    const doc = win.document;
    const state = { current: void 0, on: false };
    let style;
    function unlight() {
      CSS.highlights.delete(LIGHT);
      for (const element of Array.from(doc.querySelectorAll(`[${LIT}]`))) element.removeAttribute(LIT);
    }
    function light(line, from, to) {
      unlight();
      const shown = shownWords(state.current?.spots[line] ?? [], from, to);
      if (!style) {
        style = doc.createElement("style");
        style.textContent = STYLE;
        doc.head.append(style);
      }
      const ranges = [];
      for (const part of shown) {
        if (part instanceof Element) part.setAttribute(LIT, "");
        else ranges.push(part);
      }
      if (ranges.length) CSS.highlights.set(LIGHT, new Highlight(...ranges));
      const boxes = shown.map((part) => part.getBoundingClientRect()).filter((box) => box.height > 0);
      if (!boxes.length) return null;
      const top = Math.min(...boxes.map((box) => box.top));
      return { top, height: Math.max(...boxes.map((box) => box.bottom)) - top };
    }
    win.infRead = {
      lines() {
        unlight();
        state.current = readBody(doc.body);
        return state.current.lines;
      },
      reading(on) {
        state.on = on;
      },
      light,
      unlight
    };
    doc.addEventListener("click", (event) => {
      if (!state.on || !state.current || !(event.target instanceof Element)) return;
      if (event.target.closest(INTERACTIVE)) return;
      for (let at = event.target; at; at = at.parentElement) {
        const index = state.current.owners.indexOf(at);
        if (index >= 0) {
          handler?.postMessage({ jump: index });
          return;
        }
      }
    }, true);
    const hello = () => handler?.postMessage({ hello: true });
    if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", hello);
    else hello();
  }
  install(window);
})();

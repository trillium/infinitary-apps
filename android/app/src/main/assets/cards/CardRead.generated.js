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
  const squash = (text) => (text ?? "").replace(/\s+/g, " ").trim();
  function hidden(element) {
    if (element.hasAttribute("hidden") || element.getAttribute("aria-hidden") === "true") return true;
    const style = element.ownerDocument.defaultView?.getComputedStyle(element);
    return style?.display === "none" || style?.visibility === "hidden";
  }
  function words(node) {
    if (node.nodeType === 3) return node.textContent ?? "";
    if (!(node instanceof Element) || hidden(node)) return "";
    const name = node.localName;
    if (SKIPPED.has(name)) return "";
    if (name === "br") return " ";
    if (name === "img") return node.getAttribute("alt") ?? "";
    return Array.from(node.childNodes, words).join("");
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
    if (own) return squash(words(own));
    const id = input.getAttribute("id");
    const named = id ? input.ownerDocument.querySelector(`label[for="${CSS.escape(id)}"]`) : null;
    return squash(named ? words(named) : input.getAttribute("aria-label"));
  }
  function readBody(root) {
    const lines = [];
    const owners = [];
    const say = (text, owner, extra = {}) => {
      const spoken = squash(text);
      if (!spoken) return;
      lines.push({ text: spoken, ...extra });
      owners.push(owner);
    };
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
      else if (name === "img") say(element.getAttribute("alt") ?? "", element);
      else if (BLOCK_TEXT.has(name) && !hasBlock(element)) {
        say(words(element), element);
        chooseWithin(element);
      } else if (name === "label" && element.querySelector(OPTION_INPUTS) === null) {
        say(words(element), element);
        chooseWithin(element);
      } else run(element);
    }
    function run(element) {
      let pending = "";
      const flush = () => {
        say(pending, element);
        pending = "";
      };
      for (const child of Array.from(element.childNodes)) {
        if (child instanceof Element && !INLINE.has(child.localName) && child.localName !== "img") {
          flush();
          walk(child);
        } else if (child instanceof Element && child.localName === "img") {
          flush();
          walk(child);
        } else {
          pending += words(child);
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
      say(element.getAttribute("aria-label") ?? "", element);
      for (const child of Array.from(element.children)) {
        if (child.localName === "figcaption") continue;
        walk(child);
      }
      const caption = element.querySelector(":scope > figcaption");
      if (caption && !hidden(caption)) say(words(caption), caption);
    }
    function details(element) {
      const summary = element.querySelector(":scope > summary");
      if (element.hasAttribute("data-inf-tradeoff-table")) {
        for (const child of Array.from(element.children)) if (child !== summary) walk(child);
        return;
      }
      if (summary) say(words(summary), summary);
      if (!element.hasAttribute("open")) return;
      for (const child of Array.from(element.children)) if (child !== summary) walk(child);
    }
    function fieldset(element) {
      for (const child of Array.from(element.children)) {
        if (child.localName === "legend") say(words(child), child);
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
        say(optionWords(input), label ?? input, marked ? { recommended: true } : {});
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
        say(
          option.textContent ?? "",
          option,
          option.hasAttribute("data-inf-recommended") ? { recommended: true } : {}
        );
      }
    }
    function table(element) {
      for (const row of Array.from(element.querySelectorAll("tr"))) {
        if (hidden(row)) continue;
        const cells = Array.from(row.children).map((cell) => squash(words(cell))).filter(Boolean);
        say(cells.join(", "), row);
      }
    }
    run(root);
    return { lines, owners };
  }
  const INTERACTIVE = "a, button, input, select, textarea, label, [role=button]";
  function lineAt(map, target) {
    if (target.closest(INTERACTIVE)) return void 0;
    for (let at = target; at; at = at.parentElement) {
      const index = map.owners.indexOf(at);
      if (index >= 0) return index;
    }
    return void 0;
  }
  function install(win) {
    if (win === win.top) return;
    const page = win.parent;
    const post = (cardRead) => {
      try {
        page.postMessage({ cardRead }, "*");
      } catch {
      }
    };
    let current;
    let on = false;
    win.addEventListener("message", (event) => {
      if (event.source !== page) return;
      const data = event.data;
      if (typeof data?.cardReadAsk === "number") {
        current = readBody(win.document.body ?? win.document.documentElement);
        post({ seq: data.cardReadAsk, lines: current.lines });
      } else if (typeof data?.cardReading === "boolean") on = data.cardReading;
    });
    win.document.addEventListener(
      "click",
      (event) => {
        if (!on || !current || !(event.target instanceof Element)) return;
        const line = lineAt(current, event.target);
        if (line !== void 0) post({ jump: line });
      },
      true
    );
    const hello = () => post({ hello: true });
    if (win.document.readyState === "loading")
      win.document.addEventListener("DOMContentLoaded", hello);
    else hello();
  }
  install(window);
})();

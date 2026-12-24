/**
 * Trusted bridge code for two columns on a maximized card (docs/renderer.md,
 * "Two columns on maximized cards"), spliced into `FRAME_BRIDGE_SCRIPT`
 * (./frameScript.ts). The host's `width` message carries `columns` while
 * Settings → Appearance → Two columns on wide cards is on and `page`, the
 * height of the area the body is read in; `magazineWidth` sets
 * `data-inf-columns` from it, which `MAGAZINE_COLUMNS_STYLE` reads.
 *
 * A band is a run of the body's flowing parts between two parts that span both
 * columns. Balanced columns make a long band a tall left column and a tall
 * right one, so the reader would scroll down one and back up for the other:
 * `magazineBands` cuts a band taller than one screen into screen-high pieces
 * with an empty `data-inf-band-break` marker, which spans both columns, at the
 * edge of a part (a paragraph or a box). It starts from no markers every time,
 * so it is the same however often it runs: on the width message, a changed
 * page, a folded section opening or closing, a picture loading and any resize
 * of the document.
 */
export const FRAME_MAGAZINE_SCRIPT = `
  var magazine = { on: false, page: 0, queued: false };
  function magazineFlow(parent, into) {
    for (var node = parent.firstElementChild; node; node = node.nextElementSibling) {
      if (node.localName === "script" || node.localName === "style" || node.hasAttribute("data-inf-bars") || node.hasAttribute("data-inf-bar")) continue;
      if ((node.localName === "section" || node.localName === "article") && parent === document.body && !node.hasAttribute("class") && !node.hasAttribute("style")) magazineFlow(node, into);
      else into.push(node);
    }
    return into;
  }
  function magazineHeight(node) {
    var style = getComputedStyle(node);
    if (style.display === "none" || style.position === "absolute" || style.position === "fixed") return 0;
    var rects = node.getClientRects(), height = 0;
    for (var i = 0; i < rects.length; i++) height += rects[i].height;
    return height + (parseFloat(style.marginTop) || 0) + (parseFloat(style.marginBottom) || 0);
  }
  function magazineBands() {
    magazine.queued = false;
    var root = document.documentElement;
    var old = document.querySelectorAll("[data-inf-band-break]");
    for (var i = 0; i < old.length; i++) old[i].remove();
    if (!document.body || !magazine.on || magazine.page <= 0 || root.getAttribute("data-inf-maximized") !== "reading") return;
    // Two columns draw only when the body fits two of them; one column holds no band to cut.
    var bodyStyle = getComputedStyle(document.body);
    var columnWidth = parseFloat(bodyStyle.columnWidth), columnGap = parseFloat(bodyStyle.columnGap) || 0;
    var inner = document.body.clientWidth - (parseFloat(bodyStyle.paddingLeft) || 0) - (parseFloat(bodyStyle.paddingRight) || 0);
    if (columnWidth > 0 && inner < 2 * columnWidth + columnGap) return;
    var budget = 2 * Math.max(120, magazine.page - 48), used = 0, cuts = [], prev = null, first = null;
    magazineFlow(document.body, []).forEach(function (node) {
      var spans = getComputedStyle(node).columnSpan === "all";
      if (spans) { used = 0; prev = null; first = null; return; }
      var height = magazineHeight(node);
      if (used > 0 && used + height > budget) {
        // A heading stays with its first line: the cut goes before the heading, unless it opens the piece.
        if (prev && prev !== first && /^h[1-6]$/.test(prev.localName)) { cuts.push(prev); used = magazineHeight(prev); first = prev; }
        else { cuts.push(node); used = 0; first = node; }
      }
      if (!first) first = node;
      used += height;
      prev = node;
    });
    cuts.forEach(function (node) {
      var marker = document.createElement("div");
      marker.setAttribute("data-inf-band-break", "");
      marker.setAttribute("aria-hidden", "true");
      node.parentNode.insertBefore(marker, node);
    });
  }
  function magazineQueue() {
    if (magazine.queued) return;
    magazine.queued = true;
    requestAnimationFrame(magazineBands);
  }
  function magazineWidth(data) {
    var on = data.columns === true && (data.maximized === "reading");
    var page = on ? Math.max(0, Math.round(Number(data.page) || 0)) : 0;
    if (on) document.documentElement.setAttribute("data-inf-columns", "");
    else document.documentElement.removeAttribute("data-inf-columns");
    magazine.on = on;
    magazine.page = page;
    magazineQueue();
  }
  document.addEventListener("toggle", function () { if (magazine.on) magazineQueue(); }, true);
  document.addEventListener("load", function () { if (magazine.on) magazineQueue(); }, true);
  new ResizeObserver(function () { if (magazine.on) magazineQueue(); }).observe(document.documentElement);
`;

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
 * edge of a part (a paragraph or a box). A cut is first placed by the parts'
 * heights and then moved a part earlier while the piece it closes, as drawn,
 * runs past the screen: balanced columns are not two exact halves once a box
 * or a heading with its first line stays whole. It starts from no markers every time,
 * so it is the same however often it runs: on the width message, a changed
 * page, a folded section opening or closing, a picture loading and any resize
 * of the document.
 *
 * The reading place across a change of layout: while the switch is on, an
 * observer tracks which leaf blocks of the flow are in view (a long list or an
 * open folded section is one flow part, but its items are the places) and which
 * the top edge cuts into. Turning two columns on remembers the cut part and the
 * next part in view, then on each relayout keeps whichever comes first on the
 * page, while a part that starts whole in view is kept. A change of the frame's width remembers the part last kept if
 * it still stands, else the first part in the old layout. Once the place window has closed, a change with the width
 * unchanged forgets the old part so the reader's new place wins on a later restore. Leaving columns lets the remembered
 * part win. For a moment after each relayout the bridge posts
 * where that part now starts (`magazine-place`), or 0 when it is the card's first
 * words so the title and chart over them stay in sight, for the host to scroll it
 * back into view, with the layout it was read in, since the frame's new size can
 * arrive before the width message that turns the columns: a fraction of the height is no place once columns and cuts move text.
 */
export const FRAME_MAGAZINE_SCRIPT = `
  var magazine = { on: false, page: 0, queued: false, watching: false, part: null, pending: null, kept: null, keptTimer: 0, first: null, width: 0, until: 0 };
  var magazineSeen = new Set();
  var magazineTopHidden = new Set();
  // A width change remembers the reading place from the old layout, before the new layout's entries replace it.
  function magazineRemember() {
    if (!magazine.on || magazine.kept) return;
    if (document.documentElement.clientWidth === magazine.width) return;
    if (magazine.part && magazine.part.isConnected && magazineSeen.has(magazine.part)) magazine.kept = magazine.part;
    else magazine.kept = magazineLeaves().filter(function (node) { return magazineSeen.has(node); })[0] || null;
    if (!magazine.kept) return;
    var kept = magazine.kept;
    clearTimeout(magazine.keptTimer);
    magazine.keptTimer = setTimeout(function () { if (magazine.kept === kept) magazine.kept = null; }, 1500);
  }
  var magazineWatcher = new IntersectionObserver(function (entries) {
    var width = document.documentElement.clientWidth;
    if (magazine.on && width !== magazine.width) magazineRemember();
    entries.forEach(function (entry) {
      if (!entry.isIntersecting) { magazineSeen.delete(entry.target); magazineTopHidden.delete(entry.target); return; }
      magazineSeen.add(entry.target);
      if (entry.boundingClientRect.top < entry.intersectionRect.top - 0.5) magazineTopHidden.add(entry.target); else magazineTopHidden.delete(entry.target);
    });
    // Once the maximize place window has closed, a change with the width unchanged is the reader moving on:
    // forget the old part and pending pick, so a later restore remembers the new reading place.
    if (magazine.on && width === magazine.width && Date.now() >= magazine.until) {
      magazine.part = null;
      magazine.pending = null;
    }
  }, { threshold: [0, 1] });
  function magazineFlow(parent, into) {
    for (var node = parent.firstElementChild; node; node = node.nextElementSibling) {
      if (node.localName === "script" || node.localName === "style" || node.hasAttribute("data-inf-bars") || node.hasAttribute("data-inf-bar") || node.hasAttribute("data-inf-inset") || node.hasAttribute("data-inf-band-break")) continue;
      if ((node.localName === "section" || node.localName === "article") && parent === document.body && !node.hasAttribute("class") && !node.hasAttribute("style")) magazineFlow(node, into);
      else into.push(node);
    }
    return into;
  }
  var magazineLeafSelector = "p,li,h1,h2,h3,h4,h5,h6,tr,pre,figure,blockquote,img";
  function magazineLeaves() {
    var leaves = [];
    magazineFlow(document.body, []).forEach(function (node) {
      var inside = Array.prototype.filter.call(node.querySelectorAll(magazineLeafSelector), function (leaf) { return !leaf.querySelector(magazineLeafSelector); });
      if (!inside.length) inside = [node];
      inside.forEach(function (leaf) { leaves.push(leaf); });
    });
    return leaves;
  }
  function magazineHeight(node) {
    var style = getComputedStyle(node);
    if (style.display === "none" || style.position === "absolute" || style.position === "fixed") return 0;
    var rects = node.getClientRects(), height = 0;
    for (var i = 0; i < rects.length; i++) height += rects[i].height;
    return height + (parseFloat(style.marginTop) || 0) + (parseFloat(style.marginBottom) || 0);
  }
  // After the layout changes, tells the host where the part being read now starts, so it can keep it in view.
  function magazinePlace() {
    if (!magazine.part || Date.now() >= magazine.until) return;
    var top = magazine.part === magazine.first ? 0 : Math.max(0, magazine.part.getBoundingClientRect().top);
    post({ type: "magazine-place", top: top, columns: magazine.on });
  }
  // The part the top edge cuts into and the next part in view can swap places as the layout settles: on each relayout
  // keep whichever of the two now comes first on the page, so a cut piece left at the bottom of a column does not
  // hide the words that were first in sight. A first part that stands whole in view is never swapped out.
  function magazinePick() {
    if (!magazine.pending) return;
    var lead = magazine.pending.lead, start = magazine.pending.start;
    if (!lead || !lead.isConnected) { magazine.part = start && start.isConnected ? start : magazine.part; return; }
    if (!start || !start.isConnected || lead === start) { magazine.part = lead; return; }
    var leadRect = lead.getBoundingClientRect(), startRect = start.getBoundingClientRect();
    var leadFirst = leadRect.top < startRect.top - 0.5 || (Math.abs(leadRect.top - startRect.top) <= 0.5 && leadRect.left <= startRect.left);
    magazine.part = leadFirst ? lead : start;
  }
  function magazineBands() {
    magazine.queued = false;
    magazineCut();
    magazinePick();
    magazinePlace();
  }
  function magazineCut() {
    var root = document.documentElement;
    var old = document.querySelectorAll("[data-inf-band-break]");
    for (var i = 0; i < old.length; i++) old[i].remove();
    if (!document.body || !magazine.on || magazine.page <= 0 || root.getAttribute("data-inf-maximized") !== "reading") return;
    // Two columns draw only when the body fits two of them; one column holds no band to cut.
    var bodyStyle = getComputedStyle(document.body);
    var columnWidth = parseFloat(bodyStyle.columnWidth), columnGap = parseFloat(bodyStyle.columnGap) || 0;
    var inner = document.body.clientWidth - (parseFloat(bodyStyle.paddingLeft) || 0) - (parseFloat(bodyStyle.paddingRight) || 0);
    if (columnWidth > 0 && inner < 2 * columnWidth + columnGap) return;
    var half = Math.max(120, magazine.page - 48), budget = 2 * half, limit = half + 48;
    // Each band's heights are read before its markers go in: a marker changes which column a part lands in, not how tall it is.
    var band = [], heights = [], top = root.getBoundingClientRect().top;
    function heading(node) { return /^h[1-6]$/.test(node.localName); }
    // A heading stays with its first line: the cut goes before the heading, unless it opens the piece.
    function beforeHeading(cut, start) { return cut - 1 > start && heading(band[cut - 1]) ? cut - 1 : cut; }
    function cutBand(bottom) {
      var start = 0;
      while (start < band.length) {
        var used = 0, cut = band.length;
        for (var at = start; at < band.length; at++) {
          if (used > 0 && used + heights[at] > budget) { cut = at; break; }
          used += heights[at];
        }
        if (cut === band.length) {
          // The budget counts two exact halves, and balanced columns are not: the last piece is measured too.
          if (bottom() - top <= limit || band.length - start < 2) return;
          cut = band.length - 1;
        }
        cut = beforeHeading(cut, start);
        var marker = document.createElement("div");
        marker.setAttribute("data-inf-band-break", "");
        marker.setAttribute("aria-hidden", "true");
        band[cut].parentNode.insertBefore(marker, band[cut]);
        // The piece as drawn decides: while it runs past one screen, the cut moves a part earlier.
        while (marker.getBoundingClientRect().top - top > limit && cut - 1 > start) {
          cut = beforeHeading(cut - 1, start);
          band[cut].parentNode.insertBefore(marker, band[cut]);
        }
        top = marker.getBoundingClientRect().top;
        start = cut;
      }
    }
    magazineFlow(document.body, []).forEach(function (node) {
      if (getComputedStyle(node).columnSpan === "all") {
        cutBand(function () { return node.getBoundingClientRect().top; });
        band = []; heights = []; top = node.getBoundingClientRect().bottom;
        return;
      }
      band.push(node);
      heights.push(magazineHeight(node));
    });
    cutBand(function () { return document.body.getBoundingClientRect().bottom; });
  }
  function magazineQueue() {
    if (magazine.queued) return;
    magazine.queued = true;
    requestAnimationFrame(magazineBands);
  }
  function magazineResize() {
    magazineRemember();
    magazine.width = document.documentElement.clientWidth;
    magazinePlace();
  }
  function magazineWidth(data) {
    var on = data.columns === true && (data.maximized === "reading");
    var page = on ? Math.max(0, Math.round(Number(data.page) || 0)) : 0;
    magazineRemember();
    // The switch is on: keep track of which parts are in view, so a change of layout can keep the reading place.
    if (data.columns === true && document.body) {
      magazine.watching = true;
      var leaves = magazineLeaves();
      leaves.forEach(function (node) { magazineWatcher.observe(node); });
      magazine.first = leaves.filter(function (node) { return magazineHeight(node) > 0; })[0] || leaves[0] || null;
    }
    if (on !== magazine.on && magazine.watching && document.body) {
      if (on) {
        // Turning two columns on remembers the part cut at the top edge and the next part in view; after the new
        // layout magazinePick keeps whichever of the two now comes first on the page. A part that stands whole at
        // the top is kept even where a column foot moves it lower.
        var inView = magazineLeaves().filter(function (node) { return magazineSeen.has(node); });
        var lead = inView[0] || null;
        magazine.pending = { lead: lead, start: lead && magazineTopHidden.has(lead) ? inView[1] || null : null };
      } else {
        magazine.pending = null;
        // Leaving them lets the part remembered at the width change win, else keeps the part last kept while it is
        // still in view, else the first part now in view.
        if (magazine.kept && magazine.kept.isConnected) magazine.part = magazine.kept;
        else if (!magazine.part || !magazineSeen.has(magazine.part)) magazine.part = magazineLeaves().filter(function (node) { return magazineSeen.has(node); })[0] || null;
        magazine.kept = null;
        clearTimeout(magazine.keptTimer);
      }
      magazine.until = Date.now() + 1500;
    }
    if (on) { magazine.kept = null; clearTimeout(magazine.keptTimer); }
    magazine.width = document.documentElement.clientWidth;
    if (on) document.documentElement.setAttribute("data-inf-columns", "");
    else document.documentElement.removeAttribute("data-inf-columns");
    magazine.on = on;
    magazine.page = page;
    magazineQueue();
  }
  document.addEventListener("toggle", function () { if (magazine.on) magazineQueue(); }, true);
  document.addEventListener("load", function () { if (magazine.on) magazineQueue(); }, true);
  new ResizeObserver(function () { if (magazine.on) magazineQueue(); }).observe(document.documentElement);
  // The host sizes the frame after it has the part's top: leaving two columns makes the frame taller later, so the top is posted again then.
  window.addEventListener("resize", magazineResize);
`;

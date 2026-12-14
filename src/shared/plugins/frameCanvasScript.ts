/**
 * Trusted bridge code for a card body laid out as a canvas (docs/card-authoring.md,
 * "A card as a canvas"), spliced into `FRAME_BRIDGE_SCRIPT`.
 *
 * The host opens a copy of the body stamped with `<i hidden data-inf-canvas-stamp>`
 * (`canvasStamp`, `src/renderer/src/cards/prototypeSrcdoc.ts`). The bridge reads the
 * stamp as the document is parsed and marks the root, which the card stylesheet
 * (`CARD_CANVAS_STYLE`) lays out at the Mac width. The phone's own web view pans
 * and pinches that page; the bridge adds only what the web view cannot: the keys,
 * the overview map, and which block the view rests on.
 *
 * Zoom is a scale of the body (`--inf-canvas-zoom`) that the keys set and the
 * phone's own pinch multiplies, so the map reads the visual viewport.
 */
import { CANVAS_ZOOM_MAX, CANVAS_ZOOM_MIN } from "./canvas";

export const FRAME_CANVAS_SCRIPT = `  // The canvas copy of a body: off unless the host stamped one.
  var canvasOn = false;
  var CANVAS_BLOCKS = "h1,h2,h3,h4,h5,h6,p,ul,ol,dl,table,pre,blockquote,details,figure,img,svg";
  var canvasBlocks = function () {
    return Array.prototype.filter.call(document.body.querySelectorAll(CANVAS_BLOCKS), function (block) {
      return !block.closest("[data-inf-canvas-map]");
    });
  };
  // The block the view rests on: the one whose top is nearest a third of the way down the view.
  var canvasNearest = function () {
    var blocks = canvasBlocks();
    var target = window.innerHeight * 0.3;
    var best = -1;
    var gap = Infinity;
    for (var i = 0; i < blocks.length; i++) {
      var box = blocks[i].getBoundingClientRect();
      if (!box.width || !box.height) continue;
      var away = Math.abs(box.top - target);
      if (away < gap) { gap = away; best = i; }
    }
    return { block: best, blocks: blocks.length };
  };
  var canvasPlace = function (index) {
    var blocks = canvasBlocks();
    var block = blocks[index];
    if (!block) return null;
    var box = block.getBoundingClientRect();
    return { top: box.top + window.scrollY, height: box.height };
  };
  var canvasSetup = function () {
    var stamp = document.querySelector("[data-inf-canvas-stamp]");
    if (!stamp || canvasOn) return;
    var settings;
    try { settings = JSON.parse(stamp.getAttribute("data-inf-canvas-stamp")); } catch (e) { return; }
    if (!settings || typeof settings.width !== "number" || settings.width < 1) return;
    canvasOn = true;
    var root = document.documentElement;
    root.setAttribute("data-inf-canvas", settings.text === "mac" ? "mac" : "phone");
    root.setAttribute("data-inf-canvas-pictures", settings.pictures === "mac" ? "mac" : "own");
    root.style.setProperty("--inf-canvas-width", settings.width + "px");
    var zoom = 1;
    var vv = function () {
      return window.visualViewport || { offsetLeft: 0, offsetTop: 0, width: window.innerWidth, height: window.innerHeight, scale: 1 };
    };
    var contentWidth = function () { return Math.max(settings.width, document.body.scrollWidth); };
    // The page is the body at its zoom: its own box says how far it scrolls.
    var sizePage = function () {
      root.style.setProperty("--inf-canvas-zoom", String(zoom));
      root.style.width = Math.ceil(contentWidth() * zoom) + "px";
      root.style.height = Math.ceil(document.body.scrollHeight * zoom) + "px";
    };
    var clampZoom = function (value) { return Math.min(${CANVAS_ZOOM_MAX}, Math.max(${CANVAS_ZOOM_MIN}, value)); };
    // Zooms about the middle of what the person sees, so the same words stay in view.
    var zoomTo = function (next) {
      next = clampZoom(next);
      var view = vv();
      var cx = (window.scrollX + view.offsetLeft + view.width / 2) / zoom;
      var cy = (window.scrollY + view.offsetTop + view.height / 2) / zoom;
      zoom = next;
      sizePage();
      window.scrollTo(cx * zoom - view.offsetLeft - view.width / 2, cy * zoom - view.offsetTop - view.height / 2);
      // The map is drawn in the page's own size, which the zoom just changed.
      drawMap();
      settled();
    };
    var fitZoom = function () { return clampZoom(window.innerWidth / contentWidth()); };
    var panBy = function (dx, dy) {
      var scale = vv().scale || 1;
      window.scrollBy(dx / scale, dy / scale);
    };

    // The overview map: a block per picture and line of words, and a box for the view.
    var NS = "http://www.w3.org/2000/svg";
    var map = null;
    var box = null;
    var ratio = 1;
    var shape = function (name, attrs) {
      var node = document.createElementNS(NS, name);
      for (var key in attrs) node.setAttribute(key, attrs[key]);
      return node;
    };
    var drawBox = function () {
      if (!map || !box) return;
      var view = vv();
      box.setAttribute("x", window.scrollX + view.offsetLeft);
      box.setAttribute("y", window.scrollY + view.offsetTop);
      box.setAttribute("width", view.width);
      box.setAttribute("height", view.height);
      // Fixed to the layout viewport, so a pinch would carry it off: it follows the visual one at its own size.
      var scale = view.scale || 1;
      var width = parseFloat(map.style.width) || 0;
      var height = parseFloat(map.style.height) || 0;
      map.style.transform = "translate(" + (view.offsetLeft + view.width - (width + 8) / scale) + "px," + (view.offsetTop + view.height - (height + 8) / scale) + "px) scale(" + 1 / scale + ")";
    };
    var drawMap = function () {
      if (!settings.map) return;
      var pageWidth = Math.ceil(contentWidth() * zoom);
      var pageHeight = Math.ceil(document.body.scrollHeight * zoom);
      if (!pageWidth || !pageHeight) return;
      if (!map) {
        map = shape("svg", { "data-inf-canvas-map": "", "aria-hidden": "true" });
        root.appendChild(map);
        var jump = function (event) {
          var at = map.getBoundingClientRect();
          var view = vv();
          var x = (event.clientX - at.left) / ratio;
          var y = (event.clientY - at.top) / ratio;
          window.scrollTo(x - view.width / 2 - view.offsetLeft, y - view.height / 2 - view.offsetTop);
        };
        var dragging = false;
        map.addEventListener("pointerdown", function (event) {
          event.stopPropagation();
          event.preventDefault();
          dragging = true;
          try { map.setPointerCapture(event.pointerId); } catch (e) {}
          jump(event);
        });
        map.addEventListener("pointermove", function (event) { if (dragging) jump(event); });
        var release = function () { dragging = false; settled(); };
        map.addEventListener("pointerup", release);
        map.addEventListener("pointercancel", release);
      }
      while (map.firstChild) map.removeChild(map.firstChild);
      ratio = Math.min(56 / pageWidth, 96 / pageHeight);
      map.setAttribute("viewBox", "0 0 " + pageWidth + " " + pageHeight);
      map.style.width = Math.round(pageWidth * ratio) + "px";
      map.style.height = Math.round(pageHeight * ratio) + "px";
      var drawn = document.body.querySelectorAll("img,h1,h2,h3,h4,h5,h6,p,li,pre,table,summary");
      for (var i = 0; i < drawn.length; i++) {
        var at = drawn[i].getBoundingClientRect();
        if (at.width < 1 || at.height < 1) continue;
        map.appendChild(shape("rect", {
          x: at.left + window.scrollX,
          y: at.top + window.scrollY,
          width: at.width,
          height: Math.max(at.height, 6 / ratio),
          "class": drawn[i].localName === "img" ? "p" : "b"
        }));
      }
      box = shape("rect", { "class": "v", "vector-effect": "non-scaling-stroke" });
      map.appendChild(box);
      drawBox();
    };

    // Where the view rests, told to the host once it stops moving.
    var told = -2;
    var settleTimer = 0;
    var settled = function () {
      clearTimeout(settleTimer);
      settleTimer = setTimeout(function () {
        var rest = canvasNearest();
        if (rest.block === told) return;
        told = rest.block;
        post({ type: "canvas-view", block: Math.max(0, rest.block), blocks: rest.blocks });
      }, 250);
    };
    var onMove = function () { drawBox(); settled(); };
    window.addEventListener("scroll", onMove, { passive: true });
    if (window.visualViewport) {
      window.visualViewport.addEventListener("scroll", onMove);
      window.visualViewport.addEventListener("resize", onMove);
    }
    var redrawTimer = 0;
    var relayout = function () {
      clearTimeout(redrawTimer);
      redrawTimer = setTimeout(function () { sizePage(); drawMap(); }, 60);
    };
    window.addEventListener("resize", relayout);
    if (window.ResizeObserver) new ResizeObserver(relayout).observe(document.body);

    // The start: reading size at the tapped place, or the whole width.
    var start = function () {
      var at = settings.at;
      var target = null;
      if (at && typeof at.picture === "number") target = bodyPictures()[at.picture] || null;
      else if (at && typeof at.block === "number") target = canvasBlocks()[at.block] || null;
      zoom = settings.start === "fit" ? fitZoom() : 1;
      sizePage();
      var found = target ? target.getBoundingClientRect() : null;
      var lead = settings.start === "fit" ? 40 : 56;
      window.scrollTo(found && settings.start !== "fit" ? Math.max(0, found.left + window.scrollX - 16) : 0, found ? Math.max(0, found.top + window.scrollY - lead) : 0);
      drawMap();
      settled();
    };
    var begun = false;
    var begin = function () {
      if (begun) return;
      begun = true;
      // Words and pictures that still load move what the view is placed against.
      var loading = [];
      if (document.fonts && document.fonts.ready) loading.push(document.fonts.ready);
      Array.prototype.forEach.call(document.images, function (image) {
        if (image.complete) return;
        loading.push(new Promise(function (resolve) {
          image.addEventListener("load", resolve, { once: true });
          image.addEventListener("error", resolve, { once: true });
        }));
      });
      var go = function () { requestAnimationFrame(start); };
      Promise.race([Promise.all(loading), new Promise(function (resolve) { setTimeout(resolve, 3000); })]).then(go, go);
    };
    begin();

    // Keys that pan and zoom; a key typed into a field, or with a command key held, is not ours.
    document.addEventListener("keydown", function (event) {
      if (event.defaultPrevented || event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
      var target = event.target;
      if (target && target.nodeType === 1 && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return;
      var step = event.shiftKey ? 240 : 48;
      var key = event.key;
      if (key === "ArrowLeft") panBy(-step, 0);
      else if (key === "ArrowRight") panBy(step, 0);
      else if (key === "ArrowUp") panBy(0, -step);
      else if (key === "ArrowDown") panBy(0, step);
      else if (key === "+" || key === "=") zoomTo(zoom * 1.25);
      else if (key === "-" || key === "_") zoomTo(zoom * 0.8);
      else if (key === "0") zoomTo(1);
      else if (key === "f" || key === "F") zoomTo(fitZoom());
      else return;
      event.preventDefault();
    });
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", canvasSetup, { once: true });
  else canvasSetup();
`;

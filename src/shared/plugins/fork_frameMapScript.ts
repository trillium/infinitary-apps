import {
  FRAME_MAP_COLORS_MAX,
  FRAME_MAP_CONTROLS,
  FRAME_MAP_CONTROLS_MAX,
  FRAME_MAP_NAME_MAX,
  FRAME_MAP_NAMES_MAX,
  FRAME_MAP_SHAPES_MAX,
} from "./fork_frameMapSketch";

/**
 * Trusted bridge code for the card mini-map (docs/renderer.md, "The card
 * mini-map"), spliced into `FRAME_BRIDGE_SCRIPT` (./frameScript.ts). On the
 * window's `map-read` the bridge measures what its page draws - each line of
 * words, each box's background and border, each picture or drawing - and the
 * page's section names (its h1 to h4 headings and folded sections' lines) and
 * the places of its links, buttons and fields, and answers with a `map-sketch`
 * in its own pixels (./fork_frameMapSketch.ts). From the first read on it says `map-moved`, carrying nothing, a moment after the
 * page changes, so the window reads again; a page the window never read posts
 * nothing. What it hands out is the page's own geometry, colors and heading
 * words, which the page's script could always read, and a forged answer from
 * the page reaches only that card's own map.
 *
 * The window's own rows beside a frame (a task record's head, the
 * conversation) are read by the same rules in the window
 * (`readHostShapes` in src/renderer/src/cards/fork_cardMiniMapRead.ts); keep the
 * two together.
 */
export const FRAME_MAP_SCRIPT = `
  var MAP_SHAPES_MAX = ${FRAME_MAP_SHAPES_MAX}, MAP_COLORS_MAX = ${FRAME_MAP_COLORS_MAX}, MAP_NAMES_MAX = ${FRAME_MAP_NAMES_MAX}, MAP_NAME_MAX = ${FRAME_MAP_NAME_MAX}, MAP_CONTROLS_MAX = ${FRAME_MAP_CONTROLS_MAX};
  var MAP_CONTROLS = ${JSON.stringify(FRAME_MAP_CONTROLS)};
  var MAP_SKIP = "script,style,noscript,template,head,title,link,meta,[data-inf-hats-mirror]";
  // A replaced element draws what the bridge cannot read, so it is one block.
  var MAP_MEDIA = "img,canvas,video,iframe,object,embed";
  // What a replaced element or a field holds is drawn by its box alone.
  var MAP_HOLDS = MAP_MEDIA + ",input,select,textarea,meter,progress";
  var MAP_SHAPED = "rect,circle,ellipse,path,polygon,polyline,line";
  var MAP_LEVELS = { h1: 1, h2: 2, h3: 3, h4: 4, summary: 5 };
  var MAP_SVG = "http://www.w3.org/2000/svg";
  var mapArmed = false, mapTimer = 0, mapPaint = null, mapHex = new Map();
  // A color as eight hex digits, read back from a pixel so any color syntax the page uses comes out the same way; null for a color that draws nothing.
  function mapColorOf(value) {
    if (!value || value === "none" || value === "transparent") return null;
    if (mapHex.has(value)) return mapHex.get(value);
    if (!mapPaint) {
      var canvas = document.createElement("canvas");
      canvas.width = 1; canvas.height = 1;
      mapPaint = canvas.getContext("2d", { willReadFrequently: true });
    }
    var hex = null;
    if (mapPaint) {
      mapPaint.clearRect(0, 0, 1, 1);
      mapPaint.fillStyle = "rgba(0, 0, 0, 0)";
      mapPaint.fillStyle = value;
      mapPaint.fillRect(0, 0, 1, 1);
      var px = mapPaint.getImageData(0, 0, 1, 1).data;
      if (px[3] > 4) {
        hex = "#";
        for (var i = 0; i < 4; i++) hex += (px[i] < 16 ? "0" : "") + px[i].toString(16);
      }
    }
    mapHex.set(value, hex);
    return hex;
  }
  function mapSeen(element) {
    if (typeof element.checkVisibility === "function") return element.checkVisibility({ opacityProperty: true, visibilityProperty: true });
    return element.getClientRects().length > 0;
  }
  function mapRead(data) {
    mapArmed = true;
    mapWatch();
    var root = document.body || document.documentElement;
    var sx = window.scrollX, sy = window.scrollY;
    var shapes = [], colors = [], colorIndex = new Map(), names = [], controls = [], textColor = new Map();
    var full = false;
    function indexOf(hex) {
      if (!hex) return -1;
      var at = colorIndex.get(hex);
      if (at !== undefined) return at;
      if (colors.length >= MAP_COLORS_MAX) return -1;
      colors.push(hex);
      colorIndex.set(hex, colors.length - 1);
      return colors.length - 1;
    }
    function add(rect, kind, hex) {
      if (full) return;
      if (shapes.length >= MAP_SHAPES_MAX) { full = true; return; }
      if (!(rect.width >= 0.5) || !(rect.height >= 0.5)) return;
      var color = indexOf(hex);
      if (color < 0) return;
      shapes.push([Math.round(rect.left + sx), Math.round(rect.top + sy), Math.max(1, Math.round(rect.width)), Math.max(1, Math.round(rect.height)), kind, color]);
    }
    function element(node) {
      var style = getComputedStyle(node);
      var box = null;
      var rect = function () { return box || (box = node.getBoundingClientRect()); };
      if (node.namespaceURI === MAP_SVG) {
        if (node.matches(MAP_SHAPED)) {
          var fill = mapColorOf(style.fill);
          if (fill) add(rect(), 1, fill);
          else if (parseFloat(style.strokeWidth) > 0) add(rect(), 2, mapColorOf(style.stroke));
        }
        return;
      }
      if (controls.length < MAP_CONTROLS_MAX && node.matches(MAP_CONTROLS)) {
        var place = rect();
        if (place.width >= 1 && place.height >= 1) controls.push([Math.round(place.left + sx), Math.round(place.top + sy), Math.round(place.width), Math.round(place.height)]);
      }
      if (node.matches(MAP_MEDIA)) { add(rect(), 3, mapColorOf(style.color)); return; }
      if (node !== document.body && node !== document.documentElement) {
        var background = mapColorOf(style.backgroundColor);
        if (background) add(rect(), 1, background);
        var sides = ["Top", "Right", "Bottom", "Left"];
        for (var i = 0; i < sides.length; i++) {
          if (parseFloat(style["border" + sides[i] + "Width"]) >= 1 && style["border" + sides[i] + "Style"] !== "none") {
            var edge = mapColorOf(style["border" + sides[i] + "Color"]);
            if (edge) { add(rect(), 2, edge); break; }
          }
        }
      }
      var level = MAP_LEVELS[node.localName];
      // A heading inside a folded section's own line is named once, by that line.
      if (level && level < 5 && node.parentElement && node.parentElement.closest("summary")) level = 0;
      if (level && names.length < MAP_NAMES_MAX) {
        var name = (node.textContent || "").replace(/\\s+/g, " ").trim().slice(0, MAP_NAME_MAX);
        if (name) names.push([Math.round(rect().top + sy), level, name]);
      }
    }
    var range = document.createRange();
    var walk = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode: function (node) {
        if (node.parentElement && node.parentElement.matches(MAP_HOLDS)) return NodeFilter.FILTER_REJECT;
        if (node.nodeType !== 1) return NodeFilter.FILTER_ACCEPT;
        if (node.matches(MAP_SKIP) || !mapSeen(node)) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    for (var node = walk.nextNode(); node && !full; node = walk.nextNode()) {
      if (node.nodeType === 1) { element(node); continue; }
      var parent = node.parentElement;
      if (!parent || !/\\S/.test(node.data)) continue;
      var hex = textColor.get(parent);
      if (hex === undefined) {
        var look = getComputedStyle(parent);
        hex = mapColorOf(parent.namespaceURI === MAP_SVG ? look.fill : look.color);
        textColor.set(parent, hex);
      }
      if (!hex) continue;
      range.selectNodeContents(node);
      var lines = range.getClientRects();
      for (var at = 0; at < lines.length; at++) add(lines[at], 0, hex);
    }
    var page = document.documentElement;
    post({ type: "map-sketch", seq: data.seq, sketch: { width: page.clientWidth, height: Math.max(page.scrollHeight, root.scrollHeight), colors: colors, shapes: shapes, names: names, controls: controls } });
  }
  // Watches the page once the window has read it: a change of any kind says map-moved a moment later, once.
  function mapWatch() {
    if (mapWatch.on) return;
    mapWatch.on = true;
    var moved = function () {
      if (!mapArmed) return;
      clearTimeout(mapTimer);
      mapTimer = setTimeout(function () { post({ type: "map-moved" }); }, 200);
    };
    new MutationObserver(moved).observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true });
    if (typeof ResizeObserver === "function") new ResizeObserver(moved).observe(document.documentElement);
  }
`;

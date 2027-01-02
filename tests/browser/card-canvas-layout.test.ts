import { FRAME_BRIDGE_VERSION } from "@shared/plugins/bridge";
import type { CanvasStamp } from "@shared/plugins/canvas";
import { frameCsp } from "@shared/plugins/containment";
import { buildFrameDocument } from "@shared/plugins/frameDocument";
import { scriptHash } from "@shared/share/shareFrame";
import { expect, test } from "vitest";
import { commands } from "vitest/browser";
import { canvasStamp, cardStylesheet } from "../../src/renderer/src/cards/prototypeSrcdoc";

/**
 * FORK-468's approved plan, part canvas-layout (the captain chose the phone's
 * own zoom and phones only): a card body stamped as a canvas keeps the Mac's
 * layout at the card's Mac width, and the phone pans and pinches it. Through
 * the real bridge script, the real card stylesheet and a sandboxed frame as
 * the window draws it, at an iPhone's 393-point width. The test plays the
 * host the way FrameController does: it answers `ready`, tells the frame it
 * hears pictures and Escape, and records what the frame posts.
 */

const FRAME = "canvas-card";
const PHONE_WIDTH = 393;
const VIEW_HEIGHT = 700;
const SHOT_WIDTH = 864;
const SHOT_HEIGHT = 600;

/** A screenshot-sized raster stand-in: the drawing's own size is its attributes. */
function shot(label: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${SHOT_WIDTH}" height="${SHOT_HEIGHT}"><rect width="${SHOT_WIDTH}" height="${SHOT_HEIGHT}" fill="#345"/><text x="20" y="40" fill="#fff" font-size="28">${label}</text></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

const WORDS =
  "Each screenshot shows the whole window as the person sees it with every label readable at its own size.";

const BODY = `
  <h3 id="why">Why</h3>
  <p id="lead">${WORDS} ${WORDS}</p>
  <h3 id="before-after">Before and after</h3>
  <table id="ba" style="table-layout:fixed;width:100%">
    <tr><th>Before</th><th>After</th></tr>
    <tr>
      <td><img id="before" width="${SHOT_WIDTH}" height="${SHOT_HEIGHT}" alt="Before" src="${shot("Before")}"></td>
      <td><img id="after" width="${SHOT_WIDTH}" height="${SHOT_HEIGHT}" alt="After" src="${shot("After")}"></td>
    </tr>
  </table>
  <figure class="inf-pictures" id="group">
    <img id="g1" width="${SHOT_WIDTH}" height="${SHOT_HEIGHT}" alt="First" src="${shot("First")}">
    <img id="g2" width="${SHOT_WIDTH}" height="${SHOT_HEIGHT}" alt="Second" src="${shot("Second")}">
    <img id="g3" width="${SHOT_WIDTH}" height="${SHOT_HEIGHT}" alt="Third" src="${shot("Third")}">
    <figcaption id="gcap">${WORDS}</figcaption>
  </figure>
  <figure class="inf-pictures" id="fresh" data-inf-new>
    <img id="n1" width="${SHOT_WIDTH}" height="${SHOT_HEIGHT}" alt="One" src="${shot("One")}">
    <img id="n2" width="${SHOT_WIDTH}" height="${SHOT_HEIGHT}" alt="Two" src="${shot("Two")}">
    <img id="n3" width="${SHOT_WIDTH}" height="${SHOT_HEIGHT}" alt="Three" src="${shot("Three")}">
  </figure>
  <table id="plain"><tr><th>Check</th></tr><tr><td>Unit</td></tr></table>
  <table id="own" style="empty-cells:show"><tr><th>Check</th></tr><tr><td>Unit</td></tr></table>
  <h3 id="checked">Checked</h3>
  <p id="tail">${WORDS}</p>
  <ul id="list"><li>${WORDS}</li><li>${WORDS}</li></ul>
  <input id="field" type="text">
  <div style="height:900px"></div>
  <h3 id="end">End</h3>
  <p id="last">${WORDS}</p>`;

const STAMP: CanvasStamp = {
  width: 750,
  text: "phone",
  pictures: "own",
  map: true,
  start: "reading",
};

type Heard = { type: string; [key: string]: unknown };

/** What the host tells the frame it hears: pictures and Escape. */
const KEYS = { type: "keys", pictures: true, escape: true } as const;

/** The pictures in BODY, each one a click opens in a card that is no canvas. */
const PICTURES = BODY.split("<img ").length - 1;

/** The host end of the last frame mounted: what a card asks of its canvas copy. */
const host = {
  ask: (_block: number) => {},
  show: (_view: { left: number; top: number; width: number; height: number; scale: number }) => {},
};

function inFrame<T, A>(read: (argument: A) => T, argument: A): Promise<Awaited<T>> {
  return commands.evaluateInFrame(FRAME, read.toString(), argument) as Promise<Awaited<T>>;
}

/**
 * A script of the body's own after its pictures. The parser runs microtasks around each script it
 * meets, so the bridge's mutation watch reads the pictures here while the page still loads, as it
 * does wherever a parser under load yields after them. The microtask this script queues runs after
 * that turn and records what the bridge had done by then.
 */
const AFTER_PICTURES = `queueMicrotask(function () { window.midParse = { state: document.readyState, canvas: document.documentElement.hasAttribute("data-inf-canvas"), stops: document.querySelectorAll("img[tabindex]").length }; });`;

/**
 * `keysFromBody` is a script the body runs before its pictures, which hands the bridge the host's
 * keys message itself; the host then sends none of its own, and AFTER_PICTURES follows them.
 */
async function mounted(
  stamp: CanvasStamp | null,
  keysFromBody?: string,
  body: string = BODY,
): Promise<Heard[]> {
  const heard: Heard[] = [];
  const frame = document.createElement("iframe");
  frame.name = FRAME;
  frame.title = FRAME;
  frame.setAttribute("sandbox", "allow-scripts");
  frame.style.cssText = `width:${PHONE_WIDTH}px;height:${VIEW_HEIGHT}px;border:0`;
  addEventListener("message", (event) => {
    if (event.source !== frame.contentWindow) return;
    const data = event.data as Heard & { document?: unknown };
    heard.push(data);
    if (data.type === "ready") {
      const post = (message: object) =>
        frame.contentWindow?.postMessage({ fm: FRAME_BRIDGE_VERSION, ...message }, "*");
      host.ask = (block) => post({ type: "canvas-block", document: data.document, seq: 1, block });
      host.show = (view) => post({ type: "canvas-visible", document: data.document, ...view });
      if (!keysFromBody) post(KEYS);
      post({ type: "initialize", document: data.document });
    }
  });
  frame.srcdoc = buildFrameDocument({
    csp: frameCsp(
      keysFromBody ? await Promise.all([keysFromBody, AFTER_PICTURES].map(scriptHash)) : [],
    ),
    theme: "dark",
    style: cardStylesheet(),
    html: keysFromBody
      ? `${stamp ? canvasStamp(stamp) : ""}<script>${keysFromBody}</script>${body}<script>${AFTER_PICTURES}</script>`
      : `${stamp ? canvasStamp(stamp) : ""}${body}`,
  });
  document.body.replaceChildren(frame);
  await expect.poll(() => heard.some((message) => message.type === "ready")).toBe(true);
  // The bridge has laid the canvas out and placed the view once its zoom is written.
  if (stamp) {
    await expect
      .poll(() =>
        inFrame(
          () =>
            document.documentElement.style.getPropertyValue("--inf-canvas-zoom") !== "" &&
            (!document
              .querySelector("[data-inf-canvas-stamp]")
              ?.getAttribute("data-inf-canvas-stamp")
              ?.includes('"map":true') ||
              document.querySelector("[data-inf-canvas-map]") !== null),
          null,
        ),
      )
      .toBe(true);
  }
  return heard;
}

const rect = (id: string) =>
  inFrame((target: string) => {
    const box = (document.getElementById(target) as Element).getBoundingClientRect();
    return { left: box.left, top: box.top, width: box.width, height: box.height };
  }, id);

const scroll = () => inFrame(() => ({ x: window.scrollX, y: window.scrollY }), null);

const zoom = () =>
  inFrame(() => Number(document.documentElement.style.getPropertyValue("--inf-canvas-zoom")), null);

const press = (key: string, shift = false, target?: string) =>
  inFrame(
    (arg: { key: string; shift: boolean; target?: string | undefined }) => {
      const at = arg.target ? (document.getElementById(arg.target) as Element) : document.body;
      at.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: arg.key,
          shiftKey: arg.shift,
          bubbles: true,
          cancelable: true,
        }),
      );
      return new Promise((done) => requestAnimationFrame(done));
    },
    { key, shift, target },
  );

const settledViews = (heard: Heard[]) => heard.filter((message) => message.type === "canvas-view");

test("a stamped body lays out at the Mac width with phone words and pictures at their own size", async () => {
  await mounted(STAMP);
  const body = await inFrame(() => document.body.getBoundingClientRect().width, null);
  expect(body).toBe(750);
  // Words wrap at 340 points, and a picture draws one pixel to one point, 360-point cap lifted.
  expect((await rect("lead")).width).toBeLessThanOrEqual(340);
  expect((await rect("lead")).width).toBeGreaterThan(300);
  expect(await rect("before")).toMatchObject({ width: SHOT_WIDTH, height: SHOT_HEIGHT });
  expect((await rect("after")).width).toBe(SHOT_WIDTH);
  // The page itself pans: it is wider than the phone and holds both pictures side by side.
  const page = await inFrame(() => document.documentElement.scrollWidth, null);
  expect(page).toBeGreaterThanOrEqual(2 * SHOT_WIDTH);
  expect(page).toBeGreaterThan(PHONE_WIDTH);
});

// A card table with no style of its own scrolls in its own box (CARD_TABLE_STYLE); on a canvas the
// page pans instead, so it draws as one the author styled, which that rule leaves alone.
test("a table with no style of its own keeps its own width in a canvas", async () => {
  for (const pictures of ["own", "mac"] as const) {
    await mounted({ ...STAMP, pictures });
    const plain = await rect("plain");
    const own = await rect("own");
    expect(plain.width, pictures).toBeGreaterThan(0);
    expect(plain, pictures).toMatchObject({ width: own.width, height: own.height });
  }
});

test("text mac keeps the Mac's measure and pictures mac keeps its picture cap", async () => {
  await mounted({ ...STAMP, text: "mac", pictures: "mac" });
  expect((await rect("lead")).width).toBeGreaterThan(340);
  expect((await rect("before")).height).toBeLessThanOrEqual(360);
});

test("a body with no stamp keeps its fluid layout and its picture cap", async () => {
  const heard = await mounted(null);
  expect(await inFrame(() => document.documentElement.hasAttribute("data-inf-canvas"), null)).toBe(
    false,
  );
  expect((await rect("lead")).width).toBeLessThanOrEqual(PHONE_WIDTH);
  expect((await rect("before")).height).toBeLessThanOrEqual(360);
  expect(await inFrame(() => document.querySelector("[data-inf-canvas-map]"), null)).toBeNull();
  // The same press that opens nothing in a canvas opens the picture viewer here.
  await inFrame(() => {
    document.getElementById("before")?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    return new Promise((done) => requestAnimationFrame(done));
  }, null);
  expect(heard.filter((message) => message.type === "image")).toHaveLength(1);
});

test("a picture press in a canvas opens nothing and its pictures take no stop of their own", async () => {
  const heard = await mounted(STAMP);
  await inFrame(() => {
    document.getElementById("after")?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    return new Promise((done) => requestAnimationFrame(done));
  }, null);
  expect(heard.filter((message) => message.type === "image")).toEqual([]);
  expect(await inFrame(() => document.querySelectorAll("img[tabindex]").length, null)).toBe(0);
});

// A canvas's pictures take no stop of their own (docs/card-authoring.md, "A card as a canvas"). The bug this
// guards: a keys message the bridge read before DOMContentLoaded set the canvas up let the bridge give all
// eight pictures a stop, from its mutation watch while the page was still parsed or from the message itself
// once it was parsed. A host's message lands in whatever task the frame's queue gives it, which a test cannot
// choose from outside, so the body's own script hands the bridge the same message at each moment: while the
// body is still parsed, before its pictures; once it is parsed but before DOMContentLoaded (readystatechange
// to interactive fires first); and once the page has loaded. A canvas reads the whole body as it sets up, its
// start waiting on every picture still loading, so while the body is parsed the bridge sets nothing up and
// gives no picture a stop.
const KEYS_AT = (() => {
  const hand = `function hand() { window.keysLanded = document.readyState; dispatchEvent(new MessageEvent("message", { source: parent, data: ${JSON.stringify({ fm: FRAME_BRIDGE_VERSION, ...KEYS })} })); }`;
  return {
    loading: `${hand} hand();`,
    interactive: `${hand} document.addEventListener("readystatechange", function () { if (document.readyState === "interactive") hand(); });`,
    complete: `${hand} addEventListener("load", hand);`,
  };
})();

test.for(["loading", "interactive", "complete"] as const)(
  "a canvas's pictures take no stop when the keys message lands at readyState %s",
  async (moment) => {
    const stops = () => inFrame(() => document.querySelectorAll("img[tabindex]").length, null);
    for (const stamp of [STAMP, null]) {
      await mounted(stamp, KEYS_AT[moment]);
      await expect
        .poll(() => inFrame(() => (window as { keysLanded?: string }).keysLanded ?? null, null))
        .toBe(moment);
      expect(await inFrame(() => (window as { midParse?: unknown }).midParse, null)).toEqual({
        state: "loading",
        canvas: false,
        stops: 0,
      });
      // A body that is no canvas, handed the same message at the same moment, gives every picture its stop.
      if (stamp) expect(await stops()).toBe(0);
      else await expect.poll(stops).toBe(PICTURES);
    }
  },
);

test("start reading opens at the tapped picture at reading size; fit opens at the whole width", async () => {
  await mounted({ ...STAMP, at: { picture: 1 } });
  expect(await zoom()).toBe(1);
  // The picture sits 56 points under the top, left of the page 16 points before it.
  const after = await rect("after");
  expect(after.top).toBeCloseTo(56, 0);
  expect(after.left).toBeCloseTo(16, 0);

  await mounted({ ...STAMP, start: "fit", at: { picture: 1 } });
  const width = await inFrame(() => document.documentElement.scrollWidth, null);
  const fitted = await zoom();
  // The whole width of the page fits the phone's width.
  expect(fitted).toBeLessThan(1);
  expect(width).toBeLessThanOrEqual(PHONE_WIDTH + 1);
  expect(width).toBeGreaterThanOrEqual(PHONE_WIDTH - 1);
});

test("arrows pan, Shift pans further, + - 0 F zoom, and a key typed in a field is left alone", async () => {
  await mounted(STAMP);
  const before = await scroll();
  await press("ArrowDown");
  expect((await scroll()).y - before.y).toBe(48);
  await press("ArrowDown", true);
  expect((await scroll()).y - before.y).toBe(48 + 240);
  await press("ArrowRight");
  expect((await scroll()).x - before.x).toBe(48);

  await press("+");
  expect(await zoom()).toBeCloseTo(1.25, 5);
  await press("-");
  await press("-");
  expect(await zoom()).toBeCloseTo(0.8, 5);
  await press("0");
  expect(await zoom()).toBe(1);
  await press("F");
  const fitted = await zoom();
  expect(fitted).toBeLessThan(0.5);
  expect(await inFrame(() => document.documentElement.scrollWidth, null)).toBeLessThanOrEqual(
    PHONE_WIDTH + 1,
  );

  await press("0");
  const resting = await scroll();
  await press("ArrowDown", false, "field");
  await press("+", false, "field");
  expect(await scroll()).toEqual(resting);
  expect(await zoom()).toBe(1);
});

test("Escape in a canvas is offered to the card to close it", async () => {
  const heard = await mounted(STAMP);
  await press("Escape");
  await expect.poll(() => heard.some((message) => message.type === "escape")).toBe(true);
});

test("the map draws a block per picture and line and a box for the view; a tap on it jumps there", async () => {
  await mounted(STAMP);
  const drawn = await inFrame(() => {
    const map = document.querySelector("[data-inf-canvas-map]") as SVGSVGElement;
    return {
      pictures: map.querySelectorAll("rect.p").length,
      blocks: map.querySelectorAll("rect.b").length,
      views: map.querySelectorAll("rect.v").length,
      hidden: map.getAttribute("aria-hidden"),
    };
  }, null);
  expect(drawn.pictures).toBe(8);
  expect(drawn.blocks).toBeGreaterThan(5);
  expect(drawn).toMatchObject({ views: 1, hidden: "true" });

  // A tap at the foot of the map is the foot of the page.
  const end = await inFrame(() => {
    const map = document.querySelector("[data-inf-canvas-map]") as SVGSVGElement;
    const at = map.getBoundingClientRect();
    map.dispatchEvent(
      new PointerEvent("pointerdown", {
        bubbles: true,
        clientX: at.left + at.width / 2,
        clientY: at.bottom - 1,
        pointerId: 1,
        isPrimary: true,
      }),
    );
    return new Promise<{ y: number; max: number }>((done) =>
      requestAnimationFrame(() =>
        done({
          y: window.scrollY,
          max: document.documentElement.scrollHeight - window.innerHeight,
        }),
      ),
    );
  }, null);
  expect(end.y).toBeGreaterThan(end.max * 0.8);
});

test("a group of pictures at their own size is a row with its caption under it", async () => {
  await mounted(STAMP);
  const first = await rect("g1");
  const second = await rect("g2");
  const caption = await rect("gcap");
  expect(first.width).toBe(SHOT_WIDTH);
  // Side by side with a small gap, not after a blank stretch as wide as the group.
  expect(second.left - (first.left + first.width)).toBeLessThan(24);
  expect(second.top).toBe(first.top);
  expect(caption.top).toBeGreaterThanOrEqual(first.top + SHOT_HEIGHT);
  expect(caption.left).toBe(first.left);
  // A third picture stays in the row, and a group marked new keeps its New tag with three in a row too.
  const third = await rect("g3");
  expect(third.top).toBe(first.top);
  expect(third.left).toBeGreaterThan(second.left + SHOT_WIDTH);
  const fresh = await Promise.all(["n1", "n2"].map((id) => rect(id)));
  expect(fresh[1]?.top).toBe(fresh[0]?.top);
  expect(
    await inFrame(() => {
      const tag = getComputedStyle(document.getElementById("fresh") as Element, "::before");
      return `${tag.content} ${tag.display}`;
    }, null),
  ).toMatch(/^"New" (?!none)/);
});

test("after a zoom key the map is redrawn for the new page, so its box and jumps stay true", async () => {
  await mounted(STAMP);
  // Read in the same turn as the key, before any later resize could redraw the map for it.
  const zoomed = await inFrame(() => {
    document.body.dispatchEvent(
      new KeyboardEvent("keydown", { key: "-", bubbles: true, cancelable: true }),
    );
    const map = document.querySelector("[data-inf-canvas-map]") as SVGSVGElement;
    const [, , width, height] = (map.getAttribute("viewBox") as string).split(" ").map(Number);
    const at = map.getBoundingClientRect();
    map.dispatchEvent(
      new PointerEvent("pointerdown", {
        bubbles: true,
        clientX: at.left + at.width / 2,
        clientY: at.bottom - 1,
        pointerId: 1,
        isPrimary: true,
      }),
    );
    return {
      pageWidth: Number.parseFloat(document.documentElement.style.width),
      pageHeight: Number.parseFloat(document.documentElement.style.height),
      mapWidth: width as number,
      mapHeight: height as number,
      boxWidth: Number((map.querySelector("rect.v") as Element).getAttribute("width")),
      viewWidth: (window.visualViewport as VisualViewport).width,
      y: window.scrollY,
      max: document.documentElement.scrollHeight - window.innerHeight,
    };
  }, null);
  // The map covers the page as it is now, its box is the view, and a tap at its foot reaches the page's foot.
  expect(zoomed.mapWidth).toBe(zoomed.pageWidth);
  expect(zoomed.mapHeight).toBe(zoomed.pageHeight);
  // A classic scrollbar (the Linux runner's) narrows the view below the frame's 393 points; a phone's overlay one does not.
  expect(zoomed.boxWidth).toBe(zoomed.viewWidth);
  expect(zoomed.boxWidth).toBeLessThanOrEqual(PHONE_WIDTH);
  expect(zoomed.boxWidth).toBeGreaterThanOrEqual(PHONE_WIDTH - 20);
  expect(zoomed.y).toBeGreaterThan(zoomed.max * 0.8);
});

test("map off draws no map", async () => {
  await mounted({ ...STAMP, map: false });
  expect(await inFrame(() => document.querySelector("[data-inf-canvas-map]"), null)).toBeNull();
});

test("the frame tells the host which block the view rests on, and where a block is", async () => {
  const heard = await mounted(STAMP);
  await expect.poll(() => settledViews(heard).length).toBeGreaterThan(0);
  const first = settledViews(heard).at(-1) as Heard;
  expect(first.blocks).toBeGreaterThan(8);
  // Panned so the last heading is a third of the way down the view, it is the nearest block.
  await inFrame(() => {
    const end = document.getElementById("end") as Element;
    window.scrollTo(0, end.getBoundingClientRect().top + window.scrollY - window.innerHeight * 0.3);
    return new Promise((done) => requestAnimationFrame(done));
  }, null);
  await expect.poll(() => (settledViews(heard).at(-1) as Heard).block).not.toBe(first.block);
  const rest = settledViews(heard).at(-1) as Heard;
  // The host asks where that block is and hears the place of the heading, measured by its id.
  host.ask(rest.block as number);
  await expect.poll(() => heard.find((message) => message.type === "canvas-block-at")).toBeTruthy();
  const place = heard.find((message) => message.type === "canvas-block-at") as Heard;
  const heading = await inFrame(
    () => (document.getElementById("end") as Element).getBoundingClientRect().top + window.scrollY,
    null,
  );
  expect(place.top).toBe(heading);
  expect(place.seq).toBe(1);
});

test("a hosted canvas follows what its host says is in view and asks the host to move", async () => {
  const heard = await mounted({ ...STAMP, hosted: true, at: { picture: 1 } });
  const page = await inFrame(() => document.documentElement.getBoundingClientRect().height, null);
  // The phone's web view pinched to twice the size and rests two thirds down the page.
  const top = Math.round(page * 0.66);
  host.show({ left: 100, top, width: 340, height: 300, scale: 2 });
  await expect
    .poll(() =>
      inFrame(() => {
        const box = document.querySelector("[data-inf-canvas-map] rect.v") as SVGRectElement;
        return [box.getAttribute("x"), box.getAttribute("y"), box.getAttribute("width")].join(",");
      }, null),
    )
    .toBe(`100,${top},340`);

  // The start asks the host to place the view first; the tap's ask is the one after it.
  const scrolls = () => heard.filter((message) => message.type === "canvas-scroll");
  await expect.poll(() => scrolls().length).toBeGreaterThan(0);
  // The start asks for the tapped picture 16 points from the left and 56 above it, in page points.
  const target = await rect("after");
  expect(scrolls()[0]?.left as number).toBeCloseTo(target.left - 16, 0);
  expect(scrolls()[0]?.top as number).toBeCloseTo(target.top - 56, 0);
  const before = scrolls().length;
  // The page's size reaches the host before the first ask to move, so the host has a page to scroll.
  const order = heard.map((message) => message.type);
  const sized = heard.find(
    (message) => message.type === "canvas-view" && typeof message.height === "number",
  ) as Heard;
  expect(order.indexOf("canvas-view")).toBeLessThan(order.indexOf("canvas-scroll"));
  expect(sized.height).toBe(Math.ceil(page));
  expect(sized.width as number).toBeGreaterThan(0);

  // A tap at the foot of the map asks the host for the foot of the page, centred on the tap.
  await inFrame(() => {
    const map = document.querySelector("[data-inf-canvas-map]") as SVGSVGElement;
    const at = map.getBoundingClientRect();
    map.dispatchEvent(
      new PointerEvent("pointerdown", {
        bubbles: true,
        clientX: at.left + at.width / 2,
        clientY: at.bottom - 1,
        pointerId: 1,
        isPrimary: true,
      }),
    );
  }, null);
  await expect.poll(() => scrolls().length).toBeGreaterThan(before);
  const asked = scrolls().at(-1) as Heard;
  expect(asked.top as number).toBeGreaterThan(page - 300);
  expect(asked.top as number).toBeLessThanOrEqual(page);

  // An arrow pans 48 screen points, which are 24 points of a page the web view shows at twice the size.
  const beforeKeys = scrolls().length;
  await press("ArrowRight");
  await expect.poll(() => scrolls().length).toBeGreaterThan(beforeKeys);
  expect(scrolls().at(-1)?.left as number).toBeCloseTo(100 + 24, 0);
  expect(scrolls().at(-1)?.top as number).toBeCloseTo(top, 0);

  // Zooming in a quarter keeps the middle of the view (270, top + 150) in the middle of it.
  const beforeZoom = scrolls().length;
  await press("+");
  await expect.poll(() => scrolls().length).toBeGreaterThan(beforeZoom);
  expect(scrolls().at(-1)?.left as number).toBeCloseTo(270 * 1.25 - 170, 0);
  expect(scrolls().at(-1)?.top as number).toBeCloseTo((top + 150) * 1.25 - 150, 0);

  // Fitting the width fits what is in view: 340 frame points, which the web view then magnifies.
  const beforeFit = scrolls().length;
  await press("f");
  const wide = await inFrame(() => Math.max(750, document.body.scrollWidth), null);
  await expect.poll(() => scrolls().length).toBeGreaterThan(beforeFit);
  expect(await zoom()).toBeCloseTo(340 / wide, 2);
  // The same middle stays in view at the fitted zoom, never left of the page.
  expect(scrolls().at(-1)?.left as number).toBeCloseTo(
    Math.max(0, (270 / 1.25) * (340 / wide) - 170),
    0,
  );
  expect(scrolls().at(-1)?.top as number).toBeCloseTo(
    Math.max(0, ((top + 150) / 1.25) * (340 / wide) - 150),
    0,
  );

  // The place the view rests on is read against what the host says is in view.
  host.show({
    left: 0,
    top: await inFrame(
      () =>
        (document.getElementById("last") as Element).getBoundingClientRect().top +
        window.scrollY -
        40,
      null,
    ),
    width: 340,
    height: 300,
    scale: 2,
  });
  await expect.poll(() => settledViews(heard).at(-1)?.block).toBeGreaterThan(0);
  host.ask(settledViews(heard).at(-1)?.block as number);
  await expect.poll(() => heard.find((message) => message.type === "canvas-block-at")).toBeTruthy();
  const place = heard.find((message) => message.type === "canvas-block-at") as Heard;
  const last = await inFrame(
    () => (document.getElementById("last") as Element).getBoundingClientRect().top + window.scrollY,
    null,
  );
  expect(place.top as number).toBeCloseTo(last, 0);
});

// FORK-468: a host may tell the same view many times while the view rests; a repeat is not a move, so the block the view
// rests on is still reported.
test("a host that repeats the view it rests on still gets the block it rests on", async () => {
  const heard = await mounted({ ...STAMP, hosted: true, at: { picture: 1 } });
  const resting = {
    left: 0,
    top: await inFrame(
      () =>
        (document.getElementById("last") as Element).getBoundingClientRect().top +
        window.scrollY -
        40,
      null,
    ),
    width: 340,
    height: 300,
    scale: 2,
  };
  // The view rests at the top first, so the block told next can only be a new one.
  host.show({ ...resting, top: 0 });
  await expect.poll(() => settledViews(heard).at(-1)?.block, { timeout: 3000 }).toBeDefined();
  const first = settledViews(heard).at(-1)?.block as number;
  const repeat = setInterval(() => host.show(resting), 50);
  try {
    await expect
      .poll(() => settledViews(heard).at(-1)?.block, { timeout: 3000 })
      .toBeGreaterThan(first);
  } finally {
    clearInterval(repeat);
  }
});

/** FORK-468's approved plan: Before and After sit side by side at their own size on the canvas. */
const PAIR = `
  <table data-inf-compare id="pair">
    <thead><tr><th>Before</th><th>After</th></tr></thead>
    <tbody><tr>
      <td><img id="pb" width="${SHOT_WIDTH}" height="${SHOT_HEIGHT}" alt="Before" src="${shot("Before")}"></td>
      <td><img id="pa" width="${SHOT_WIDTH}" height="${SHOT_HEIGHT}" alt="After" src="${shot("After")}"></td>
    </tr></tbody>
  </table>
  <figure data-inf-compare id="figpair">
    <img id="fb" width="${SHOT_WIDTH}" height="${SHOT_HEIGHT}" alt="Before" src="${shot("Before")}">
    <img id="fa" width="${SHOT_WIDTH}" height="${SHOT_HEIGHT}" alt="After" src="${shot("After")}">
    <figcaption>${WORDS}</figcaption>
  </figure>`;

test("a Before and After pair in a canvas stays two pictures side by side at their own size", async () => {
  await mounted(STAMP, undefined, PAIR);
  // The slider's stage would draw the pair as one split picture and take a sideways drag.
  const drawn = await inFrame(async () => {
    await Promise.all(Array.from(document.images, (each) => each.decode()));
    for (let frame = 0; frame < 3; frame++)
      await new Promise((done) => requestAnimationFrame(done));
    return document.querySelector("[data-inf-compare-drawn]") !== null;
  }, null);
  expect(drawn).toBe(false);
  const before = await rect("pb");
  const after = await rect("pa");
  expect(before.width).toBe(SHOT_WIDTH);
  expect(after.width).toBe(SHOT_WIDTH);
  expect(after.left).toBeGreaterThanOrEqual(before.left + SHOT_WIDTH);
  // The figure form, which the card rules tell a writer to use, stands side by side too.
  const figureBefore = await rect("fb");
  const figureAfter = await rect("fa");
  expect(figureBefore.width).toBe(SHOT_WIDTH);
  expect(figureAfter.left).toBeGreaterThanOrEqual(figureBefore.left + SHOT_WIDTH);
  expect(figureAfter.top).toBe(figureBefore.top);
});

/** FORK-468's approved plan: pinch zoom from the whole width to four times, wherever the fingers land. */
test("a second finger on the map is a pinch of the view, so the map does not jump", async () => {
  await mounted(STAMP);
  const moved = await inFrame(() => {
    const map = document.querySelector("[data-inf-canvas-map]") as SVGSVGElement;
    const at = map.getBoundingClientRect();
    const before = window.scrollY;
    map.dispatchEvent(
      new PointerEvent("pointerdown", {
        bubbles: true,
        clientX: at.left + at.width / 2,
        clientY: at.bottom - 1,
        pointerId: 2,
        isPrimary: false,
      }),
    );
    return new Promise<boolean>((done) =>
      requestAnimationFrame(() => done(window.scrollY !== before)),
    );
  }, null);
  expect(moved).toBe(false);
});

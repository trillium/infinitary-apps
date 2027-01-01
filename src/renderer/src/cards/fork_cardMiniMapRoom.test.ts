import type { Card } from "@shared/cards";
import { describe, expect, it } from "vitest";
import { entryView, type ViewFacts } from "../app/stage/entryView";
import { requestedCardWidth, shownCardSize } from "./cardGeometry";
import {
  MAP_ROOM,
  mapViewBox,
  pressedArea,
  shownMapRoom,
  withMapRoom,
} from "./fork_cardMiniMapRoom";

/**
 * Intent (the captain's answer to how a Wide card makes room for its mini-map: "Put it behind a
 * configuration setting"): while Card mini-map and Grow wide cards to fit the mini-map are both
 * on, an undragged card at the Wide size asks for 920 px in place of 800, as far as the window
 * allows, and its body is still told it is wide, since the map takes the added room. A thread
 * open beside it leaves it what the window has left. A dragged, regular or full card, and any
 * card with either switch off, is sized as before.
 */

function card(width: Card["width"]): Card {
  return {
    id: "card-plan",
    author: "firstmate",
    priority: 10,
    title: "The release plan", // i18n-exempt: not shown, test data
    meta: "firstmate",
    body: "<p>Ship on Tuesday.</p>",
    actions: [],
    status: "ready",
    createdAt: 1_765_000_000_000,
    ...(width ? { width } : {}),
  };
}

function facts(windowWidth: number, extra: Partial<ViewFacts> = {}): ViewFacts {
  return {
    layout: { windowWidth, left: 0, right: 0, railsWidth: 0, panelsWidth: 0 },
    threads: {},
    closedThreadIds: [],
    cardDrags: {},
    defaultCardSize: "usual",
    ...extra,
  };
}

describe("a Wide card growing for its mini-map", () => {
  it("asks for the map's room on top of 800 px, and for nothing on any other card", () => {
    expect(MAP_ROOM).toBe(120);
    expect(requestedCardWidth(withMapRoom({ width: "wide" }, MAP_ROOM))).toBe(920);
    // A card with no width is the default, Wide.
    expect(requestedCardWidth(withMapRoom({}, MAP_ROOM))).toBe(920);
    expect(requestedCardWidth(withMapRoom({ width: "wide", dragged: 700 }, MAP_ROOM))).toBe(700);
    expect(requestedCardWidth(withMapRoom({ width: "regular" }, MAP_ROOM))).toBe(560);
    expect(requestedCardWidth(withMapRoom({ width: "full" }, MAP_ROOM))).toBe(1_040);
    expect(requestedCardWidth(withMapRoom({ width: "wide" }, 0))).toBe(800);
    expect(requestedCardWidth(withMapRoom({ width: "wide" }, undefined))).toBe(800);
  });

  it("tells the body it is wide while the map holds the added room", () => {
    const wide = withMapRoom({ width: "wide" }, MAP_ROOM);
    expect(shownMapRoom(wide, 920)).toEqual({ mapRoom: 120 });
    expect(shownMapRoom(wide, 868)).toEqual({ mapRoom: 68 });
    expect(shownMapRoom(wide, 800)).toEqual({});
    expect(shownMapRoom(wide, 560)).toEqual({});
    expect(shownMapRoom({ width: "wide" }, 920)).toEqual({});
    const told = (shown: number) => shownCardSize(shown - (shownMapRoom(wide, shown).mapRoom ?? 0));
    expect(told(920)).toBe("wide");
    expect(told(868)).toBe("wide");
    expect(told(700)).toBe("wide");
    expect(told(560)).toBe("regular");
    // Without the map's room taken out, the grown card would read as Full.
    expect(shownCardSize(920)).toBe("full");
  });

  it("draws the card 920 px wide in a window with room, and as wide as a narrower window allows", () => {
    const roomy = entryView(card("wide"), undefined, facts(1_400, { wideCardMapRoom: MAP_ROOM }));
    expect(roomy).toMatchObject({ card: 920, width: 920, mapRoom: 120, folded: false });
    // 900 px of window less the stage's 32 px of air.
    const tight = entryView(card("wide"), undefined, facts(900, { wideCardMapRoom: MAP_ROOM }));
    expect(tight).toMatchObject({ card: 868, mapRoom: 68 });
    const held = entryView(card("wide"), undefined, facts(820, { wideCardMapRoom: MAP_ROOM }));
    expect(held.card).toBe(788);
    expect(held.mapRoom).toBeUndefined();
  });

  it("gives a thread open beside it its column first, and grows by what the window has left", () => {
    const reply = { id: 1, cardId: "card-plan", who: "captain" as const, text: "When?", at: 1 }; // i18n-exempt: not shown, test data
    const on = { wideCardMapRoom: MAP_ROOM, threads: { "card-plan": [reply] } };
    // 1,200 px less the stage's 32 px of air and the thread's 360 px.
    expect(entryView(card("wide"), undefined, facts(1_200, on))).toMatchObject({
      home: "beside",
      card: 808,
      thread: 360,
      mapRoom: 8,
    });
    expect(entryView(card("wide"), undefined, facts(1_400, on))).toMatchObject({
      home: "beside",
      card: 920,
      thread: 360,
      mapRoom: 120,
    });
  });

  it("keeps 800 px with a switch off, and leaves a regular, a full and a dragged card alone", () => {
    const off = entryView(card("wide"), undefined, facts(1_400));
    expect(off.card).toBe(800);
    expect(off.mapRoom).toBeUndefined();
    const on = { wideCardMapRoom: MAP_ROOM };
    expect(entryView(card("regular"), undefined, facts(1_400, on))).toMatchObject({ card: 560 });
    expect(entryView(card("full"), undefined, facts(1_400, on))).toMatchObject({ card: 1_040 });
    const dragged = entryView(
      card("wide"),
      undefined,
      facts(1_400, { ...on, cardDrags: { "card-plan": 700 } }),
    );
    expect(dragged.card).toBe(700);
    expect(dragged.mapRoom).toBeUndefined();
    expect(entryView(card("regular"), undefined, facts(1_400, on)).mapRoom).toBeUndefined();
  });
});

describe("the mini-map's box over the part in view", () => {
  it("marks the part in view at the drawing's scale while that part is on the drawing", () => {
    // A 2,000 px body drawn 400 px tall, 500 px of it in view from 300 px down.
    expect(mapViewBox(300, 500, 0.2, 400)).toEqual({ top: 60, height: 100 });
    expect(mapViewBox(1_500, 500, 0.2, 400)).toEqual({ top: 300, height: 100 });
  });

  it("ends with the drawing when the body is taller than the drawing made from its last read", () => {
    // The drawing was made of a 600 px body, 120 px tall; the body has since grown to 700 px, all in view.
    expect(mapViewBox(0, 700, 0.2, 120)).toEqual({ top: 0, height: 120 });
    // Scrolled past what the drawing holds, the box keeps no height rather than a negative one.
    expect(mapViewBox(650, 700, 0.2, 120)).toEqual({ top: 130, height: 0 });
  });
});

/**
 * Intent (the captain's "it isnt suppose to take up horizontal room, it is suppose to be sitting z
 * layer above partially opaque"): a map lying over a card's words takes the presses on it, but not
 * those meant for a link, button or field it covers, which the person could press nowhere else.
 */
describe("what a map over the card's words presses", () => {
  const whole = "M0 0H112V300H0Z";

  it("leaves a button under the map to the pointer, at its place while the body is scrolled", () => {
    // The map's left edge is 600 px into the body; the button stands 20 px inside it, 40 px under the view's top.
    expect(pressedArea(300, [[620, 540, 60, 24]], { left: 600, top: 500 })).toBe(
      `path(evenodd, "${whole}M20 40H80V64H20Z")`,
    );
  });

  it("keeps a row whose larger part stands beside the map, and one scrolled out of its height", () => {
    const row = [100, 540, 604, 40] as const;
    const below = [620, 820, 60, 24] as const;
    expect(pressedArea(300, [row, below], { left: 600, top: 500 })).toBe(
      `path(evenodd, "${whole}")`,
    );
  });

  it("leaves one hole for an icon's link inside its button, and for a control listed twice", () => {
    const button = [620, 540, 60, 24] as const;
    const icon = [630, 544, 16, 16] as const;
    expect(pressedArea(300, [button, icon, button], { left: 600, top: 500 })).toBe(
      `path(evenodd, "${whole}M20 40H80V64H20Z")`,
    );
  });
});

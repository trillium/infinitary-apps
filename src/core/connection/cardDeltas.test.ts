import { cardSchema } from "@shared/cards";
import { describe, expect, it } from "vitest";
import { seededRandom } from "../../../tests/helpers/seededRandom";
import { CardsHeld, CardsWritten } from "./cardDeltas";

const card = (n: number, title = `Harbour card ${n}`) =>
  JSON.parse(
    JSON.stringify(
      cardSchema.parse({
        id: `card-harbour-${n}`,
        title,
        author: "firstmate",
        priority: 15,
        meta: "First mate",
        body: "<p>High water at the outer mark, and the pilot boat waiting.</p>",
        actions: [],
        status: "ready",
        createdAt: 1000 + n,
        seen: true,
      }),
    ),
  );

/**
 * SCR-1887, part 3: any card change resent the whole card list to every window. The home writes
 * a delta, the window's link makes it whole again.
 */
describe("the card list as what changed", () => {
  it("sends the whole list first, then only the card that changed, and a window rebuilds the list", () => {
    const written = new CardsWritten();
    const held = new CardsHeld();
    const first = [card(1), card(2), card(3)];
    expect(written.delta(10, first)).toBeUndefined();
    written.whole(10, first);
    held.whole(10, first);

    const second = [card(1), card(2, "Tide turns at six"), card(3)];
    const delta = written.delta(11, second);
    expect(delta).toEqual({
      after: 10,
      order: ["card-harbour-1", "card-harbour-2", "card-harbour-3"],
      changed: [card(2, "Tide turns at six")],
    });
    expect(held.apply(11, delta)).toEqual(second);
  });

  it("carries a card's removal and a new order in the order alone", () => {
    const written = new CardsWritten();
    const held = new CardsHeld();
    const first = [card(1), card(2), card(3)];
    written.whole(1, first);
    held.whole(1, first);
    const second = [card(3), card(1)];
    const delta = written.delta(2, second);
    expect(delta?.changed).toEqual([]);
    expect(held.apply(2, delta)).toEqual(second);
  });

  it("refuses a delta that does not follow the push the window holds, or names a card it lacks", () => {
    const held = new CardsHeld();
    expect(held.apply(2, { after: 1, order: [], changed: [] })).toBeUndefined();
    held.whole(1, [card(1)]);
    expect(held.apply(3, { after: 2, order: ["card-harbour-1"], changed: [] })).toBeUndefined();
    expect(held.apply(2, { after: 1, order: ["card-harbour-9"], changed: [] })).toBeUndefined();
    expect(held.apply(2, { after: "1", order: [], changed: [] })).toBeUndefined();
    // A refused delta leaves the held list as it was.
    expect(held.apply(2, { after: 1, order: ["card-harbour-1"], changed: [] })).toEqual([card(1)]);
  });

  it("goes whole when a card has no id to follow it by", () => {
    const written = new CardsWritten();
    written.whole(1, [card(1)]);
    expect(written.delta(2, [card(1), { title: "no id" }])).toBeUndefined();
  });

  it("gives the window the very list the home wrote, over every sequence of edits", () => {
    const random = seededRandom(0x5c21887);
    const written = new CardsWritten();
    const held = new CardsHeld();
    let list = [card(1), card(2), card(3), card(4)];
    written.whole(0, list);
    held.whole(0, list);
    let next = 5;
    for (let seq = 1; seq <= 300; seq++) {
      const copy = [...list];
      const edit = Math.floor(random() * 4);
      const at = Math.floor(random() * Math.max(1, copy.length));
      if (edit === 0 && copy.length) copy.splice(at, 1);
      else if (edit === 1) copy.splice(at, 0, card(next++));
      else if (edit === 2 && copy.length)
        copy[at] = card(Number(copy[at].id.slice(13)), `Retitled ${seq}`);
      else if (copy.length > 1) copy.push(copy.splice(at, 1)[0]);
      list = copy;
      const delta = written.delta(seq, list);
      expect(delta).toBeDefined();
      expect(held.apply(seq, delta)).toEqual(list);
    }
  });
});

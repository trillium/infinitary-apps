import { describe, expect, it } from "vitest";
import { AT_REST, type Reading, type Room, readRoom } from "./fork_readingRoom";

// FORK-1560, the captain: "The card title and stuff don't need to remain at the top once we scroll down", by the
// iPhone's rule (FORK-734, `PhoneBarsRecedeTests`). The readings are the captain's 1,571 x 985 window: a 650 px body
// over 2,000 px of words, 967 px once the bars leave, with 107 px of rows above the words.

const reading = (top: number, over: Partial<Reading> = {}): Reading => ({
  scroller: "body",
  top,
  room: 650,
  range: 1350,
  filler: 107,
  ...over,
});

const read = (room: Room, tops: number[], over: Partial<Reading> = {}): Room =>
  tops.reduce((at, top) => readRoom(at, reading(top, over)), room);

describe("the bars of a maximized card", () => {
  it("leave once the person has scrolled 24 px down and past the rows above the words", () => {
    expect(read(AT_REST, [100, 112, 124, 130]).away).toBe(true);
  });

  it("stay after a short scroll", () => {
    expect(read(AT_REST, [200, 206, 212, 218]).away).toBe(false);
  });

  it("stay while the rows above the words are still in sight, and leave once they have scrolled off", () => {
    const near = read(AT_REST, [0, 30, 60]);
    expect(near.away).toBe(false);
    expect(read(near, [110]).away).toBe(true);
  });

  it("come back after 24 px of scrolling up", () => {
    const away = read(AT_REST, [200, 300, 500]);
    expect(read(away, [490, 470]).away).toBe(false);
  });

  it("stay away through a short way back up", () => {
    expect(read(read(AT_REST, [200, 300, 500]), [490]).away).toBe(true);
  });

  it("stay away when taking them away moved the reading, as the room they leave changes", () => {
    const away = read(AT_REST, [1200, 1260, 1350]);
    expect(read(away, [1180, 1180], { room: 967, range: 1180 }).away).toBe(true);
  });

  it("come back at the top of the card", () => {
    const away = read(AT_REST, [200, 300, 500]);
    expect(readRoom(away, reading(40, { room: 967, range: 1033 })).away).toBe(false);
  });

  it("stay away through a bounce past the end", () => {
    const away = read(AT_REST, [1250, 1350, 1410]);
    expect(read(away, [1410, 1380, 1350]).away).toBe(true);
  });

  it("never leave a card that fits whole", () => {
    expect(read(AT_REST, [0, 20, 40, 60], { range: 0, filler: 0 }).away).toBe(false);
  });

  it("start the count again on another body", () => {
    const some = read(AT_REST, [200, 220]);
    expect(read(some, [400, 410], { scroller: "thread" }).away).toBe(false);
  });
});

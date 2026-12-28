import { afterEach, expect, test } from "vitest";
import { placeFramedHats } from "../../src/renderer/src/hats/hatFrames";
import { trackFrame } from "../../src/renderer/src/plugins/frames/frameFocus";

/**
 * Intent: docs/live-prototype-security.md, "Hats in a card": a point a page
 * answers is only a claim, so a forged or stale answer never draws a hat
 * outside the part of the frame that shows.
 */

afterEach(() => document.body.replaceChildren());

test("a point outside the frame's visible part draws no hat, and one inside draws it", async () => {
  const frame = document.createElement("iframe");
  frame.style.cssText = "position:fixed;left:100px;top:100px;width:200px;height:100px;border:0";
  document.body.append(frame);
  const stop = trackFrame({ current: frame }, {
    hatsPlace: async () => [
      [10, 20],
      [5000, 20],
      [10, -500],
    ],
  } as never);
  try {
    const line = { fontPx: 16, inFrame: { frame, seq: 1, index: 0, scale: 1, writable: 0 } };
    const hat = {
      hatRange: { start: { character: 0 } },
      token: {
        editor: { id: "window" },
        text: "word",
        offsets: { start: 0, end: 4 },
        range: { start: { character: 0 } },
      },
      hatStyle: "default",
      grapheme: { text: "w" },
    };
    const placed = await placeFramedHats([
      { hat, line },
      { hat, line },
      { hat, line },
    ] as never);
    expect(placed).toHaveLength(1);
    expect([placed[0]?.x, placed[0]?.y]).toEqual([110, 120]);
  } finally {
    stop();
  }
});

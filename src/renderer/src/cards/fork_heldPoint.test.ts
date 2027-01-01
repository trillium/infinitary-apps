import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { pointNow, type Reading } from "../app/fork_screenPlace";
import { framePressed } from "../plugins/frames/fork_framePress";
import { holdPoint, releaseHeldPoint } from "./fork_heldPoint";
import { keepMagazinePlace } from "./fork_magazineReadingAnchor";

// Intent (FORK-844, the captain's ask): "control the position of the card on the screen ... is it
// maximized? ... are you 50% down the card?", in one move: a card maximized and sent halfway stays
// halfway while its words reflow at the new width (docs/screens.md, "Scroll").

/** A card's body as the browser reports it: 720 px in view of the 2,600 px its words take in one column. */
class Body extends EventTarget {
  scrollTop = 0;
  clientHeight = 720;
  scrollHeight = 2600;
  children = [];
  querySelector() {
    return null;
  }
  getBoundingClientRect() {
    return { top: 80 };
  }
}

let resized: () => void;
const drawn = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  vi.stubGlobal("window", new EventTarget());
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(said: () => void) {
        resized = said;
      }
      observe() {}
      disconnect() {
        resized = () => {};
      }
    },
  );
});
afterEach(() => {
  releaseHeldPoint();
  vi.unstubAllGlobals();
});

describe("a point a program scrolled the card to", () => {
  async function halfway() {
    const body = new Body();
    const scroller = body as unknown as HTMLElement;
    const reading = { entry: scroller, scroller } as Reading;
    await holdPoint(scroller, () => pointNow(reading, { fraction: 0.5 }));
    expect(body.scrollTop).toBe(1300);
    return body;
  }
  /** The frame draws its words in two columns and the body takes their height. */
  async function reflow(body: Body, scrollHeight: number) {
    body.scrollHeight = scrollHeight;
    resized();
    await drawn();
  }

  it("stays halfway down as the card's words take another height, twice", async () => {
    const body = await halfway();
    await reflow(body, 1800);
    expect(body.scrollTop).toBe(900);
    await reflow(body, 2000);
    expect(body.scrollTop).toBe(1000);
  });

  it("wins over the part the frame kept from before the change of size", async () => {
    const body = await halfway();
    const frame = {
      closest: () => body,
      getBoundingClientRect: () => ({ top: 80 - body.scrollTop }),
    };
    keepMagazinePlace(frame as unknown as HTMLIFrameElement, 240);
    await drawn();
    expect(body.scrollTop).toBe(1300);
  });

  it("is let go once the person scrolls on, which over the card's frame is heard only as the scroll", async () => {
    const body = await halfway();
    body.scrollTop = 1500;
    body.dispatchEvent(new Event("scroll"));
    await reflow(body, 1800);
    expect(body.scrollTop).toBe(1500);
  });

  it("is let go at a key or click in the card's frame", async () => {
    const body = await halfway();
    framePressed();
    await reflow(body, 1800);
    expect(body.scrollTop).toBe(1300);
  });
});

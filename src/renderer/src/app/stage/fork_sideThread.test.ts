import { describe, expect, it } from "vitest";
import { sideThreadFits, sideThreadOpens } from "./fork_sideThread";

// Intent: FORK-1519's approved plan, part chat-beside - a maximized card keeps
// at least 800 px beside the thread: a 1,192 px window at Size 100%, docked
// panels counted.
describe("a maximized card's thread column before any message", () => {
  it("opens at 1,192 px and not at 1,191 px with no panel docked", () => {
    expect(sideThreadFits(1191, 0)).toBe(false);
    expect(sideThreadFits(1192, 0)).toBe(true);
  });

  it("counts a docked panel's room against the card", () => {
    // 400 px of rails in 1,600 px leave a 1,200 px stage, which keeps the
    // docks: 1,200 - 32 - 360 = 808 px beside the thread.
    expect(sideThreadFits(1600, 400)).toBe(true);
    // 10 px more leave 1,190 px: 798 px beside the thread.
    expect(sideThreadFits(1600, 410)).toBe(false);
    // Rails that would leave under a Full card's room fold, and the whole window is the stage.
    expect(sideThreadFits(1600, 600)).toBe(true);
  });

  it("needs the switch, a maximized card and a card that takes replies", () => {
    const on = {
      on: true,
      maximized: true,
      replyable: true,
      chatFirst: false,
      past: false,
      empty: true,
      layout: { windowWidth: 1400, panelsWidth: 0 },
    };
    expect(sideThreadOpens(on)).toBe(true);
    expect(sideThreadOpens({ ...on, on: false })).toBe(false);
    expect(sideThreadOpens({ ...on, maximized: false })).toBe(false);
    expect(sideThreadOpens({ ...on, replyable: false })).toBe(false);
  });

  it("leaves a Chat-first card and a past card to their own threads", () => {
    const on = {
      on: true,
      maximized: true,
      replyable: true,
      chatFirst: false,
      past: false,
      empty: true,
      layout: { windowWidth: 1400, panelsWidth: 0 },
    };
    expect(sideThreadOpens({ ...on, chatFirst: true })).toBe(false);
    expect(sideThreadOpens({ ...on, past: true })).toBe(false);
  });

  it("leaves a card with messages to its own thread", () => {
    expect(
      sideThreadOpens({
        on: true,
        maximized: true,
        replyable: true,
        chatFirst: false,
        past: false,
        empty: false,
        layout: { windowWidth: 1400, panelsWidth: 0 },
      }),
    ).toBe(false);
  });
});

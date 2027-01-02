import { afterEach, describe, expect, it } from "vitest";
import {
  asAPagePress,
  pagePressAsksDevices,
  pagePressesAskDevicesWhen,
  pagePressHeld,
  pagePressWasHeld,
} from "./fork_pagePress";

// Intent: the fork's Page approvals part of the plan the captain approved for
// "I can do all the consent things from any device that I determine is a part
// of my network": a web view page's request is marked where the web view
// hands it to the core, so a person check it reaches is left unasked on the
// first mate's computer, "behind a Settings switch on by default". This file
// holds the mark itself: which work carries it, and what the switch turns off.
afterEach(() => pagePressesAskDevicesWhen(() => true));

describe("the mark on a web view page's request", () => {
  it("is carried by the page's request through its awaits, and by nothing outside it", async () => {
    expect(pagePressAsksDevices()).toBe(false);
    expect(pagePressHeld()).toBe(false);
    const inside = await asAPagePress(async () => {
      await new Promise((done) => setTimeout(done, 0));
      return pagePressAsksDevices();
    });
    expect(inside).toBe(true);
    expect(pagePressAsksDevices()).toBe(false);
  });

  it("notes a person check left unasked for that request only", async () => {
    const [held, other] = await Promise.all([
      asAPagePress(async () => {
        const before = pagePressWasHeld();
        const left = pagePressHeld();
        await Promise.resolve();
        return { before, left, after: pagePressWasHeld() };
      }),
      asAPagePress(async () => {
        await Promise.resolve();
        return pagePressWasHeld();
      }),
    ]);
    expect(held).toEqual({ before: false, left: true, after: true });
    expect(other).toBe(false);
    expect(pagePressWasHeld()).toBe(false);
  });

  it("leaves nothing unasked once the switch is off, and again holds it when turned back on", () => {
    let on = false;
    pagePressesAskDevicesWhen(() => on);
    expect(
      asAPagePress(() => [pagePressAsksDevices(), pagePressHeld(), pagePressWasHeld()]),
    ).toEqual([false, false, false]);
    on = true;
    expect(
      asAPagePress(() => [pagePressAsksDevices(), pagePressHeld(), pagePressWasHeld()]),
    ).toEqual([true, true, true]);
  });
});

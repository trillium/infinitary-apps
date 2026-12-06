/**
 * What each view shows the captain (docs/devices.md, "What is in front of the
 * captain"): one newest report per surface, kept in memory, and gone with the
 * surface's connection.
 */
import type { FrontReport } from "@shared/viewFront";
import { describe, expect, it } from "vitest";
import { asAView } from "../askedFromAView";
import type { BrowserViewer } from "../browser/browserViews";
import { FrontSurfaces, HOME_SURFACE } from "./frontSurfaces";

const PHONE = "device-phone";

const card = (cardId: string, over: Partial<FrontReport> = {}): FrontReport => ({
  shows: { kind: "card", cardId, lifecycleId: "life-1", offerId: "offer-1" },
  inFront: true,
  here: true,
  touchedAt: 1_000,
  via: "window",
  ...over,
});

describe("FrontSurfaces", () => {
  it("keeps the newest report of the window here and of a phone, and drops the phone's at its disconnect", () => {
    let clock = 10;
    const front = new FrontSurfaces({ now: () => clock });
    front.reportAsker(card("card-window"));
    clock = 20;
    asAView(() => front.reportAsker(card("card-phone", { via: "window" })), { view: PHONE });
    clock = 30;
    asAView(() => front.reportAsker(card("card-phone-2", { inFront: false, touchedAt: 5_000 })), {
      view: PHONE,
    });

    expect(
      front.all().map((row) => [row.surface, row.report.shows, row.since, row.change]),
    ).toEqual([
      [
        HOME_SURFACE,
        { kind: "card", cardId: "card-window", lifecycleId: "life-1", offerId: "offer-1" },
        10,
        1,
      ],
      [
        PHONE,
        { kind: "card", cardId: "card-phone-2", lifecycleId: "life-1", offerId: "offer-1" },
        30,
        3,
      ],
    ]);

    expect(front.drop(PHONE)).toBe(true);
    expect(front.all().map((row) => row.surface)).toEqual([HOME_SURFACE]);
    expect(front.change()).toBe(4);
    expect(front.drop(PHONE)).toBe(false);
    expect(front.change()).toBe(4);
  });

  it("moves no number for a repeated report, and a touch alone keeps since", () => {
    let clock = 10;
    const front = new FrontSurfaces({ now: () => clock });
    expect(front.report(HOME_SURFACE, card("card-a"))).toBe(true);
    clock = 50;
    expect(front.report(HOME_SURFACE, card("card-a"))).toBe(false);
    expect(front.change()).toBe(1);
    expect(front.report(HOME_SURFACE, card("card-a", { touchedAt: 2_000 }))).toBe(true);
    const [row] = front.all();
    expect([row?.since, row?.change, row?.report.touchedAt]).toEqual([10, 2, 2_000]);
  });

  it("lets a window that is not in front say so without taking the front from the one that is", () => {
    const front = new FrontSurfaces({ now: () => 1 });
    front.report(HOME_SURFACE, card("card-a", { source: "window-1" }));
    expect(front.report(HOME_SURFACE, card("card-b", { inFront: false, source: "window-2" }))).toBe(
      false,
    );
    expect(front.all()[0]?.report.shows).toMatchObject({ cardId: "card-a" });
    expect(front.report(HOME_SURFACE, card("card-a", { inFront: false, source: "window-1" }))).toBe(
      true,
    );
    expect(front.all()[0]?.report.inFront).toBe(false);
  });

  it("forgets a window's report when its viewer goes, so a window that died without saying so holds no row", () => {
    const front = new FrontSurfaces({ now: () => 1 });
    const gone: (() => void)[] = [];
    const viewer = (): BrowserViewer => ({
      show: () => {},
      onGone: (listener) => gone.push(listener),
    });
    const [first, second] = [viewer(), viewer()];
    front.report(HOME_SURFACE, card("card-a"), first);
    front.report(HOME_SURFACE, card("card-b", { inFront: false }), second);
    expect(front.all()[0]?.report.shows).toMatchObject({ cardId: "card-a" });

    gone[0]?.();
    expect(front.all()[0]?.report).toMatchObject({ inFront: false, shows: { cardId: "card-b" } });
    gone[1]?.();
    expect(front.all()).toEqual([]);
    expect(front.change()).toBe(3);
  });

  it("tells apart two windows on one shared connection and forgets both when it goes", () => {
    const front = new FrontSurfaces({ now: () => 1 });
    let gone: () => void = () => {};
    const door: BrowserViewer = { show: () => {}, onGone: (listener) => (gone = listener) };
    front.report(HOME_SURFACE, card("card-a", { source: "window-1" }), door);
    front.report(HOME_SURFACE, card("card-b", { inFront: false, source: "window-2" }), door);
    expect(front.all()[0]?.report.shows).toMatchObject({ cardId: "card-a" });
    front.report(HOME_SURFACE, card("card-a", { inFront: false, source: "window-1" }), door);
    expect(front.all()[0]?.report).toMatchObject({ inFront: false, source: "window-1" });
    gone();
    expect(front.all()).toEqual([]);
  });

  it("forgets one window's entry when it is reported gone, whatever it said last", () => {
    const front = new FrontSurfaces({ now: () => 1 });
    const door: BrowserViewer = { show: () => {}, onGone: () => {} };
    front.report(HOME_SURFACE, card("card-main", { inFront: false, source: "main" }), door);
    front.report(HOME_SURFACE, card("card-panel", { via: "panel", source: "panel-1" }), door);
    expect(front.all()[0]?.report.shows).toMatchObject({ cardId: "card-panel" });
    front.report(HOME_SURFACE, card("card-panel", { source: "panel-1", gone: true }), door);
    expect(front.all()[0]?.report).toMatchObject({ via: "window", shows: { cardId: "card-main" } });
    front.report(HOME_SURFACE, card("card-main", { source: "main", gone: true }), door);
    expect(front.all()).toEqual([]);
  });
});

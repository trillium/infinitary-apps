import type { ScreenPicture } from "@shared/channels/ownWindow";
import type { WindowAsk } from "@shared/windowAsks";
import { describe, expect, it } from "vitest";
import { solidPng } from "../../../tests/helpers/images";
import type { BrowserViewer } from "../browser/browserViews";
import { ViewWindows } from "../viewWindows";
import { screenPictures } from "./screenPictures";
import { Screens } from "./screens";

/**
 * FORK-861: "take a screenshot of the card that's presently being viewed ...
 * the application running on the MacBook". The core asks the window of the
 * computer a screen is on for its picture, and a screen that cannot take
 * one says why at once. The real screen record and window asks; the
 * connections the asks travel over are stood in by `liveToView`.
 */

const MACBOOK = { id: "dev-macbook", name: "MacBook Pro", system: "macos" as const };
const IPHONE = { id: "dev-iphone", name: "Field iPhone", system: "ios" as const };

/** A connection to the first mate, as the screen record keeps it: it takes no picture itself. */
const connection = (): BrowserViewer => ({ show: () => {}, onGone: () => {} });

/** The release card's window, drawn at its real size on a Retina MacBook and scaled to the cap. */
const DRAWN: ScreenPicture = { ...solidPng(30, 120, 200), width: 1600, height: 1000 };

type Window = { changes: string[]; answer?: (ask: WindowAsk) => unknown };

/**
 * The first mate's screens and the windows it asks: each device's window
 * lists the contract changes its hello listed and answers an ask the way
 * its app does, or not at all. `waits` hears each wait, and runs it out
 * when `expire` is set.
 */
function firstMate(windows: Record<string, Window>, expire = false) {
  const screens = new Screens({
    devices: () => [MACBOOK, IPHONE],
    homeName: () => "Office Mac mini",
    now: () => 1_797_000_000_000,
    send: () => {},
  });
  const asked: { deviceId: string; change: string; ask: WindowAsk }[] = [];
  const waits: number[] = [];
  const viewWindows: ViewWindows = new ViewWindows({
    liveToView: (deviceId, _channel, payload, change) => {
      const window = windows[deviceId];
      if (!window?.changes.includes(change)) return false;
      const ask = payload as WindowAsk;
      asked.push({ deviceId, change, ask });
      if (window.answer) {
        const answer = window.answer(ask);
        queueMicrotask(() =>
          viewWindows.answered(
            ask.id,
            answer,
            deviceId === "local" ? { kind: "captain" } : { kind: "captain", view: deviceId },
          ),
        );
      }
      return true;
    },
    wait: (ms, then) => {
      waits.push(ms);
      if (expire) queueMicrotask(then);
    },
  });
  return { screens, asked, waits, picture: screenPictures(screens, viewWindows) };
}

const pictures = { ok: true, result: DRAWN };

describe("a picture of a screen as it is drawn now", () => {
  it("asks the window of the computer the screen is on, and answers its picture with the screen's row", async () => {
    const home = firstMate({
      "dev-macbook": { changes: ["window-asks", "screen-pictures"], answer: () => pictures },
    });
    home.screens.shown(connection(), "dev-macbook", {
      screen: "window-macbook",
      card: "card-release",
      visible: true,
    });

    const taken = await home.picture("window-macbook");

    expect(taken.picture).toEqual(DRAWN);
    expect(taken.view).toMatchObject({
      screen: "window-macbook",
      on: "MacBook Pro",
      kind: "window",
      card: "card-release",
    });
    expect(
      home.asked.map(({ deviceId, change, ask }) => [deviceId, change, ask.channel, ask.args]),
    ).toEqual([["dev-macbook", "screen-pictures", "inf:window:picture", ["window-macbook"]]]);
  });

  it("asks this computer's own window over its local connection for a screen of its own", async () => {
    const home = firstMate({
      local: { changes: ["window-asks", "screen-pictures"], answer: () => pictures },
    });
    home.screens.shown(connection(), undefined, {
      screen: "window-office",
      card: null,
      visible: true,
    });

    const taken = await home.picture("window-office");

    expect(taken.view.on).toBe("Office Mac mini");
    expect(home.asked.map((one) => one.deviceId)).toEqual(["local"]);
  });

  it("takes the picture from a window that reports to this first mate itself, asking no connection", async () => {
    const home = firstMate({});
    const ownWindow: BrowserViewer = { ...connection(), picture: async () => DRAWN };
    home.screens.shown(ownWindow, undefined, {
      screen: "window-office",
      card: "card-release",
      visible: true,
    });

    expect((await home.picture("window-office")).picture).toEqual(DRAWN);
    expect(home.asked).toEqual([]);
  });

  it("refuses a phone and a window from before screen pictures at once, never waiting for an answer", async () => {
    const home = firstMate({
      "dev-iphone": { changes: ["window-asks"] },
      "dev-macbook": { changes: ["window-asks"] },
    });
    home.screens.shown(connection(), "dev-iphone", {
      screen: "phone-field",
      card: "card-release",
      visible: true,
    });
    home.screens.shown(connection(), "dev-macbook", {
      screen: "window-macbook",
      card: "card-release",
      visible: true,
    });

    // No wait ever runs out here: a refusal that waited would never settle.
    await expect(home.picture("phone-field")).rejects.toThrow(
      "The Infinitary app on Field iPhone does not take pictures of its screen yet; only a desktop window does",
    );
    await expect(home.picture("window-macbook")).rejects.toThrow(
      "Infinitary's window on MacBook Pro runs a build from before screen pictures, so it cannot take one; update Infinitary there, then ask again",
    );
    expect(home.asked).toEqual([]);
  });

  it("says when the window did not send its picture in time, and passes on the window's own refusal", async () => {
    const silent = firstMate(
      { "dev-macbook": { changes: ["window-asks", "screen-pictures"] } },
      true,
    );
    silent.screens.shown(connection(), "dev-macbook", {
      screen: "window-macbook",
      card: null,
      visible: false,
    });
    await expect(silent.picture("window-macbook")).rejects.toThrow(
      "Infinitary's window on MacBook Pro did not send its picture within 10 seconds; screens says whether it is still up",
    );
    expect(silent.waits).toEqual([10_000]);

    const refusing = firstMate({
      "dev-macbook": {
        changes: ["window-asks", "screen-pictures"],
        answer: () => ({
          ok: false,
          message: "No Infinitary window on this computer shows screen window-macbook now",
        }),
      },
    });
    refusing.screens.shown(connection(), "dev-macbook", {
      screen: "window-macbook",
      card: null,
      visible: true,
    });
    await expect(refusing.picture("window-macbook")).rejects.toThrow(
      "No Infinitary window on this computer shows screen window-macbook now",
    );
  });

  it("refuses a screen that is not up", async () => {
    const home = firstMate({});
    await expect(home.picture("window-gone")).rejects.toThrow(
      "No screen window-gone; screens lists the screens up now",
    );
  });
});

import { WINDOW_ASK_WORDS } from "@shared/windowAsks";
import { describe, expect, it } from "vitest";
import { LOCAL_CLIENT } from "./connection/connection";
import type { ViewWindows } from "./viewWindows";
import { resolveScreen, windowRunChannels } from "./windowRunChannels";

/**
 * `window run --on` reaches the screen it names (the approved plan for
 * driving every Infinitary screen): this computer's window by default, a
 * computer by its name, a phone, or the web view's page; a screen that is not
 * connected is answered at once, and a word naming no screen is the caller's
 * mistake.
 */
const devices = [
  { id: "mini", name: "Mini", system: "darwin" },
  { id: "pocket", name: "Pocket", system: "ios" },
  { id: "slate", name: "Slate", system: "android" },
];

type Asked = { window: { deviceId: string; name: string }; channel: string; args: unknown[] };

function channels(options: { live?: Set<string>; result?: unknown } = {}) {
  const asked: Asked[] = [];
  const windows = {
    ask: async (window: Asked["window"], channel: string, args: unknown[]) => {
      asked.push({ window, channel, args });
      if (options.live && !options.live.has(window.deviceId))
        throw new Error(WINDOW_ASK_WORDS.noWindow(window.name));
      return { result: options.result ?? { ran: true, message: "ran" } };
    },
  } as unknown as ViewWindows;
  return {
    asked,
    ...windowRunChannels(windows, { devices: () => devices, ownName: () => "Studio" }),
  };
}

describe("which screen a run is for", () => {
  it("names this computer's window with no word, here or this computer's own name", () => {
    for (const on of [undefined, "here", "Studio"])
      expect(resolveScreen(on, devices, "Studio").device.deviceId, String(on)).toBe(LOCAL_CLIENT);
  });

  it("names another computer by its name, the one iPhone as iphone, and a phone by phone:<name>", () => {
    expect(resolveScreen("mini", devices, "Studio").device.deviceId).toBe("mini");
    expect(resolveScreen("iphone", devices, "Studio").device.deviceId).toBe("pocket");
    expect(resolveScreen("phone:slate", devices, "Studio").device.deviceId).toBe("slate");
  });

  it("names the web view's page through this computer's window", () => {
    expect(resolveScreen("browser", devices, "Studio")).toMatchObject({
      device: { deviceId: LOCAL_CLIENT },
      forwardTo: "browser",
    });
  });

  it("refuses a word that names no connected screen", () => {
    expect(() => resolveScreen("toaster", devices, "Studio")).toThrow(/not a screen/);
    expect(() => resolveScreen("phone:nobody", devices, "Studio")).toThrow(/not a screen/);
  });
});

describe("running a command on a screen", () => {
  it("asks this computer's window with the command alone when nothing else is named", async () => {
    const core = channels();
    await core["inf:window:run"]("cards.next");
    expect(core.asked).toEqual([
      {
        window: { deviceId: LOCAL_CLIENT, name: "this computer" },
        channel: "inf:window:run",
        args: ["cards.next"],
      },
    ]);
  });

  it("asks another computer's window with the screen and the target", async () => {
    const core = channels();
    await core["inf:window:run"]("cards.go-to", false, "mini", "card-1");
    expect(core.asked[0]).toMatchObject({
      window: { deviceId: "mini" },
      args: ["cards.go-to", false, "here", "card-1"],
    });
  });

  it("sends a browser run to this computer's window to forward", async () => {
    const core = channels();
    await core["inf:window:run"]("cards.next", false, "browser");
    expect(core.asked[0]?.args).toEqual(["cards.next", false, "browser"]);
  });

  it("says Infinitary is not open on a screen with no live connection, at once", async () => {
    const core = channels({ live: new Set([LOCAL_CLIENT]) });
    expect(await core["inf:window:run"]("cards.next", false, "iphone")).toMatchObject({
      ran: false,
      why: "closed",
      message: "Infinitary is not open on iphone.",
    });
    expect(await core["inf:window:run"]("cards.next", false, "mini")).toMatchObject({
      why: "closed",
      message: "Infinitary is not open on mini.",
    });
  });

  it("says an id, a target for a command that takes none, and a screen no screen has are the caller's mistakes", async () => {
    const core = channels();
    expect(await core["inf:window:run"]("nothing.here")).toMatchObject({
      ran: false,
      why: "unknown",
    });
    expect(await core["inf:window:run"]("cards.next", false, "here", "card-1")).toMatchObject({
      why: "unknown",
    });
    expect(await core["inf:window:run"]("cards.next", false, "toaster")).toMatchObject({
      why: "unknown",
    });
    expect(core.asked).toEqual([]);
  });

  it("lists a screen's commands, and refuses a screen that is not open in words", async () => {
    const core = channels({ result: { commands: [{ id: "cards.next", label: "Next card" }] } });
    expect((await core["inf:window:commands"]("mini")).commands).toHaveLength(1);
    const shut = channels({ live: new Set() });
    await expect(shut["inf:window:commands"]("mini")).rejects.toThrow(
      "Infinitary is not open on mini.",
    );
  });
});

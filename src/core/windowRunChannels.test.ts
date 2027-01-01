import type { ShellEffect } from "@shared/cards";
import { encodeMove, SCREEN_MOVES } from "@shared/fork_screenMoves";
import { SCREEN_VIEW } from "@shared/fork_screenView";
import { PAGE_SCREENS } from "@shared/screens";
import { WINDOW_ASK_WORDS } from "@shared/windowAsks";
import {
  WINDOW_RUN_PHONE_CHANGE,
  WINDOW_RUN_SCREENS_CHANGE,
  WINDOW_RUN_WORDS,
} from "@shared/windowRun";
import { describe, expect, it } from "vitest";
import { LOCAL_CLIENT } from "./connection/connection";
import { contractChange } from "./connection/contractChanges";
import type { PageRuns } from "./fork_pageRuns";
import { NoWindow, type ViewWindows } from "./viewWindows";
import { openHere, openWindowOn, resolveScreen, windowRunChannels } from "./windowRunChannels";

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

type Asked = {
  window: { deviceId: string; name: string };
  channel: string;
  args: unknown[];
  change?: string;
};

function channels(options: { live?: Set<string>; result?: unknown } = {}) {
  const asked: Asked[] = [];
  const windows = {
    ask: async (
      window: Asked["window"],
      channel: string,
      args: unknown[],
      _changes?: unknown,
      asking?: { change?: string },
    ) => {
      asked.push({ window, channel, args, ...(asking?.change ? { change: asking.change } : {}) });
      if (options.live && !options.live.has(window.deviceId))
        throw new NoWindow(WINDOW_ASK_WORDS.noWindow(window.name));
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

  // The review of the commands work: a computer or phone answers to its own name as well as the
  // one it shows, as every other place that names a device does (deviceNamed).
  it("names a computer or a phone by its own name too, and refuses a name two of them share", () => {
    const named = [
      { id: "mini", name: "Build box", ownName: "Mini", system: "darwin" },
      { id: "slate", name: "Tablet", ownName: "Slate", system: "android" },
    ];
    expect(resolveScreen("mini", named, "Studio").device.deviceId).toBe("mini");
    expect(resolveScreen("build box", named, "Studio").device.deviceId).toBe("mini");
    expect(resolveScreen("phone:slate", named, "Studio").device.deviceId).toBe("slate");
    const twins = [
      { id: "mini-1", name: "Mini", system: "darwin" },
      { id: "mini-2", name: "Spare", ownName: "Mini", system: "darwin" },
    ];
    expect(() => resolveScreen("mini", twins, "Studio")).toThrow(
      "More than one computer or phone is named mini, so it is not one screen. Give one another name in Settings, Devices.",
    );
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

  // window-run-phone.md: a phone is asked only once it lists its own change, a computer on window-run-screens.
  it("asks a phone only if it lists window-run-phone and another computer only if it lists window-run-screens", async () => {
    const core = channels();
    await core["inf:window:run"]("cards.next", false, "iphone");
    await core["inf:window:run"]("cards.next", false, "phone:Slate");
    await core["inf:window:run"]("cards.next", false, "mini");
    await core["inf:window:run"]("cards.next");
    expect(core.asked.map((entry) => entry.change)).toEqual([
      WINDOW_RUN_PHONE_CHANGE,
      WINDOW_RUN_PHONE_CHANGE,
      WINDOW_RUN_SCREENS_CHANGE,
      undefined,
    ]);
    const listing = channels({ result: { commands: [] } });
    await listing["inf:window:commands"]("iphone");
    expect(listing.asked[0]?.change).toBe(WINDOW_RUN_PHONE_CHANGE);
  });

  it("sends a browser run to this computer's window to forward", async () => {
    const core = channels();
    await core["inf:window:run"]("cards.next", false, "browser");
    expect(core.asked[0]?.args).toEqual(["cards.next", false, "browser"]);
  });

  it("says Infinitary is not open there, or the window is older, when a screen has no live window", async () => {
    const core = channels({ live: new Set([LOCAL_CLIENT]) });
    expect(await core["inf:window:run"]("cards.next", false, "mini")).toEqual({
      ran: false,
      why: "closed",
      message: WINDOW_RUN_WORDS.notReached("mini"),
    });
    expect(await core["inf:window:run"]("cards.next", false, "phone:Pocket")).toMatchObject({
      why: "closed",
      message: WINDOW_RUN_WORDS.notReached("phone:Pocket"),
    });
  });

  it("says Infinitary is not open at once for the browser or a window with no page, and for a phone that is not connected", async () => {
    const noPage = windowRunChannels(
      {
        ask: async (_window: unknown, _channel: string, args: unknown[]) => {
          throw new Error(
            args.includes("browser") ? WINDOW_RUN_WORDS.noBrowser : WINDOW_RUN_WORDS.noPage,
          );
        },
      } as unknown as ViewWindows,
      { devices: () => devices, ownName: () => "Studio" },
    );
    expect(await noPage["inf:window:run"]("cards.next", false, "browser")).toEqual({
      ran: false,
      why: "closed",
      message: "Infinitary is not open on a browser.",
    });
    expect(await noPage["inf:window:run"]("cards.next")).toEqual({
      ran: false,
      why: "closed",
      message: "Infinitary is not open on this computer.",
    });
    const none = windowRunChannels(
      { ask: async () => ({ result: {} }) } as unknown as ViewWindows,
      {
        devices: () => [],
        ownName: () => "Studio",
      },
    );
    expect(await none["inf:window:run"]("cards.next", false, "iphone")).toEqual({
      ran: false,
      why: "closed",
      message: WINDOW_RUN_WORDS.notOpen("iphone"),
    });
  });

  it("sends a dry run's fifth word to the window", async () => {
    const core = channels();
    await core["inf:window:run"]("cards.done", false, "mini", undefined, true);
    expect(core.asked[0]?.args).toEqual(["cards.done", false, "here", undefined, true]);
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

  it("lists a screen's commands, says an unknown screen as the caller's mistake, and a screen with no window in words", async () => {
    const core = channels({ result: { commands: [{ id: "cards.next", label: "Next card" }] } });
    expect((await core["inf:window:commands"]("mini")).commands).toHaveLength(1);
    expect(await core["inf:window:commands"]("toaster")).toEqual({
      commands: [],
      unknownScreen: WINDOW_RUN_WORDS.noScreen("toaster"),
    });
    const shut = channels({ live: new Set() });
    await expect(shut["inf:window:commands"]("mini")).rejects.toThrow(
      WINDOW_RUN_WORDS.notReached("mini"),
    );
  });
});

/**
 * The review of FORK-663: a connected program's press on a button that opens a page does what the
 * captain's click does, in the window on the first mate's own computer.
 */
describe("opening what a connected program's press opens", () => {
  const effect: ShellEffect = { kind: "open", target: "subscriptions", addAccount: "anthropic" };

  it("hands it to this computer's window, and only to one whose build opens it", async () => {
    const asked: unknown[][] = [];
    const open = openHere({
      ask: async (...words: unknown[]) => {
        asked.push(words);
        return { result: { ran: true, message: "ran" } };
      },
    } as unknown as ViewWindows);

    expect(await open(null)).toMatchObject({ ran: true });
    expect(await open(effect)).toMatchObject({ ran: true });

    const here = expect.objectContaining({ deviceId: LOCAL_CLIENT });
    const knows = { change: "connector-every-button" };
    expect(asked).toEqual([
      [here, "inf:window:open", [null], undefined, knows],
      [here, "inf:window:open", [effect], undefined, knows],
    ]);
  });

  it("answers in words, never a failure, when the window is closed or the ask breaks off", async () => {
    const failing = (error: Error) =>
      openHere({ ask: () => Promise.reject(error) } as unknown as ViewWindows);

    expect(await failing(new NoWindow(WINDOW_ASK_WORDS.noWindow("this computer")))(null)).toEqual({
      ran: false,
      why: "closed",
      message: WINDOW_RUN_WORDS.notReached("this computer"),
    });
    expect(await failing(new Error("The page was refused."))(effect)).toEqual({
      ran: false,
      unsure: true,
      message: "The page was refused.",
    });
  });
});

// FORK-737 part 1: a step the captain asked for in words opens in the one
// window they spoke from, never in every window.
describe("opening an arrival on the captain's words", () => {
  const effect: ShellEffect = { kind: "open", target: "devices", section: "devices" };

  it("asks the one named computer's window and no other", async () => {
    const asked: { window: unknown; channel: unknown }[] = [];
    const open = openWindowOn({
      ask: async (window: unknown, channel: unknown) => {
        asked.push({ window, channel });
        return { result: { ran: true, message: "ran" } };
      },
    } as unknown as ViewWindows);
    expect(await open({ deviceId: "mini", name: "Mini" }, effect)).toMatchObject({ ran: true });
    expect(asked).toEqual([
      { window: { deviceId: "mini", name: "Mini" }, channel: "inf:window:open" },
    ]);
  });

  it("reports a window that was not there, so the answer never says Opened", async () => {
    const open = openWindowOn({
      ask: () => Promise.reject(new NoWindow(WINDOW_ASK_WORDS.noWindow("Mini"))),
    } as unknown as ViewWindows);
    expect(await open({ deviceId: "mini", name: "Mini" }, effect)).toEqual({
      ran: false,
      why: "closed",
      message: WINDOW_RUN_WORDS.notReached("Mini"),
    });
  });
});

// Source: FORK-1806 part page-screens: a run names a page or a window by its screen id; a page is
// answered in the process that serves the web view, a window by id goes to its own window alone.
describe("running a command on a screen by its id", () => {
  const screens = new Map<
    string,
    { kind: "window" | "phone" | "browser"; on: string; device: string | undefined }
  >([
    ["page-abc", { kind: "browser", on: "Studio", device: undefined }],
    ["page-remote", { kind: "browser", on: "Mini", device: "mini" }],
    ["window-phone", { kind: "phone", on: "Phone", device: "phone" }],
    ["phone-1f0c", { kind: "phone", on: "Pocket", device: "pocket" }],
    ["window-page", { kind: "browser", on: "Studio", device: undefined }],
    ["page-window", { kind: "window", on: "Studio", device: undefined }],
    ["window-mini", { kind: "window", on: "Mini", device: "mini" }],
    ["window-own", { kind: "window", on: "Studio", device: undefined }],
  ]);
  const known = (id: string) => screens.get(id);

  function withPages(served: PageRuns | null) {
    const asked: (Asked & { options?: unknown })[] = [];
    const windows = {
      ask: async (
        window: Asked["window"],
        channel: string,
        args: unknown[],
        _timeout?: unknown,
        options?: unknown,
      ) => {
        asked.push({ window, channel, args, options });
        return { result: { ran: true, message: "ran" } };
      },
    } as unknown as ViewWindows;
    return {
      asked,
      ...windowRunChannels(windows, {
        devices: () => devices,
        ownName: () => "Studio",
        known,
        pages: () => served,
      }),
    };
  }

  it("answers a page's run where the web view is served, asking no window", async () => {
    const seen: unknown[] = [];
    const core = withPages(async (ask) => {
      seen.push(ask);
      return ask.kind === "list" ? { commands: [] } : { ran: true, message: "ran" };
    });
    expect(await core["inf:window:run"]("cards.go-to", false, "page-abc", "card-1")).toEqual({
      ran: true,
      message: "ran",
    });
    expect(seen).toEqual([
      { kind: "run", command: "cards.go-to", screen: "page-abc", target: "card-1" },
    ]);
    expect(await core["inf:window:commands"]("page-abc")).toEqual({ commands: [] });
    expect(core.asked).toEqual([]);
  });

  it("sends the browser to this computer's window when this process serves no web view, as before", async () => {
    const core = withPages(null);
    await core["inf:window:run"]("cards.next", false, "browser");
    expect(core.asked[0]?.args).toEqual(["cards.next", false, "browser"]);
  });

  it("sends a window's run to that window's computer with its id, and its own computer's to this one", async () => {
    const core = withPages(null);
    await core["inf:window:run"]("cards.next", false, "window-mini");
    await core["inf:window:run"]("cards.next", false, "window-own");
    expect(core.asked).toMatchObject([
      { window: { deviceId: "mini" }, args: ["cards.next", false, "window-mini"] },
      { window: { deviceId: LOCAL_CLIENT }, args: ["cards.next", false, "window-own"] },
    ]);
  });

  // Source: FORK-1806 part screen-moves: a move is a window run whose target carries it.
  it("carries a screen move's target to a page this process serves, and asks another computer's window only if it lists screen-moves", async () => {
    const answered: unknown[] = [];
    const core = withPages(async (ask) => {
      answered.push(ask);
      return { ran: true, message: "ran" };
    });
    const target = '{"move":"place"}';
    await core["inf:window:run"]("screen.place", false, "page-abc", target);
    expect(answered).toEqual([
      { kind: "run", command: "screen.place", screen: "page-abc", target },
    ]);
    await core["inf:window:run"]("screen.place", false, "window-mini", target);
    expect(core.asked).toMatchObject([
      {
        window: { deviceId: "mini" },
        args: ["screen.place", false, "window-mini", target],
        options: { change: contractChange(SCREEN_MOVES) },
      },
    ]);
  });

  // Source: FORK-844: `show` and `scroll` name the phone by the id its screens row gives.
  it("carries a move to the phone a screens row names by its id, and one that sizes a card only if it lists screen-view", async () => {
    const core = withPages(null);
    const scroll = encodeMove({ move: "scroll", by: "claude", to: { fraction: 0.5 } });
    const size = encodeMove({ move: "show", by: "claude", card: "card-chart", maximized: true });
    await core["inf:window:run"]("screen.scroll", false, "phone-1f0c", scroll);
    await core["inf:window:run"]("screen.show", false, "phone-1f0c", size);
    expect(core.asked).toMatchObject([
      {
        window: { deviceId: "pocket" },
        args: ["screen.scroll", false, "here", scroll],
        options: { change: contractChange(SCREEN_MOVES) },
      },
      {
        window: { deviceId: "pocket" },
        args: ["screen.show", false, "here", size],
        options: { change: contractChange(SCREEN_VIEW) },
      },
    ]);
  });

  it("still refuses a target on a command that is no move and takes none", async () => {
    const core = withPages(null);
    expect(await core["inf:window:run"]("cards.next", false, "window-own", "x")).toMatchObject({
      ran: false,
      why: "unknown",
    });
  });

  it("asks the computer a page reported over, never this process's web view, and says the change it needs", async () => {
    const core = withPages(async () => {
      throw new Error("this process holds no such page");
    });
    await core["inf:window:run"]("cards.next", false, "page-remote");
    expect(core.asked).toMatchObject([
      {
        window: { deviceId: "mini" },
        channel: "inf:window:run",
        args: ["cards.next", false, "page-remote"],
        options: { change: contractChange(PAGE_SCREENS) },
      },
    ]);
  });

  it("says an id no screen has, or an id found under the other kind, is the caller's mistake", async () => {
    const core = withPages(null);
    for (const id of ["window-phone", "window-page", "page-window"])
      expect(await core["inf:window:run"]("cards.next", false, id)).toEqual({
        ran: false,
        why: "unknown",
        message: WINDOW_RUN_WORDS.noScreen(id),
      });
    expect(await core["inf:window:run"]("cards.next", false, "page-gone")).toEqual({
      ran: false,
      why: "unknown",
      message: WINDOW_RUN_WORDS.noScreen("page-gone"),
    });
    expect(await core["inf:window:commands"]("window-abc")).toEqual({
      commands: [],
      unknownScreen: WINDOW_RUN_WORDS.noScreen("window-abc"),
    });
    expect(core.asked).toEqual([]);
  });
});

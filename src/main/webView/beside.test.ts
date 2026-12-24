import { readdirSync } from "node:fs";
import { join } from "node:path";
import { commandReaches } from "@core/axi/commandDoor";
import { webViewHandlers } from "@core/dispatcher/webViewHandlers";
import { PROGRAM_ONLY_CHANNELS } from "@shared/ipc";
import { WEB_VIEW_OFF } from "@shared/webViewSetting";
import { describe, expect, it } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { besideWebViewControl } from "./beside";
import { createWebViewControl } from "./control";
import { TailnetName } from "./tailnetName";
import type { WebView } from "./webView";

/** One command's control answering through the core's handlers, and the window beside it asking them. */
function pair() {
  const dataDir = scratchDir("web-view-beside-");
  const started: string[] = [];
  const control = createWebViewControl({
    file: join(dataDir, "web-view.json"),
    launchWord: undefined,
    defaultOn: true,
    tailnetName: new TailnetName({
      nameOf: async () => "desk.tail1234.ts.net",
      addressesOf: async () => ["100.101.102.103"],
      now: () => 0,
    }),
    start: async (setting, reach) => {
      started.push(`${setting}/${reach}`);
      const web: WebView = {
        addresses: ["127.0.0.1:47624"],
        links: ["http://127.0.0.1:47624/#token=t"],
        phoneLink: null,
        token: "t",
        reach,
        clientLogs: () => [],
        activePage: () => undefined,
        dropKeyless: () => {},
        close: async () => {},
      };
      return web;
    },
  });
  const handlers = webViewHandlers({ webView: control });
  const window = besideWebViewControl({
    dataDir,
    defaultOn: true,
    ask: {
      state: async () => handlers["inf:run-web-view:state"](),
      set: async (on) => handlers["inf:run-web-view:set"](on),
      setReach: async (reach) => handlers["inf:run-web-view:reach"](reach),
      setKeyless: async (on) => handlers["inf:run-web-view:keyless"](on),
    },
  });
  return { dataDir, control, started, window };
}

describe("a window beside a command", () => {
  it("shows the command's links and reach and starts no web view of its own", async () => {
    const { control, started, window } = pair();
    await control.open();
    expect(await window.state()).toMatchObject({
      on: true,
      beside: true,
      reach: "full",
      links: ["http://127.0.0.1:47624/#token=t"],
    });
    expect(started).toEqual(["tailnet/full"]);
  });

  it("turns the command's web view off and on, and sets its reach, through the command", async () => {
    const { control, started, window } = pair();
    await control.open();
    expect(await window.set(false)).toMatchObject({ on: false, saved: false, beside: true });
    expect(control.state().on).toBe(false);
    expect(await window.set(true)).toMatchObject({ on: true });
    expect(await window.setReach("watch")).toMatchObject({ on: true, reach: "watch" });
    expect(started).toEqual(["tailnet/full", "tailnet/full", "tailnet/watch"]);
  });

  it("sets the command's no-link switch through the command, with its web view still running", async () => {
    const { control, started, window } = pair();
    await control.open();
    expect(await window.state()).toMatchObject({ keyless: true });
    expect(await window.setKeyless(false)).toMatchObject({
      on: true,
      keyless: false,
      beside: true,
    });
    expect(control.state().keyless).toBe(false);
    expect(started).toEqual(["tailnet/full"]);
  });

  it("keeps the links in the command's memory: only the saved choice is written", async () => {
    const { control, dataDir, window } = pair();
    await control.open();
    await window.set(false);
    await window.set(true);
    await window.setReach("watch");
    await window.setKeyless(false);
    await window.state();
    expect(readdirSync(dataDir, { recursive: true })).toEqual(["web-view.json"]);
  });

  it("says it is off, listening nowhere, while no command answers", async () => {
    const dataDir = scratchDir("web-view-beside-");
    const window = besideWebViewControl({
      dataDir,
      defaultOn: true,
      ask: {
        state: async () => {
          throw new Error("out of reach");
        },
        set: async () => {
          throw new Error("out of reach");
        },
        setReach: async () => {
          throw new Error("out of reach");
        },
        setKeyless: async () => {
          throw new Error("out of reach");
        },
      },
    });
    expect(await window.state()).toMatchObject({
      ...WEB_VIEW_OFF,
      saved: true,
      reach: "full",
      savedReach: "full",
      beside: true,
      keyless: true,
    });
    await expect(window.set(true)).rejects.toThrow("out of reach");
  });

  it("reads nothing saved as off and watching while no command answers, where the command serves only when asked", async () => {
    const outOfReach = async () => {
      throw new Error("out of reach");
    };
    const window = besideWebViewControl({
      dataDir: scratchDir("web-view-beside-"),
      defaultOn: false,
      ask: { state: outOfReach, set: outOfReach, setReach: outOfReach, setKeyless: outOfReach },
    });
    expect(await window.state()).toMatchObject({
      ...WEB_VIEW_OFF,
      saved: false,
      reach: "watch",
      savedReach: "watch",
      beside: true,
    });
  });
});

describe("the command's web view channels", () => {
  it("are asked only by the window's own program, never a page or a command", () => {
    for (const channel of [
      "inf:run-web-view:state",
      "inf:run-web-view:set",
      "inf:run-web-view:reach",
      "inf:run-web-view:keyless",
    ] as const) {
      expect(PROGRAM_ONLY_CHANNELS.has(channel)).toBe(true);
      expect(commandReaches(channel)).toBe(false);
    }
  });

  it("refuse where the process serves no web view", () => {
    const handlers = webViewHandlers({});
    expect(() => handlers["inf:run-web-view:state"]()).toThrow(/serves no web view/);
  });
});

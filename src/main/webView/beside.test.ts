import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { WEB_VIEW_OFF } from "@shared/webViewSetting";
import { afterEach, describe, expect, it } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { besideWebViewControl, statePublisher, watchAsks } from "./beside";
import { createWebViewControl } from "./control";
import type { WebView } from "./webView";

const stops: Array<() => void> = [];
afterEach(() => {
  for (const stop of stops.splice(0)) stop();
});

/** One command's control with its published state and ask watch, and the window beside it. */
function pair() {
  const dataDir = scratchDir("web-view-beside-");
  const publisher = statePublisher(dataDir);
  const started: string[] = [];
  const control = createWebViewControl({
    file: join(dataDir, "web-view.json"),
    launchSetting: undefined,
    defaultOn: true,
    start: async (setting, reach) => {
      started.push(`${setting}/${reach}`);
      const web: WebView = {
        addresses: ["127.0.0.1:47624"],
        links: ["http://127.0.0.1:47624/#token=t"],
        phoneLink: null,
        token: "t",
        reach,
        clientLogs: () => [],
        close: async () => {},
      };
      return web;
    },
    publish: (state) => publisher.write(state),
  });
  stops.push(watchAsks({ dataDir, control, publisher, intervalMs: 10 }));
  const window = besideWebViewControl({ dataDir, answerWaitMs: 2000 });
  return { dataDir, control, started, window };
}

describe("a window beside a command", () => {
  it("shows the command's links and reach and starts no web view of its own", async () => {
    const { control, started, window } = pair();
    await control.open();
    expect(window.state()).toMatchObject({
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

  it("says it is off, listening nowhere, when no command has published", () => {
    const dataDir = scratchDir("web-view-beside-");
    const window = besideWebViewControl({ dataDir });
    expect(window.state()).toMatchObject({
      ...WEB_VIEW_OFF,
      saved: true,
      reach: "full",
      savedReach: "full",
      beside: true,
    });
  });

  it("does not read a state a command that ended left behind as listening", () => {
    const dataDir = scratchDir("web-view-beside-");
    mkdirSync(join(dataDir, "web-view"));
    const dead = 2 ** 22 + 12345;
    writeFileSync(
      join(dataDir, "web-view", "state.json"),
      JSON.stringify({
        pid: dead,
        answered: null,
        state: { ...WEB_VIEW_OFF, on: true, links: ["http://127.0.0.1:47624/#token=old"] },
      }),
    );
    expect(besideWebViewControl({ dataDir }).state()).toMatchObject({ on: false, links: [] });
  });

  it("says the command did not answer, and leaves no ask behind", async () => {
    const dataDir = scratchDir("web-view-beside-");
    const window = besideWebViewControl({ dataDir, answerWaitMs: 150 });
    const state = await window.set(true);
    expect(state.problem).toMatch(/did not answer/);
    expect(existsSync(join(dataDir, "web-view", "ask.json"))).toBe(false);
  });
});

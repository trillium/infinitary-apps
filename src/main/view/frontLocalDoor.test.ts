import { rmSync } from "node:fs";
import type { BrowserViewer } from "@core/browser/browserViews";
import { startConnection } from "@core/connection/connection";
import { HOME_SURFACE } from "@core/devices/frontSurfaces";
import { type Core, startCore } from "@core/index";
import type { FrontReport } from "@shared/viewFront";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { fakeHost, waitFor } from "../../../tests/helpers/bootedCore";
import { claimedPort } from "../../../tests/helpers/claimedPort";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { LocalWindow } from "./localWindow";

vi.mock("@core/utilityQos", async (importOriginal) =>
  (await import("../../../tests/helpers/unclampedQos")).unclampedQos(importOriginal),
);

/**
 * The captain's "know which card is at the forefront of the web of the desktop application"
 * (docs/devices.md, "What is in front of the captain"), in the shell's home mode: the window
 * and the card panel reach a real core over the local door's one connection, a page that
 * ends without a last word and a redial of the connection leave the rows the code promises.
 */
describe("the window and the card panel report over the local door", () => {
  let userDataDir: string;
  let core: Core;
  let connection: ReturnType<typeof startConnection>;
  let window: LocalWindow;
  let door: string;

  const serve = async () => {
    const opened = startConnection({
      dispatch: core.dispatch,
      events: core.events,
      devices: core.services.devices,
      port: await claimedPort(),
      localDoor: door,
    });
    await opened.settled();
    return opened;
  };

  beforeAll(async () => {
    userDataDir = scratchDir("infinitary-front-local-door-");
    process.env.PI_OFFLINE = "1";
    core = await startCore(fakeHost(userDataDir).host);
    door = core.paths.localDoorDir;
    connection = await serve();
    window = new LocalWindow({ door, broadcast: () => {} });
    await window.ready(30_000);
  }, 90_000);

  afterAll(async () => {
    window?.close();
    await connection?.close();
    await core?.dispose();
    rmSync(userDataDir, { recursive: true, force: true });
  });

  const page = () => {
    const gone: (() => void)[] = [];
    const viewer: BrowserViewer = { show: () => {}, onGone: (listener) => gone.push(listener) };
    return {
      viewer,
      end: () => {
        for (const listener of gone.splice(0)) listener();
      },
    };
  };
  const report = (source: string, cardId: string, over: Partial<FrontReport>): FrontReport => ({
    shows: { kind: "card", cardId },
    inFront: true,
    here: true,
    touchedAt: null,
    via: "window",
    source,
    ...over,
  });
  const row = () =>
    core.services.frontSurfaces
      .all()
      .map((each) => [each.surface, each.report.shows, each.report.via, each.report.inFront]);

  it("shows the card in front, forgets a destroyed panel and a crashed window, and keeps the row across a redial", async () => {
    const main = page();
    const panel = page();
    await window.dispatch(
      "inf:view:front",
      [report("main", "card-main", { inFront: false })],
      main.viewer,
    );
    await window.dispatch(
      "inf:view:front",
      [report("panel-1", "card-panel", { via: "panel" })],
      panel.viewer,
    );
    expect(row()).toEqual([[HOME_SURFACE, { kind: "card", cardId: "card-panel" }, "panel", true]]);

    // The panel's window is destroyed after it leaves: its entry goes, not a report that outranks.
    panel.end();
    await waitFor(() => row()[0]?.[2] === "window", 10_000);
    expect(row()).toEqual([[HOME_SURFACE, { kind: "card", cardId: "card-main" }, "window", false]]);

    // The connection restarts and the window dials back: the first mate holds the row again.
    await connection.close();
    await waitFor(() => row().length === 0, 10_000);
    connection = await serve();
    await waitFor(() => row().length === 1, 30_000);
    expect(row()).toEqual([[HOME_SURFACE, { kind: "card", cardId: "card-main" }, "window", false]]);

    main.end();
    await waitFor(() => row().length === 0, 10_000);
  }, 120_000);
});

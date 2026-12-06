import { rmSync } from "node:fs";
import { CONNECTION_CLOSE } from "@shared/connection";
import type { FrontReport } from "@shared/viewFront";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  AT_FIRST_LAUNCH,
  fakeHost,
  serveConnection,
  waitFor,
} from "../../tests/helpers/bootedCore";
import { connectClient } from "../../tests/helpers/connectionClient";
import { scratchDir } from "../../tests/helpers/scratchDirs";
import type { startConnection } from "./connection/connection";
import { claimLink } from "./devices/dial";
import { HOME_SURFACE } from "./devices/frontSurfaces";
import { type Core, startCore } from "./index";

vi.mock("./utilityQos", async (importOriginal) =>
  (await import("../../tests/helpers/unclampedQos")).unclampedQos(importOriginal),
);

/**
 * The captain's "know which card is at the forefront ... of the desktop
 * application and also of the mobile phone" (docs/devices.md, "What is in
 * front of the captain"): the window here and a paired phone each report over
 * the real connection, the core keeps one row of each, and the phone's row
 * goes when its connection does.
 */
describe("what each view shows the captain", () => {
  let userDataDir: string;
  let core: Core;
  let connection: ReturnType<typeof startConnection>;
  let at: string;
  let detach: () => void;

  beforeAll(async () => {
    userDataDir = scratchDir("infinitary-core-view-front-");
    process.env.PI_OFFLINE = "1";
    core = await startCore(fakeHost(userDataDir).host);
    ({ connection, at } = await serveConnection(core));
    // The app's own connection is what the core hears devices through.
    detach = core.services.workDevices.attach(connection);
  }, 60_000);

  afterAll(async () => {
    detach?.();
    await connection?.close();
    await core?.dispose();
    rmSync(userDataDir, { recursive: true, force: true });
  });

  const report = (cardId: string, over: Partial<FrontReport> = {}): FrontReport => ({
    shows: { kind: "card", cardId, lifecycleId: "life-1", offerId: "offer-1" },
    inFront: true,
    here: true,
    touchedAt: 1_000,
    via: "window",
    ...over,
  });

  // Review of 0a20dd5: a report with no connection's view would be a row nothing forgets.
  it("refuses a report that comes with no window or connection to forget it", async () => {
    await expect(core.dispatch("inf:view:front", [report("card-orphan")])).rejects.toThrow(
      "Only a window says",
    );
    expect(core.services.frontSurfaces.all().map((row) => row.report.shows)).not.toContainEqual(
      expect.objectContaining({ cardId: "card-orphan" }),
    );
  });

  it("keeps the window's row and a phone's row apart, and drops the phone's at its disconnect", async () => {
    const { link } = await core.dispatch("inf:devices:invite", [{ kind: "mac", at }]);
    await connection.settled();
    const grant = await claimLink(link, { ...AT_FIRST_LAUNCH, name: "iPhone" });
    const phone = await connectClient(grant, { system: { system: "ios" } });
    const rows = () =>
      core.services.frontSurfaces.all().map((row) => [row.surface, row.report.shows]);

    const gone: (() => void)[] = [];
    const window = { show: () => {}, onGone: (listener: () => void) => gone.push(listener) };
    await core.dispatch("inf:view:front", [report("card-window")], { kind: "captain" }, window);
    await phone.invoke("inf:view:front", [report("card-phone")]);
    expect(rows()).toEqual([
      [
        HOME_SURFACE,
        { kind: "card", cardId: "card-window", lifecycleId: "life-1", offerId: "offer-1" },
      ],
      [
        grant.deviceId,
        { kind: "card", cardId: "card-phone", lifecycleId: "life-1", offerId: "offer-1" },
      ],
    ]);

    await phone.invoke("inf:view:front", [
      report("card-phone", { inFront: false, here: null, shows: { kind: "nothing" } }),
    ]);
    expect(core.services.frontSurfaces.all().map((row) => row.report.inFront)).toEqual([
      true,
      false,
    ]);

    // A window that dies without saying it left (a crash, no pagehide) holds no row either.
    for (const listener of gone) listener();
    await waitFor(() => core.services.frontSurfaces.all().length === 1, 10_000);
    expect(rows()[0]?.[0]).toBe(grant.deviceId);

    await core.dispatch("inf:devices:remove", [grant.deviceId]);
    expect(await phone.closed).toBe(CONNECTION_CLOSE.unpaired);
    await waitFor(() => core.services.frontSurfaces.all().length === 0, 10_000);
  }, 60_000);
});

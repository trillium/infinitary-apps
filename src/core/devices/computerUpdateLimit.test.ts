import { type DeviceView, deviceLabel } from "@shared/devices";
import { deviceUpdateCardId, updateComputerArg } from "@shared/deviceUpdateNudge";
import * as m from "@shared/i18n/messages.generated";
import { UPDATE_SAVE_LIMIT_MS } from "@shared/workUpdate";
import { afterEach, describe, expect, it, vi } from "vitest";
import { HOME_APP, stops, world } from "../../../tests/helpers/computerUpdateWorld";
import { keepCrewGroupsOff } from "../../../tests/helpers/crewGroupsOff";

keepCrewGroupsOff();

/**
 * The limit on saving a computer's crew's work before its update
 * (docs/devices.md, "Saving work before an update"), end to end from the
 * home's side over the real pairing and connection, as `computerUpdate.test.ts`.
 */

// Integration budget (docs/test-cohorts.md): real TLS on loopback, as
// `computerUpdate.test.ts`; a poll waits for a computer that crosses the
// connection and starts again (tests/helpers/waitWindow.ts).
vi.setConfig({ testTimeout: 10_000 });

afterEach(async () => {
  for (const stop of stops.splice(0).reverse()) await stop();
});

/**
 * A schedule that holds the save's limit until the test passes it
 * (`limits`), running every other wait on a timer.
 */
function heldLimit() {
  const limits: (() => void)[] = [];
  const schedule = (ms: number, run: () => void) => {
    if (ms !== UPDATE_SAVE_LIMIT_MS) {
      const timer = setTimeout(run, ms);
      return () => clearTimeout(timer);
    }
    limits.push(run);
    return () => {};
  };
  return { limits, schedule };
}

describe("a computer that runs work on another version of Firstmate", () => {
  // The captain's pick for every update: a computer's save is bounded at 2
  // minutes from here, and what still runs there is cut then.
  it("over the connection, cuts what still runs there once its save passes 2 minutes, and updates", async () => {
    const { limits, schedule } = heldLimit();
    const cuts: boolean[] = [];
    const at = await world({
      kept: true,
      schedule,
      pauseTasks: (_deviceId, { signal, waiting, cut }) =>
        new Promise((resolve) => {
          waiting(["Fix the footer"]);
          signal.addEventListener("abort", () => resolve("withdrawn"), { once: true });
          cut?.addEventListener(
            "abort",
            () => {
              cuts.push(true);
              resolve("saved");
            },
            { once: true },
          );
        }),
    });
    const before = at.start({ appVersion: "0.1.20" });
    await expect.poll(() => at.view()?.otherVersion?.updateBy).toBe("connection");

    const updating = at.computers.update(at.deviceId);
    await expect.poll(() => at.view()?.updateWork?.tasks).toEqual(["Fix the footer"]);
    expect(at.view()?.updateWork?.until).toBeTypeOf("number");
    expect(cuts).toEqual([]);
    expect(limits).toHaveLength(1);
    limits[0]?.();
    expect(await before.ended).toBe("updated");
    expect(cuts).toEqual([true]);
    expect(at.view()?.updateLetGo).toBeUndefined();
    at.start({ appVersion: HOME_APP });
    const updated = await updating;
    if ("asks" in updated) throw new Error("Update asked a question.");
    expect(updated.otherVersion).toBeUndefined();
  });
});

describe("a computer that connects on an older version than the home's", () => {
  // The fork's restored rule (INF-7992's approved plan): an update the app
  // starts by itself is let go at its limit, never cut, and its card then
  // says why and offers Update now, which runs the update with no wait.
  // The press from the card itself is tests/browser/devices-tab-let-go-release-card.test.tsx.
  it("whose update by itself passes its save's limit is let go, never cut, and Update now on its card updates with no wait", async () => {
    const { limits, schedule } = heldLimit();
    const asked: (boolean | undefined)[] = [];
    const cuts: boolean[] = [];
    const at = await world({
      kept: true,
      nudge: true,
      schedule,
      pauseTasks: (_deviceId, { signal, waiting, cut, now }) => {
        asked.push(now);
        // Update now cuts from here: nothing there is waited for.
        if (now) return Promise.resolve("saved");
        return new Promise((resolve) => {
          waiting(["Fix the footer"]);
          signal.addEventListener("abort", () => resolve("withdrawn"), { once: true });
          cut?.addEventListener(
            "abort",
            () => {
              cuts.push(true);
              resolve("saved");
            },
            { once: true },
          );
        });
      },
    });
    const before = at.start({ appVersion: "0.1.20" });
    await expect.poll(() => limits.length).toBe(1);
    expect(at.nudged.updates).toEqual([at.deviceId]);
    expect(cuts).toEqual([]);
    limits[0]?.();
    await expect.poll(() => at.nudged.raised.length).toBe(1);
    // Let go at its limit: nothing there was cut, and the copy it kept stays.
    expect(cuts).toEqual([]);
    expect(asked).toEqual([undefined]);
    expect(at.kept()).toBe("the copy it kept");
    expect(at.view()?.updateLetGo).toEqual({ tasks: ["Fix the footer"] });
    expect(at.nudged.raised[0]?.id).toBe(deviceUpdateCardId(at.deviceId));
    expect(at.nudged.raised[0]?.body).toContain(
      m.devicesUpdateLetGoRow({
        tasks: "Fix the footer",
        minutes: String(UPDATE_SAVE_LIMIT_MS / 60_000),
      }),
    );
    // Its default is Update now, which the home runs with no wait.
    expect(at.nudged.raised[0]?.actions[0]).toMatchObject({
      label: m.devicesUpdateNow(),
      default: true,
      effect: { kind: "host", op: "update-computer", arg: updateComputerArg(at.deviceId, true) },
    });

    const updating = at.computers.update(at.deviceId, { now: true });
    expect(await before.ended).toBe("updated");
    expect(asked).toEqual([undefined, true]);
    expect(at.view()?.updateLetGo).toBeUndefined();
    at.start({ appVersion: HOME_APP });
    const updated = await updating;
    if ("asks" in updated) throw new Error("Update asked a question.");
    expect(updated.otherVersion).toBeUndefined();
  });
});

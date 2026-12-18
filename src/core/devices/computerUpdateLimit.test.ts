import { type DeviceView } from "@shared/devices";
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

describe("a computer whose update its save let go", () => {
  // INF-8000's review: a restart's save, which goes on at its limit, leaves
  // the update's Update now standing for the computer still behind, even
  // when Restart later lets that restart go.
  it("keeps Update now through a restart that Restart later let go, and Update now then cuts with no wait", async () => {
    const { limits, schedule } = heldLimit();
    const asked: (boolean | undefined)[] = [];
    const at = await world({
      kept: true,
      schedule,
      pauseTasks: (_deviceId, { signal, waiting, now }) => {
        asked.push(now);
        if (now) return Promise.resolve("saved");
        return new Promise((resolve) => {
          waiting(["Fix the footer"]);
          signal.addEventListener("abort", () => resolve("withdrawn"), { once: true });
        });
      },
    });
    const before = at.start({ appVersion: "0.1.20" });
    await expect.poll(() => at.view()?.otherVersion?.updateBy).toBe("connection");
    const letGo = at.computers.update(at.deviceId, undefined, { byItself: true });
    await expect.poll(() => limits).toHaveLength(1);
    limits[0]?.();
    await letGo;
    expect(at.view()?.updateLetGo).toEqual({ tasks: ["Fix the footer"] });

    const restarting = at.computers.restart(at.deviceId);
    await expect.poll(() => at.view()?.updateWork?.state).toBe("saving");
    expect(at.computers.updateLater(at.deviceId)).toBe(true);
    expect(await restarting).toEqual({ letGo: true });
    expect(at.view()?.otherVersion?.updateBy).toBe("connection");
    expect(at.view()?.updateLetGo).toEqual({ tasks: ["Fix the footer"] });

    const updating = at.computers.update(at.deviceId, { now: true });
    expect(await before.ended).toBe("updated");
    at.start({ appVersion: HOME_APP });
    const updated = await updating;
    if ("asks" in updated) throw new Error("Update asked a question.");
    expect(updated.otherVersion).toBeUndefined();
    expect(asked).toEqual([undefined, undefined, true]);
  });

  // INF-8000's review: Update now belongs to the update its limit let go,
  // and goes once the computer no longer needs that update.
  it("runs Update now with no wait after a by-itself let-go, and offers nothing once it runs the home's version", async () => {
    const { limits, schedule } = heldLimit();
    const asked: (boolean | undefined)[] = [];
    const at = await world({
      kept: true,
      schedule,
      pauseTasks: (_deviceId, { signal, waiting, now }) => {
        asked.push(now);
        if (now) return Promise.resolve("saved");
        return new Promise((resolve) => {
          waiting(["Fix the footer"]);
          signal.addEventListener("abort", () => resolve("withdrawn"), { once: true });
        });
      },
    });
    const before = at.start({ appVersion: "0.1.20" });
    await expect.poll(() => at.view()?.otherVersion?.updateBy).toBe("connection");
    const letGo = at.computers.update(at.deviceId, undefined, { byItself: true });
    await expect.poll(() => limits).toHaveLength(1);
    limits[0]?.();
    await letGo;
    expect(at.view()?.updateLetGo).toEqual({ tasks: ["Fix the footer"] });

    const updating = at.computers.update(at.deviceId, { now: true });
    expect(await before.ended).toBe("updated");
    expect(asked).toEqual([undefined, true]);
    at.start({ appVersion: HOME_APP });
    await updating;
    await expect.poll(() => at.view()?.otherVersion).toBeUndefined();
    expect(at.view()?.updateLetGo).toBeUndefined();
  });

  // Review INF-8024: Update now waits for nothing. When the save its limit
  // let go still waits on a running task, Update now cuts it at once, and
  // the update finishes without any limit passing.
  it("cuts the save its by-itself let-go left at once, with no wait for a limit", async () => {
    const { limits, schedule } = heldLimit();
    const asked: (boolean | undefined)[] = [];
    const at = await world({
      kept: true,
      schedule,
      pauseTasks: (_deviceId, { signal, waiting, now }) => {
        asked.push(now);
        if (now) return Promise.resolve("saved");
        waiting(["Fix the footer"]);
        return new Promise((resolve) => {
          signal.addEventListener("abort", () => resolve("withdrawn"), { once: true });
        });
      },
    });
    const before = at.start({ appVersion: "0.1.20" });
    await expect.poll(() => at.view()?.otherVersion?.updateBy).toBe("connection");
    const letGo = at.computers.update(at.deviceId, undefined, { byItself: true });
    await expect.poll(() => limits.length).toBe(1);
    limits[0]?.();
    await letGo;
    expect(at.view()?.updateLetGo).toEqual({ tasks: ["Fix the footer"] });

    const now = at.computers.update(at.deviceId, { now: true });
    expect(await before.ended).toBe("updated");
    const answered = await now;
    if ("asks" in answered) throw new Error("Update asked a question.");
    expect(asked).toEqual([undefined, true]);
    // The update that Update now ran installed the home's copy in place of the one it kept.
    expect(at.kept()).toBe("the home's own copy");
  });
});

describe("a computer added by its address, whose update over Remote Login asks a password", () => {
  // Review INF-8024: Update now is taken at the save, past the questions its
  // update asks first, so the password it asked for is answered with Update now still on.
  it("keeps Update now through the password question, and cuts at the save that follows", async () => {
    const { limits, schedule } = heldLimit();
    const asked: (boolean | undefined)[] = [];
    /** The computers the installer stand-in went on to install, once the pause before it returned. */
    const installed: string[] = [];
    const at = await world({
      kept: true,
      remoteLogin: "sam@mini.local",
      updateByAddress: async (deviceId, question) => {
        if (!question?.password)
          return { asks: "password", address: "sam@mini.local", for: "update", deviceId };
        await question.pause?.(() => {
          throw new Error("That computer is out of reach.");
        });
        installed.push(deviceId);
        const device = at.view();
        if (!device) throw new Error("The computer is not on the list.");
        return device;
      },
      schedule,
      pauseTasks: (_deviceId, { signal, waiting, now }) => {
        asked.push(now);
        if (now) return Promise.resolve("saved");
        // Only the first save waits: a retry that lost Update now ends at once, so
        // the test fails on its mode, not on a save left pending past the fixture.
        if (asked.length > 1) return Promise.resolve("withdrawn");
        return new Promise((resolve) => {
          waiting(["Fix the footer"]);
          signal.addEventListener("abort", () => resolve("withdrawn"), { once: true });
        });
      },
    });
    at.start({ appVersion: "0.1.20" });
    await expect.poll(() => at.view()?.otherVersion).toBeDefined();
    const password = "correct horse";

    const letGo = at.computers.update(at.deviceId, { password }, { byItself: true });
    await expect.poll(() => limits.length).toBe(1);
    limits[0]?.();
    await letGo;
    expect(at.view()?.updateLetGo).toEqual({ tasks: ["Fix the footer"] });

    // Update now asks the password again before anything there stops: its offer stands.
    expect(await at.computers.update(at.deviceId, { now: true })).toMatchObject({
      asks: "password",
    });
    expect(at.view()?.updateLetGo).toEqual({ tasks: ["Fix the footer"] });
    // With the password, the update goes ahead there: its pause cuts with no wait,
    // and only then does the installer go on to install.
    const updating = at.computers.update(at.deviceId, { now: true, password });
    try {
      await expect.poll(() => asked).toEqual([undefined, true]);
      const updated = await updating;
      if ("asks" in updated) throw new Error("Update asked a question again.");
      expect(installed).toEqual([at.deviceId]);
      expect(at.view()?.updateLetGo).toBeUndefined();
    } finally {
      // Settled before the fixture closes its database, whichever way it went.
      await updating.catch(() => {});
    }
  });
});

describe("a computer paired over Remote Login whose update its save let go", () => {
  // Review INF-8024: a computer that caught up while its Update now got
  // ready - here, back on the home's version before its save - needs no
  // update, and nothing of its work is cut.
  it("never cuts its work on Update now once it runs the home's version", async () => {
    const { limits, schedule } = heldLimit();
    const asked: (boolean | undefined)[] = [];
    let catchUp: (() => Promise<void>) | undefined;
    const at = await world({
      kept: true,
      remoteLogin: "sam@mini.local",
      schedule,
      updateByAddress: async (_deviceId, options) => {
        await catchUp?.();
        await options?.pause?.(() => {
          throw new Error("That computer is out of reach.");
        });
        return at.view() as DeviceView;
      },
      pauseTasks: (_deviceId, { signal, waiting, now }) => {
        asked.push(now);
        if (now) return Promise.resolve("saved");
        return new Promise((resolve) => {
          waiting(["Fix the footer"]);
          signal.addEventListener("abort", () => resolve("withdrawn"), { once: true });
        });
      },
    });
    const before = at.start({ appVersion: "0.1.20" });
    await expect.poll(() => at.view()?.otherVersion).toBeDefined();
    const letGo = at.computers.update(at.deviceId, undefined, { byItself: true });
    await expect.poll(() => limits.length).toBe(1);
    limits[0]?.();
    await letGo;
    expect(at.view()?.updateLetGo).toEqual({ tasks: ["Fix the footer"] });

    // It comes back on the home's version while Update now gets ready, before its save.
    catchUp = async () => {
      await before.stop();
      at.start({ appVersion: HOME_APP });
      await expect.poll(() => at.work.version(at.deviceId)?.app).toBe(HOME_APP);
    };
    const done = await at.computers.update(at.deviceId, { now: true });
    if ("asks" in done) throw new Error("Update asked a question.");
    expect(done.otherVersion).toBeUndefined();
    // Its save was never asked again, with Update now or without.
    expect(asked).toEqual([undefined]);
    expect(at.view()?.updateLetGo).toBeUndefined();
  });
});

describe("a computer that connects on an older version than the home's", () => {
  // The rule from INF-7992's approved plan: an update the app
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

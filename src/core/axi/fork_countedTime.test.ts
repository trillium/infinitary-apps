import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { everyMoment, LinkedTime, timeoutIn } from "./fork_countedTime";

/**
 * The fork's hot swap plan (2026-12-30), section 4.3: "while the host knows a
 * hand-over is under way, the gate's 60-second limit, the 60 seconds after
 * which a command's process is stopped and the launcher's 120 seconds pause".
 */

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
});
afterEach(() => {
  vi.useRealTimers();
});

test("a limit stands still while no app is there and goes on from where it stood", () => {
  const time = new LinkedTime();
  time.back();
  const limit = timeoutIn(time, 60_000);
  vi.advanceTimersByTime(20_000);
  time.away();
  vi.advanceTimersByTime(3_600_000);
  expect(limit.aborted).toBe(false);

  time.back();
  vi.advanceTimersByTime(39_999);
  expect(limit.aborted).toBe(false);
  vi.advanceTimersByTime(1);
  expect(limit.aborted).toBe(true);
  expect(limit.reason).toMatchObject({ name: "TimeoutError" });
});

test("a limit that begins while no app is there counts from the app's return, and one called off never ends", () => {
  const time = new LinkedTime();
  const ended: string[] = [];
  time.after(1_000, () => ended.push("kept"));
  const callOff = time.after(1_000, () => ended.push("called off"));
  vi.advanceTimersByTime(5_000);
  callOff();
  time.back();
  vi.advanceTimersByTime(999);
  expect(ended).toEqual([]);
  vi.advanceTimersByTime(1);
  expect(ended).toEqual(["kept"]);
});

test("where no crew host runs, every moment counts", () => {
  const ended: string[] = [];
  everyMoment.after(60_000, () => ended.push("ended"));
  vi.advanceTimersByTime(60_000);
  expect(ended).toEqual(["ended"]);
});

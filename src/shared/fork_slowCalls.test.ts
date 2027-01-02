import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  asyncCallBegan,
  callBegan,
  callEnded,
  SLOW_CALL_DEFAULT_MS,
  type SlowCall,
  setSlowCallLimit,
  takeSlowCalls,
} from "./fork_slowCalls";

/**
 * The ask: "hey, this function was called, it took this long to return", in the
 * log itself, for the whole app. These are the timers each built function runs
 * through: what is logged, what is not, and whose time it is.
 */
describe("the timers round each function", () => {
  /** It only goes on, as the real clock does, from one case to the next too. */
  let now = 1000;
  let calls: SlowCall[] = [];
  let stop = () => {};
  const told = () => calls.map(({ name, kind, ms, ownMs }) => [name, kind, ms, ownMs]);
  /** A call that does `work`, then ends. */
  const call = (name: string, work: () => void) => {
    const start = callBegan();
    try {
      work();
    } finally {
      callEnded(start, name, "core/file.ts");
    }
  };
  const busy = (ms: number) => () => {
    now += ms;
  };

  beforeEach(() => {
    calls = [];
    vi.spyOn(performance, "now").mockImplementation(() => now);
    setSlowCallLimit(SLOW_CALL_DEFAULT_MS);
    stop = takeSlowCalls((one) => calls.push(one));
  });
  afterEach(() => {
    stop();
    vi.restoreAllMocks();
  });

  it("names a call that reached 16 ms, with its file and its time, and not one under it", () => {
    call("quick", busy(15));
    call("slow", busy(16));
    expect(calls).toEqual([
      {
        at: expect.any(Number),
        name: "slow",
        file: "core/file.ts",
        kind: "ran",
        ms: 16,
        ownMs: 16,
      },
    ]);
  });

  it("names the slow function and not its callers, unless they were slow on their own", () => {
    call("outer", () => {
      call("middle", () => {
        now += 2;
        call("inner", busy(40));
      });
      now += 30;
    });
    expect(told()).toEqual([
      ["inner", "ran", 40, 40],
      ["outer", "ran", 72, 32],
    ]);
  });

  it("names a function whose time went in many quick calls", () => {
    call("loop", () => {
      for (let i = 0; i < 10; i++) call("step", busy(5));
    });
    expect(told()).toEqual([["loop", "ran", 50, 50]]);
  });

  it("leaves calls untimed once 10,000 came within 50 ms, and still names the function that made them", () => {
    call("before", busy(60));
    calls = [];
    let timed = 0;
    call("loop", () => {
      for (let i = 0; i < 100_000; i++) if (callBegan() > 0) timed++;
      now += 30;
    });
    expect(timed).toBeLessThanOrEqual(20_000);
    expect(told()).toEqual([["loop", "ran", 30, 30]]);
    now += 50;
    for (let i = 0; i < 1001; i++) callBegan();
    calls = [];
    call("after", busy(20));
    expect(told()).toEqual([["after", "ran", 20, 20]]);
  });

  it("times a call that throws", () => {
    expect(() =>
      call("fails", () => {
        now += 20;
        throw new Error("no");
      }),
    ).toThrow("no");
    expect(told()).toEqual([["fails", "ran", 20, 20]]);
  });

  it("tells an async function's own running from its waits, and its whole time from a second", () => {
    const short = asyncCallBegan("short", "core/file.ts");
    now += 20;
    short.r(short.w(null));
    now += 3;
    short.w(null);
    now += 500;
    short.r(null);
    short.e();
    expect(told()).toEqual([["short", "stretch", 20, 20]]);
    calls = [];
    const long = asyncCallBegan("long", "core/file.ts");
    long.w(null);
    now += 1000;
    long.r(null);
    long.e();
    expect(told()).toEqual([["long", "waited", 1000, 1000]]);
  });

  it("counts a wait that failed as a wait", () => {
    const failed = asyncCallBegan("failed", "core/file.ts");
    failed.w(null);
    now += 400;
    failed.c();
    now += 2;
    failed.e();
    const thrown = asyncCallBegan("thrown", "core/file.ts");
    thrown.w(null);
    now += 400;
    thrown.e();
    expect(told()).toEqual([]);
  });

  it("names the innermost of the functions that waited on one another, and a caller that waited long itself", () => {
    const outer = asyncCallBegan("outer", "core/file.ts");
    const middle = asyncCallBegan("middle", "core/file.ts");
    const inner = asyncCallBegan("inner", "core/file.ts");
    inner.w(null);
    middle.w(null);
    outer.w(null);
    now += 3000;
    inner.r(null);
    inner.e();
    now += 10;
    middle.r(null);
    middle.w(null);
    now += 500;
    middle.r(null);
    middle.e();
    outer.r(null);
    outer.w(null);
    now += 700;
    outer.r(null);
    outer.e();
    expect(told()).toEqual([
      ["inner", "waited", 3000, 3000],
      ["outer", "waited", 4210, 1210],
    ]);
  });

  it("gives a wait to the function behind one that only returned its promise", () => {
    const outer = asyncCallBegan("outer", "core/file.ts");
    const passes = asyncCallBegan("passes", "core/file.ts");
    const inner = asyncCallBegan("inner", "core/file.ts");
    inner.w(null);
    passes.e();
    outer.w(null);
    now += 2000;
    inner.r(null);
    inner.e();
    now += 5;
    outer.r(null);
    outer.e();
    expect(told()).toEqual([["inner", "waited", 2000, 2000]]);
  });

  it("counts waits made side by side once, and never takes a wait for that of a call it did not make", () => {
    const both = asyncCallBegan("both", "core/file.ts");
    const first = asyncCallBegan("first", "core/file.ts");
    first.w(null);
    const second = asyncCallBegan("second", "core/file.ts");
    second.w(null);
    both.w(null);
    const apart = asyncCallBegan("apart", "core/file.ts");
    apart.w(null);
    now += 2000;
    first.r(null);
    first.e();
    second.r(null);
    second.e();
    now += 1500;
    both.r(null);
    both.e();
    apart.r(null);
    apart.e();
    expect(told()).toEqual([
      ["first", "waited", 2000, 2000],
      ["second", "waited", 2000, 2000],
      ["both", "waited", 3500, 1500],
      ["apart", "waited", 3500, 3500],
    ]);
  });

  it("goes by the setting, and logs nothing at 0", () => {
    setSlowCallLimit(100);
    call("under", busy(99));
    call("over", busy(100));
    setSlowCallLimit(0);
    call("off", busy(5000));
    expect(told()).toEqual([["over", "ran", 100, 100]]);
  });

  it("hands over what a start was slow at before the log opened, at the setting's limit", () => {
    stop();
    call("early", busy(20));
    call("earlier", busy(200));
    setSlowCallLimit(50);
    stop = takeSlowCalls((one) => calls.push(one));
    expect(told()).toEqual([["earlier", "ran", 200, 200]]);
  });

  it("stops timing in a process whose calls nobody takes", () => {
    stop();
    for (let i = 0; i < 200; i++) call("unread", busy(20));
    expect(callBegan()).toBe(0);
  });
});

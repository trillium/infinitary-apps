import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type SlowCall, setSlowCallLimit } from "@shared/fork_slowCalls";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { scratchDir } from "../../tests/helpers/scratchDirs";
import { keepSlowCalls, SlowCallLog, slowCallFiles, windowSlowCalls } from "./fork_slowCallLog";
import { readHostLog } from "./logLinks/hostLog";

/**
 * The ask: the time of a slow function stands "in the log itself such that I
 * don't have to actually go looking for it". This file holds the lines, how a
 * busy minute stays short, and that the log page's Host log shows them.
 */
describe("the log of slow calls", () => {
  let dir: string;
  const AT = Date.parse("2027-01-02T08:00:00.000Z");
  const slow = (over: Partial<SlowCall> = {}): SlowCall => ({
    at: AT,
    name: "Cards.list",
    file: "core/cards/store.ts",
    kind: "ran",
    ms: 42.4,
    ownMs: 42.4,
    ...over,
  });
  const read = (path: string) => readFileSync(path, "utf8").trimEnd().split("\n");

  beforeEach(() => {
    dir = scratchDir("slow-calls-");
    vi.spyOn(console, "info").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.restoreAllMocks();
    setSlowCallLimit(16);
    rmSync(dir, { recursive: true, force: true });
  });

  it("writes which function was called, how long it took and where it is, to the output and its file", async () => {
    const printed: string[] = [];
    const log = new SlowCallLog(slowCallFiles(dir).home, (text) => printed.push(text));
    log.add(slow());
    log.add(slow({ name: "Board.draw", ms: 1234, ownMs: 30 }));
    log.add(slow({ name: "readQuota", kind: "stretch", ms: 20, ownMs: 20 }));
    log.add(slow({ name: "readQuota", kind: "waited", ms: 2500, ownMs: 2500 }));
    await log.stop();
    const at = "2027-01-02T08:00:00.000Z [slow]";
    expect(read(slowCallFiles(dir).home)).toEqual([
      `${at} Cards.list took 42 ms to return (core/cards/store.ts)`,
      `${at} Board.draw took 1234 ms to return, 30 ms of it outside the slow calls inside it (core/cards/store.ts)`,
      `${at} readQuota ran 20 ms between its waits (core/cards/store.ts)`,
      `${at} readQuota took 2500 ms to return, its waits included (core/cards/store.ts)`,
    ]);
    expect(printed.join("\n").split("\n")).toEqual(read(slowCallFiles(dir).home));
    expect(statSync(slowCallFiles(dir).home).mode & 0o777).toBe(
      process.platform === "win32" ? 0o666 : 0o600,
    );
  });

  it("says a function that is slow again and again once, then how often, and never floods", async () => {
    const log = new SlowCallLog(slowCallFiles(dir).home, () => {});
    for (let i = 0; i < 13; i++) log.add(slow({ ms: 20 + i }));
    log.add(slow({ name: "twice" }));
    log.add(slow({ name: "twice" }));
    for (let i = 0; i < 1000; i++) log.add(slow({ name: `other${i}`, ms: 16 }));
    await log.stop();
    const lines = read(slowCallFiles(dir).home);
    expect(lines.length).toBeLessThanOrEqual(40 + 20 + 1);
    const words = lines.map((line) => line.split("[slow] ")[1]);
    expect(words).toContain(
      "Cards.list was slow 12 times more within a minute, up to 32 ms (core/cards/store.ts)",
    );
    expect(words).toContain(
      "twice was slow once more within a minute, up to 42 ms (core/cards/store.ts)",
    );
    expect(words.at(-1)).toBe(
      "944 more slow calls of 944 other functions within a minute, up to 16 ms",
    );
  });

  it("moves a full file aside and starts another", async () => {
    const { home } = slowCallFiles(dir);
    mkdirSync(join(dir, "logs"));
    writeFileSync(home, `${"x".repeat(2 * 1024 * 1024)}\n`);
    const log = new SlowCallLog(home, () => {});
    log.add(slow());
    await log.stop();
    expect(read(home)).toHaveLength(1);
    expect(statSync(join(dir, "logs", "slow-calls.old.log")).size).toBeGreaterThan(2 * 1024 * 1024);
  });

  it("puts a window's calls in its first mate's log, or in a file of its own beside another's", async () => {
    const report = windowSlowCalls(dir);
    const drawn = slow({ name: "CommandSearch", file: "renderer/src/app/CommandSearch.tsx" });
    const stop = keepSlowCalls(dir, 16);
    report({ limitMs: 250, calls: [drawn] });
    await stop();
    expect(read(slowCallFiles(dir).home)[0]).toContain("CommandSearch took 42 ms");
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      report({ limitMs: 50, calls: [drawn] });
      vi.advanceTimersByTime(1000);
    } finally {
      vi.useRealTimers();
    }
    await vi.waitFor(() => expect(read(slowCallFiles(dir).window)[0]).toContain("CommandSearch"));
  });

  it("shows in the Host log where its time falls, once each, also when the run has no log file", async () => {
    const { home, window } = slowCallFiles(dir);
    const line = (second: number, name: string) =>
      `2027-01-02T08:00:0${second}.000Z [slow] ${name} took 42 ms to return (core/cards/store.ts)`;
    mkdirSync(join(dir, "logs"));
    writeFileSync(home, `${line(2, "second")}\n${line(5, "fifth")}\n`);
    writeFileSync(window, `${line(4, "fourth")}\n${line(6, "sixth")}\n`);
    const file = join(dir, "run.log");
    writeFileSync(file, `started\n${line(2, "second")}\n[crew] one\n${line(5, "fifth")}\nended\n`);
    expect((await readHostLog({ file, dataDir: dir })).lines).toEqual([
      "started",
      line(2, "second"),
      "[crew] one",
      line(4, "fourth"),
      line(5, "fifth"),
      "ended",
      line(6, "sixth"),
    ]);
    expect(await readHostLog({ file: null, dataDir: dir })).toEqual({
      lines: [line(2, "second"), line(4, "fourth"), line(5, "fifth"), line(6, "sixth")],
      note: null,
      truncated: false,
    });
  });
});

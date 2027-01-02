import { describe, expect, it } from "vitest";
import { timeCalls, timeCallsPlugin } from "../scripts/fork_time-calls.ts";

/**
 * The ask: each logged line says which function was called and how long it took,
 * "implemented in the whole application". The build writes the timers, so this
 * file holds what it puts round a function and that the function still does what
 * it did.
 */

/** Runs timed code and answers its `result`, with every timer that ended, in order. */
function run(code: string): { result: unknown; ended: string[]; waits: string[] } {
  const timed = timeCalls(code, "core/file.ts");
  if (timed === null) throw new Error("nothing was timed");
  const ended: string[] = [];
  const waits: string[] = [];
  const began = () => 1;
  const end = (_start: number, name: string, file: string) => ended.push(`${name} ${file}`);
  const asyncBegan = (name: string, file: string) => ({
    w: <T>(value: T) => {
      waits.push(`${name} waits`);
      return value;
    },
    r: <T>(value: T) => {
      waits.push(`${name} runs`);
      return value;
    },
    c: () => waits.push(`${name} caught`),
    e: () => ended.push(`${name} ${file}`),
  });
  const result = new Function(
    "__slowBegan",
    "__slowEnded",
    "__slowAsync",
    `"use strict";${timed};return result;`,
  )(began, end, asyncBegan);
  return { result, ended, waits };
}
const names = (code: string) => run(code).ended.map((one) => one.split(" core/")[0]);

describe("what the build times", () => {
  it("names a function, an arrow, a method, a getter, a private method, a constructor and a keyed handler", () => {
    const { result, ended } = run(`
      const id = (x) => { return x; };
      function plain() { return id(1); }
      const arrow = () => id(2) + id(3);
      class Store {
        constructor() { this.at = id(4); }
        save() { return this.#write(); }
        #write() { return id(5); }
        get size() { return id(6); }
      }
      const handlers = { "inf:cards:list": () => { return id(7); } };
      const store = new Store();
      const result = [plain(), arrow(), store.at, store.save(), store.size, handlers["inf:cards:list"]()];
    `);
    expect(result).toEqual([1, 5, 4, 5, 6, 7]);
    expect(ended).toEqual(
      [
        "new Store",
        "plain",
        "arrow",
        "Store.#write",
        "Store.save",
        "Store.size",
        "inf:cards:list",
      ].map((name) => `${name} core/file.ts`),
    );
  });

  it("names a callback by the function it is written in, and leaves out one run for each item", () => {
    expect(
      names(`
        const go = (run) => { return run(); };
        function outer() {
          go(() => { return Number("1"); });
          return [1, 2].map((x) => { return Number(x); });
        }
        const result = outer();
      `),
    ).toEqual(["a callback in outer", "go", "outer"]);
  });

  it("names a function handed to a call by what the call's answer is given to", () => {
    expect(
      names(`
        function memo(of) { return Object(of); }
        const Row = memo(memo(() => { return Number("1"); }));
        const counts = [1].map((x) => { return Number(x); });
        const result = Row();
      `),
    ).toEqual(["memo", "memo", "Row"]);
  });

  it("leaves out what cannot be slow on its own", () => {
    expect(timeCalls("function idle(x) { return x + 1; }", "core/file.ts")).toBeNull();
    expect(timeCalls("const passes = (x) => other(x);", "core/file.ts")).toBeNull();
    expect(timeCalls("function* steps() { yield work(); }", "core/file.ts")).toBeNull();
  });

  it("marks each wait of an async function, and a wait that failed", async () => {
    const { result, ended, waits } = run(`
      const later = (value) => { return Promise.resolve(value); };
      const result = (async function read() {
        const first = await later({ next: () => later(2) });
        try { await Promise.reject(new Error("no")); } catch { later(0); }
        return [await first.next(), await (await later({ last: 3 })).last];
      })();
    `);
    expect(await result).toEqual([2, 3]);
    expect(ended.filter((one) => one.startsWith("read"))).toEqual(["read core/file.ts"]);
    expect(waits.map((one) => one.replace("read ", ""))).toEqual([
      ...["waits", "runs"],
      ...["waits", "caught"],
      ...["waits", "runs"],
      ...["waits", "runs", "waits", "runs"],
    ]);
  });

  it("keeps what a function had before: its directive, its arguments, its errors and its line numbers", () => {
    const code = `function kept(a, b = () => 2) {
  "use no memo";
  return [arguments.length, b(), this];
}
const result = kept.call("me", 1);`;
    const timed = timeCalls(code, "core/file.ts") as string;
    expect(timed).toMatch(/function kept\(a, b = \(\) => 2\) \{\n {2}"use no memo";const __slow/);
    expect(timed.split("\n")).toHaveLength(code.split("\n").length);
    expect(run(code).result).toEqual([1, 2, "me"]);
    expect(() =>
      run("function fails() { throw new Error('no'); } const result = fails();"),
    ).toThrow("no");
  });

  it("times a file of the app and none that is copied in, generated or the timers' own", () => {
    const plugin = timeCallsPlugin("/app");
    const transform = plugin.transform as unknown as (code: string, id: string) => unknown;
    const code = "function save() { return write(); }";
    expect(transform(code, "/app/src/core/cards/store.ts")).toMatchObject({
      code: expect.stringContaining('"/app/src/shared/fork_slowCalls.ts"'),
    });
    for (const id of [
      "/app/src/shared/fork_slowCalls.ts",
      "/app/src/shared/i18n/messages.generated.ts",
      "/app/src/shared/glimmervoidLayout/vendor/layout.ts",
      "/app/src/renderer/src/cursorless/hats.ts",
      "/app/src/renderer/src/voice/pcm.worker.ts?worker",
      "/app/node_modules/zod/index.js",
    ])
      expect(transform(code, id)).toBeNull();
  });
});

/**
 * The projects that share loaded modules (`isolate: false`) refuse a module mock, so no file's
 * mock depends on which file its worker ran first (tests/helpers/pureProject.ts,
 * docs/test-cohorts.md). This file runs in one of them, the unit project.
 */

import { describe, expect, it, vi } from "vitest";

// Vitest hoists every `vi.mock(...)` it finds, even one inside a case, above the file's imports.
// Called through another name, it runs here, where expect can catch the refusal.
const utils = vi;

describe("a module mock in a project that shares loaded modules", () => {
  it("is refused, naming the isolated list that takes the file", () => {
    expect(() => utils.mock("node:fs")).toThrow(
      `vi.mock("node:fs") in a project that shares loaded modules (isolate: false): list this test file in vitest.config.ts's isolatedUnit, so it runs in unit-isolated (docs/test-cohorts.md).`,
    );
    expect(() => vi.doMock("../src/core/utilityQos")).toThrow(
      /^vi\.doMock\("\.\.\/src\/core\/utilityQos"\) in a project that shares loaded modules .* isolatedUnit/,
    );
  });

  it("leaves mock functions and spies to the case that makes them", () => {
    const relay = vi.fn((text: string) => text);
    expect(relay("Any news?")).toBe("Any news?");
    expect(relay).toHaveBeenCalledWith("Any news?");
    const clock = { now: () => 1 };
    const spy = vi.spyOn(clock, "now").mockReturnValue(2);
    expect(clock.now()).toBe(2);
    spy.mockRestore();
    expect(clock.now()).toBe(1);
  });
});

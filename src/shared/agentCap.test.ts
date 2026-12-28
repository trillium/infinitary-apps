import { describe, expect, it } from "vitest";
import { type CapCondition, firstFullCap } from "./agentCap";

const agents = (max: number): CapCondition => ({ k: "agents", max });
const other: CapCondition = { k: "other" };

describe("firstFullCap", () => {
  it("allows with no conditions", () => {
    expect(firstFullCap([], 0)).toEqual({ ok: true });
    expect(firstFullCap([], 5)).toEqual({ ok: true });
  });

  it("allows a count just below the cap", () => {
    expect(firstFullCap([agents(5)], 4)).toEqual({ ok: true });
  });

  it("refuses a count at the cap", () => {
    expect(firstFullCap([agents(5)], 5)).toEqual({ ok: false, index: 0, max: 5 });
  });

  it("reports the second cap when only the second is full", () => {
    expect(firstFullCap([agents(5), agents(3)], 4)).toEqual({
      ok: false,
      index: 1,
      max: 3,
    });
  });

  it("skips conditions of another kind", () => {
    expect(firstFullCap([other, agents(5)], 4)).toEqual({ ok: true });
    expect(firstFullCap([other, agents(5)], 5)).toEqual({ ok: false, index: 1, max: 5 });
  });
});

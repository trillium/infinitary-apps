import { describe, expect, it } from "vitest";
import { phoneSimulatorPlaces } from "../scripts/fork_phone-simulator-cap.ts";
import { phoneLanes } from "../scripts/phone-test-plan.ts";

// Intent (FORK-1773, after FORK-1119): the phone check holds itself to at most two simulators on the phone runner
// whose Mac it shares with crew work, which sets INFINITARY_PHONE_SIMULATORS=2, and keeps its own reading elsewhere.
// Readings are `sysctl hw.ncpu` and `hw.memsize` of the fork's two phone Macs: the shared one, 20 cores and 64 GiB,
// and the other, 10 cores and 32 GiB.
const sharedMacHolds = phoneLanes({ processors: 20, memoryBytes: 68_719_476_736 });
const smallerMacHolds = phoneLanes({ processors: 10, memoryBytes: 34_359_738_368 });

describe("simulators the phone gate starts at once", () => {
  it("starts as many as the Mac holds when its runner sets no cap", () => {
    expect(phoneSimulatorPlaces({}, sharedMacHolds)).toBe(sharedMacHolds);
    expect(phoneSimulatorPlaces({ INFINITARY_PHONE_SIMULATORS: "" }, sharedMacHolds)).toBe(
      sharedMacHolds,
    );
  });

  it("starts two on the shared Mac, whose own reading is more, when its runner caps them at two", () => {
    expect(sharedMacHolds).toBeGreaterThan(2);
    expect(phoneSimulatorPlaces({ INFINITARY_PHONE_SIMULATORS: "2" }, sharedMacHolds)).toBe(2);
  });

  it("never starts more than the Mac holds, whatever the cap", () => {
    const above = String(smallerMacHolds + 2);
    expect(phoneSimulatorPlaces({ INFINITARY_PHONE_SIMULATORS: above }, smallerMacHolds)).toBe(
      smallerMacHolds,
    );
  });

  it("refuses a cap that is not a whole number of at least one, naming the variable", () => {
    for (const asked of ["0", "two", "2.5", "-1", " 2"]) {
      expect(() =>
        phoneSimulatorPlaces({ INFINITARY_PHONE_SIMULATORS: asked }, sharedMacHolds),
      ).toThrow(`INFINITARY_PHONE_SIMULATORS must be a whole number of at least 1, not "${asked}"`);
    }
  });
});

import { describe, expect, it } from "vitest";
import { phoneSimulatorPlaces } from "../scripts/phone-simulator-cap.ts";
import { phoneLanes } from "../scripts/phone-test-plan.ts";

// FORK-1119: the fork's phone runner moves to ultra, a 20-core Mac it shares with crew work, where the gate's own
// reading would start five simulators; dotfiles-363 sets INFINITARY_PHONE_SIMULATORS=2 on that runner.
// Readings are `sysctl hw.ncpu` and `hw.memsize` on the two Macs that run the fork's phone checks.
const ultraHolds = phoneLanes({ processors: 20, memoryBytes: 68_719_476_736 });
const m1studio1Holds = phoneLanes({ processors: 10, memoryBytes: 34_359_738_368 });

describe("simulators the phone gate starts at once", () => {
  it("starts as many as the Mac holds when its runner sets no cap", () => {
    expect(phoneSimulatorPlaces({}, ultraHolds)).toBe(ultraHolds);
    expect(phoneSimulatorPlaces({ INFINITARY_PHONE_SIMULATORS: "" }, ultraHolds)).toBe(ultraHolds);
  });

  it("starts no more than the runner's cap", () => {
    expect(phoneSimulatorPlaces({ INFINITARY_PHONE_SIMULATORS: "2" }, ultraHolds)).toBe(2);
  });

  it("never starts more than the Mac holds, whatever the cap", () => {
    expect(phoneSimulatorPlaces({ INFINITARY_PHONE_SIMULATORS: "4" }, m1studio1Holds)).toBe(
      m1studio1Holds,
    );
  });

  it("refuses a cap that is not a whole number of at least one, naming the variable", () => {
    for (const asked of ["0", "two", "2.5", "-1", " 2"]) {
      expect(() =>
        phoneSimulatorPlaces({ INFINITARY_PHONE_SIMULATORS: asked }, ultraHolds),
      ).toThrow(`INFINITARY_PHONE_SIMULATORS must be a whole number of at least 1, not "${asked}"`);
    }
  });
});

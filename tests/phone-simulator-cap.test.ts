import { describe, expect, it } from "vitest";
import { phoneSimulatorPlaces } from "../scripts/phone-simulator-cap.ts";
import { phoneLanes } from "../scripts/phone-test-plan.ts";

// Intent (FORK-1119): a phone runner on a Mac shared with other work caps the simulators the gate starts at once.
// Readings are `sysctl hw.ncpu` and `hw.memsize`: a 20-core, 64 GiB Mac shared with other work, and a 10-core, 32 GiB Mac.
const sharedMacHolds = phoneLanes({ processors: 20, memoryBytes: 68_719_476_736 });
const smallerMacHolds = phoneLanes({ processors: 10, memoryBytes: 34_359_738_368 });

describe("simulators the phone gate starts at once", () => {
  it("starts as many as the Mac holds when its runner sets no cap", () => {
    expect(phoneSimulatorPlaces({}, sharedMacHolds)).toBe(sharedMacHolds);
    expect(phoneSimulatorPlaces({ INFINITARY_PHONE_SIMULATORS: "" }, sharedMacHolds)).toBe(
      sharedMacHolds,
    );
  });

  it("starts no more than the runner's cap", () => {
    expect(phoneSimulatorPlaces({ INFINITARY_PHONE_SIMULATORS: "2" }, sharedMacHolds)).toBe(2);
  });

  it("never starts more than the Mac holds, whatever the cap", () => {
    expect(phoneSimulatorPlaces({ INFINITARY_PHONE_SIMULATORS: "4" }, smallerMacHolds)).toBe(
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

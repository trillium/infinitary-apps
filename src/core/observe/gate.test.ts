import { describe, expect, it } from "vitest";
import { isDevObserveEnabled, isObserveEnabled } from "./gate";

describe("isDevObserveEnabled", () => {
  it("is on for unpackaged builds without any env flag", () => {
    expect(isDevObserveEnabled({ isPackaged: false })).toBe(true);
    expect(isDevObserveEnabled({ isPackaged: false, env: { INFINITARY_DEV_OBSERVE: "0" } })).toBe(
      true,
    );
  });

  it("is off for packaged builds unless INFINITARY_DEV_OBSERVE=1", () => {
    expect(isDevObserveEnabled({ isPackaged: true })).toBe(false);
    expect(isDevObserveEnabled({ isPackaged: true, env: {} })).toBe(false);
    expect(isDevObserveEnabled({ isPackaged: true, env: { INFINITARY_DEV_OBSERVE: "true" } })).toBe(
      false,
    );
    expect(isDevObserveEnabled({ isPackaged: true, env: { INFINITARY_DEV_OBSERVE: "1" } })).toBe(
      true,
    );
  });

  it("reads the flag under the older FM3000_ name too; Infinitary's wins", () => {
    expect(isDevObserveEnabled({ isPackaged: true, env: { FM3000_DEV_OBSERVE: "1" } })).toBe(true);
    expect(
      isDevObserveEnabled({
        isPackaged: true,
        env: { FM3000_DEV_OBSERVE: "1", INFINITARY_DEV_OBSERVE: "0" },
      }),
    ).toBe(false);
  });
});

describe("isObserveEnabled", () => {
  it("is on for an installed alpha without any env flag", () => {
    expect(isObserveEnabled({ packaged: true, version: "0.1.31-alpha.4" })).toBe(true);
    expect(
      isObserveEnabled({
        packaged: true,
        version: "0.1.31-alpha.4",
        env: { INFINITARY_DEV_OBSERVE: "0" },
      }),
    ).toBe(true);
  });

  it("is on for unpackaged builds of any version", () => {
    expect(isObserveEnabled({ packaged: false, version: "0.1.30" })).toBe(true);
    expect(isObserveEnabled({ packaged: false, version: "0.1.31-alpha.4" })).toBe(true);
  });

  it("keeps an installed stable build off unless INFINITARY_DEV_OBSERVE=1", () => {
    expect(isObserveEnabled({ packaged: true, version: "0.1.30" })).toBe(false);
    expect(
      isObserveEnabled({
        packaged: true,
        version: "0.1.30",
        env: { INFINITARY_DEV_OBSERVE: "true" },
      }),
    ).toBe(false);
    expect(
      isObserveEnabled({ packaged: true, version: "0.1.30", env: { INFINITARY_DEV_OBSERVE: "1" } }),
    ).toBe(true);
  });

  // FORK-732's conversation_gate answer: every fork build opens Observe, an upstream stable build still does not.
  it("is on for a packaged fork build, stable or alpha, and off for the upstream stable it stands on", () => {
    expect(isObserveEnabled({ packaged: true, version: "0.8.18-fork.5" })).toBe(true);
    expect(isObserveEnabled({ packaged: true, version: "0.8.18-alpha.2.fork.3" })).toBe(true);
    expect(isObserveEnabled({ packaged: true, version: "0.8.18+20261218.1430" })).toBe(true);
    expect(isObserveEnabled({ packaged: true, version: "0.8.18-alpha.2+20261218.1430" })).toBe(
      true,
    );
    expect(isObserveEnabled({ packaged: true, version: "0.8.18" })).toBe(false);
    expect(isObserveEnabled({ packaged: true, version: "0.8.18-fork" })).toBe(false);
  });

  it("treats a version that is neither exactly X.Y.Z-alpha.N nor a fork build as stable", () => {
    for (const version of ["0.1.31-beta.1", "0.1.31-alpha", "0.1.31-alpha.4+build", "", "dev"]) {
      expect(isObserveEnabled({ packaged: true, version }), version).toBe(false);
    }
  });
});

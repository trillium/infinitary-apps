import { afterEach, describe, expect, it, vi } from "vitest";
import { startHomePreferGitHubCli } from "./fork_startPreferGitHubCli";
import type { ForgeSignIns } from "./signIns";

/**
 * Intent: the live proof of FORK-1507 found that turning the switch on threw
 * "this.computers is not a function", because the home handed `deviceIds` of a
 * class instance to the schedule unbound. The sign-in source is a class whose
 * methods read their own fields, as `DeviceSignIns` does.
 */
class Computers {
  private readonly known = ["mini1"];
  deviceIds(): string[] {
    return this.known;
  }
  lastSaid(): null {
    return null;
  }
}

describe("the home's wiring of Use GitHub CLI for GitHub", () => {
  afterEach(() => vi.useRealTimers());

  it("asks its sign-in source for computers as a method of that source", () => {
    const forges = {
      view: () => ({ signIns: [] }),
      noteHealth: () => {},
    } as unknown as ForgeSignIns;
    const prefer = startHomePreferGitHubCli({
      packaged: false,
      settings: { getUseGitHubCli: () => true },
      forges,
      signIns: new Computers(),
      setupCardUp: () => false,
      work: { ask: async () => ({}), inReach: () => false, version: () => undefined } as never,
      devices: { hearSignIns: () => {} },
      repos: { list: () => [] },
      hostCards: {},
    });
    expect(() => prefer.runAll()).not.toThrow();
    prefer.stop();
  });
});

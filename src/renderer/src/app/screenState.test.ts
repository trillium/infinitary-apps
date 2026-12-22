import type { ThisMac } from "@shared/thisMac";
import { describe, expect, it } from "vitest";
import { linkOf } from "./screenState";

/**
 * FORK-1160: the first mate reads how each head's link to it stands, from
 * the window's own `thisMac`.
 */

const view = (over: Partial<Extract<ThisMac, { role: "view" }>>): ThisMac =>
  ({ role: "view", contact: "in-reach", ...over }) as ThisMac;

describe("a head's link to the first mate", () => {
  it("is live and counts a welcome for the first and each return after a drop", () => {
    expect(linkOf(view({ heardAt: 1_797_000_000_000, linkBack: 2 }), "0.8.20")).toEqual({
      state: "live",
      lastHeard: 1_797_000_000_000,
      welcomes: 3,
      replaying: false,
      tooFarApart: false,
      homeVersion: "0.8.20",
    });
  });

  it("reads catching up while it replays or still reaches, and out of reach once lost", () => {
    expect(linkOf(view({ replaying: true }), undefined).state).toBe("catching-up");
    expect(linkOf(view({ contact: "reaching" }), undefined).state).toBe("catching-up");
    expect(linkOf(view({ contact: "lost" }), undefined).state).toBe("out-of-reach");
  });

  it("reads too far apart from a read-only link", () => {
    expect(linkOf(view({ readOnly: { reason: "version" } as never }), undefined).tooFarApart).toBe(
      true,
    );
  });
});

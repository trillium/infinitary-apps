import type { ThisMac } from "@shared/thisMac";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { linkOf, readPageState } from "./screenState";
import { useShellStore } from "./store";
import { card, resetShell } from "./storeTestKit";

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
    expect(linkOf(view({ readOnly: "older-there" as never }), undefined).tooFarApart).toBe(true);
  });
});

describe("what a page says of what it shows", () => {
  beforeEach(() => {
    resetShell();
    vi.stubGlobal("window", {
      innerWidth: 1440,
      innerHeight: 900,
      infinitary: { app: { healthcheck: async () => ({ version: "0.8.20" }) } },
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    resetShell();
  });

  it("names the front card by id and kind and never carries its words", async () => {
    const page = {
      hasFocus: () => true,
      visibilityState: "visible",
      querySelector: () => null,
      querySelectorAll: () => [],
    } as unknown as Document;
    const release = card({
      id: "card-release",
      status: "ready",
      title: "Choose the release window",
      body: "<p>Pick Tuesday evening, password hunter2.</p>",
    });
    useShellStore.setState({ cards: [release], records: [], cardIndex: 0, cardsSeeded: true });
    const state = await readPageState(page);
    expect(state.showing.entry).toEqual({ kind: "card", id: "card-release" });
    expect(state.showing.conversation).toBe(false);
    expect(state.link.homeVersion).toBe("0.8.20");
    const said = JSON.stringify(state);
    expect(said).not.toContain("Choose the release window");
    expect(said).not.toContain("hunter2");
  });
});

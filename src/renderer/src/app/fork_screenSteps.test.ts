import type { Card } from "@shared/cards";
import type { ScreenStep } from "@shared/fork_screenStep";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { followScreenSteps, markedCards, screenStepsMode } from "./fork_screenSteps";
import { shownEntry, stackOf } from "./stack";
import { useShellStore } from "./store";
import { card, resetShell, viewOfOlderHome } from "./storeTestKit";

vi.mock("../plugins/reads/appExecutor", () =>
  import("./projectFocusTestKit").then((kit) => kit.appExecutorStandIn()),
);

/**
 * Intent (the approved screen-steps plan, FORK-1511): the Screen steps queue
 * pages the stack through only the marked cards, in queue order (where, then
 * tasks unblocked, then age), and leaving it returns the full stack; nothing
 * is saved.
 */

const state = () => useShellStore.getState();
const step = (where: string): ScreenStep => ({ where, kind: "look", whyOnlyYou: "Look at it" });
const ready = (id: string, createdAt: number, extra: Partial<Card> = {}) =>
  card({ id, status: "ready", body: id, createdAt, ...extra });

const settled = () => new Promise((resolve) => setTimeout(resolve, 0));
let stop: () => void = () => {};
beforeEach(() => {
  vi.stubGlobal("window", {
    infinitary: { devices: { ownName: () => Promise.resolve({ name: "MacBook" }) } },
  });
  resetShell();
  useShellStore.setState({ thisMac: { role: "home", left: null } });
  stop = followScreenSteps(() => state());
});
afterEach(() => {
  screenStepsMode.leave();
  stop();
  resetShell();
  vi.unstubAllGlobals();
});

describe("the Screen steps queue", () => {
  const cards = () => [
    ready("plain-new", 90),
    ready("browser", 10, { screenStep: step("task browser") }),
    ready("ultra", 20, { screenStep: step("ultra") }),
    ready("plain-old", 5),
    ready("macbook-late", 40, { screenStep: step("MacBook") }),
    ready("macbook-early", 30, { screenStep: step("MacBook") }),
  ];
  const paged = () => stackOf(state()).map((entry) => entry.id);

  it("pages through only the marked cards, by where (this window's computer first) and then age, and Escape's leave returns the full stack", async () => {
    state().applyCards(cards());
    expect(paged()).toHaveLength(6);

    screenStepsMode.enter();
    await settled();
    expect(paged()).toEqual(["macbook-early", "macbook-late", "browser", "ultra"]);
    state().focusCard("macbook-early");
    expect(shownEntry(state())?.id).toBe("macbook-early");
    state().nextCard();
    expect(shownEntry(state())?.id).toBe("macbook-late");
    state().nextCard();
    expect(shownEntry(state())?.id).toBe("browser");

    screenStepsMode.leave();
    expect(paged()).toHaveLength(6);
    expect(shownEntry(state())?.id).toBe("browser");
  });

  it("puts another computer's own steps first on its window, found by its device id in any case", async () => {
    vi.stubGlobal("window", {
      infinitary: {
        devices: {
          ownName: () => Promise.resolve({ name: "MacBook" }),
          list: () => Promise.resolve([{ id: "dev-studio", name: "Studio", ownName: "m1studio1" }]),
        },
      },
    });
    useShellStore.setState({
      thisMac: { ...viewOfOlderHome.thisMac, role: "view", deviceId: "dev-studio" },
    });
    state().applyCards([
      ready("macbook", 1, { screenStep: step("MacBook") }),
      ready("studio", 2, { screenStep: step("M1Studio1") }),
    ]);
    screenStepsMode.enter();
    await settled();
    expect(paged()).toEqual(["studio", "macbook"]);
  });

  it("reads another computer's own entry when this window's computer arrives after the queue follows", async () => {
    vi.stubGlobal("window", {
      infinitary: {
        devices: {
          ownName: () => Promise.resolve({ name: "MacBook" }),
          list: () => Promise.resolve([{ id: "dev-studio", name: "Studio" }]),
        },
      },
    });
    stop();
    useShellStore.setState({ thisMac: null });
    stop = followScreenSteps(() => state());
    await settled();
    useShellStore.setState({
      thisMac: { ...viewOfOlderHome.thisMac, role: "view", deviceId: "dev-studio" },
    });
    await settled();
    state().applyCards([
      ready("macbook", 1, { screenStep: step("MacBook") }),
      ready("studio", 2, { screenStep: step("Studio") }),
    ]);
    screenStepsMode.enter();
    expect(paged()).toEqual(["studio", "macbook"]);
  });

  it("does not take the first mate's computer as its own on another computer's window", async () => {
    vi.stubGlobal("window", {
      infinitary: {
        devices: {
          ownName: () => Promise.resolve({ name: "MacBook" }),
          list: () => Promise.resolve([]),
        },
      },
    });
    useShellStore.setState({
      thisMac: { ...viewOfOlderHome.thisMac, role: "view", deviceId: "dev-studio" },
    });
    state().applyCards([
      ready("macbook", 1, { screenStep: step("MacBook") }),
      ready("browser", 2, { screenStep: step("task browser") }),
    ]);
    screenStepsMode.enter();
    await settled();
    expect(paged()).toEqual(["browser", "macbook"]);
  });

  it("holds an arriving unmarked card back, and shows a marked one in its place in the queue", async () => {
    state().applyCards(cards());
    screenStepsMode.enter();
    await settled();
    state().applyCards([
      ...cards(),
      ready("plain-arrival", 95),
      ready("macbook-first", 1, { screenStep: step("MacBook") }),
    ]);
    expect(paged()).toEqual(["macbook-first", "macbook-early", "macbook-late", "browser", "ultra"]);
  });

  it("ends by itself when the last marked card goes", () => {
    state().applyCards(cards());
    screenStepsMode.enter();
    state().applyCards(cards().filter((one) => !one.screenStep));
    expect(screenStepsMode.on()).toBe(false);
    expect(paged()).toEqual(["plain-new", "plain-old"]);
  });

  it("counts only marked cards a person can page to", () => {
    expect(markedCards(cards()).map((one) => one.id)).toEqual([
      "browser",
      "ultra",
      "macbook-late",
      "macbook-early",
    ]);
    expect(markedCards([ready("away", 1, { screenStep: step("ultra"), minimized: true })])).toEqual(
      [],
    );
  });
});

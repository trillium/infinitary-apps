import { WINDOW_RUN_WORDS } from "@shared/windowRun";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { railStore } from "../plugins/railStore";
import { goToPlace, noPlaceWords, placeExists, taskNamed } from "./goTo";
import { useShellStore } from "./store";
import { resetShell } from "./storeTestKit";

/**
 * `window run tasks.go-to` and `panels.go-to` with `--target` (the approved plan for driving
 * every screen: "Go to a task (a task key)", "Go to a panel"): a task is found by its exact
 * key even when it is closed, and a place that is nothing is the caller's mistake.
 */
const board = vi.hoisted(() => ({
  open: new Map<string, { id: string; key: string; title: string }>(),
  closed: new Map<string, { id: string; key: string; title: string }>(),
}));
const panels = vi.hoisted(() => ({ known: new Set<string>() }));
const rail = vi.hoisted(() => ({ revealed: [] as string[] }));

vi.mock("../cards/taskLinks", () => ({
  taskKeyIndex: {
    watch: () => () => {},
    byId: (id: string) => board.open.get(id),
    task: (key: string) =>
      [...board.open.values(), ...board.closed.values()].find((t) => t.key === key),
    keyOf: (id: string) => (board.open.get(id) ?? board.closed.get(id))?.key,
    rows: () => [...board.open.values()],
  },
}));
vi.mock("../plugins/host", () => ({
  pluginHost: {
    sidePanels: {
      get: (id: string) => (panels.known.has(id) ? { id } : undefined),
      list: () => [],
    },
  },
}));

const opened: string[] = [];
beforeEach(() => {
  resetShell();
  board.open.clear();
  board.closed.clear();
  panels.known.clear();
  rail.revealed.length = 0;
  vi.spyOn(railStore, "reveal").mockImplementation((id: string) => void rail.revealed.push(id));
  vi.spyOn(railStore, "askBodyFocus").mockImplementation(() => {});
  opened.length = 0;
  useShellStore.setState({ openRecord: ((id: string) => opened.push(id)) as never });
});
afterEach(() => {
  vi.restoreAllMocks();
  resetShell();
});

describe("going to a task by its key", () => {
  it("opens the record of an open task and of a closed one found by its exact key", async () => {
    board.open.set("t-open", { id: "t-open", key: "FORK-1", title: "Open one" });
    board.closed.set("t-done", { id: "t-done", key: "FORK-2", title: "Done one" });
    const open = await taskNamed("fork-1");
    const closed = await taskNamed("FORK-2");
    expect(open?.id).toBe("t-open");
    expect(closed?.id).toBe("t-done");
    expect(goToPlace("task", "t-open")).toBe(true);
    expect(goToPlace("task", "t-done")).toBe(true);
    expect(opened).toEqual(["t-open", "t-done"]);
  });

  it("says a task no key names is the caller's mistake and opens nothing", () => {
    expect(placeExists("task", "t-none")).toBe(false);
    expect(noPlaceWords("task", "t-none")).toBe(WINDOW_RUN_WORDS.noTarget("task", "t-none"));
    expect(goToPlace("task", "t-none")).toBe(false);
    expect(opened).toEqual([]);
  });
});

describe("going to a panel by its id", () => {
  it("reveals a known panel and says an unknown id is the caller's mistake", () => {
    panels.known.add("now");
    expect(placeExists("panel", "now")).toBe(true);
    expect(goToPlace("panel", "now")).toBe(true);
    expect(rail.revealed).toEqual(["now"]);
    expect(placeExists("panel", "nothing")).toBe(false);
    expect(goToPlace("panel", "nothing")).toBe(false);
    expect(rail.revealed).toEqual(["now"]);
  });
});

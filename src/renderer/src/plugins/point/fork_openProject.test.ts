import type { TaskBoard } from "@shared/tasks";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useShellStore } from "../../app/store";

/**
 * Opening a project's card from the window (docs/fork_project-cards.md): the captain's answer to the
 * plan's question, "Yes: the window shows only that project while its card is open", and
 * "Hide lets go of a focus the card set unless it changed since".
 */

const world = vi.hoisted(() => ({
  panel: true,
  board: undefined as unknown,
  focus: null as string | null,
}));
const picked = vi.hoisted(() => vi.fn());
vi.mock("../reads/appExecutor", () => ({ boardOnScreen: () => world.board }));
vi.mock("../host", () => ({
  pluginHost: {
    sidePanels: {
      get: (panel: string) =>
        panel === "projects" && world.panel
          ? {
              id: "projects",
              cardViews: ["project"],
              cards: { project: { view: "project", title: "Project" } },
            }
          : undefined,
    },
  },
  useContributions: () => [],
}));
const rail = vi.hoisted(() => ({ hydrated: true, listeners: new Set<() => void>() }));
vi.mock("../railStore", () => ({
  railStore: {
    hydrated: () => rail.hydrated,
    subscribe: (listener: () => void) => {
      rail.listeners.add(listener);
      return () => rail.listeners.delete(listener);
    },
  },
}));
vi.mock("../../app/projectFocus", () => ({
  heldProjectFocus: () => world.focus,
  projectFocus: {
    pick: (id: string | null) => {
      picked(id);
      world.focus = id;
    },
  },
}));

const { openProject, projectCardKey, startProjectCardFocus } = await import("./fork_openProject");

const board = {
  seq: 1,
  at: 1,
  projects: [
    { id: "p-bar", key: "BAR", name: "barterboo-posters" },
    { id: "p-fork", key: "FORK", name: "infinitary-apps-fork" },
  ],
  tasks: [],
} as unknown as TaskBoard;

const cardsOf = () =>
  useShellStore.getState().records.flatMap((held) => ("panelCard" in held ? [held.panelCard] : []));

const storage = new Map<string, string>();
vi.stubGlobal("localStorage", {
  getItem: (key: string) => storage.get(key) ?? null,
  setItem: (key: string, value: string) => void storage.set(key, value),
  removeItem: (key: string) => void storage.delete(key),
});

let stop = () => {};
beforeEach(() => {
  storage.clear();
  rail.hydrated = true;
  rail.listeners.clear();
  world.panel = true;
  world.board = board;
  world.focus = null;
  picked.mockClear();
  useShellStore.setState({ records: [], cards: [], cardIndex: 0, view: "home" });
  stop = startProjectCardFocus();
});
afterEach(() => stop());

describe("opening a project's card", () => {
  it("puts up one wide, fill-height card per project and focuses the window on it", () => {
    expect(openProject("p-bar")).toBe(true);
    expect(cardsOf().map((card) => [card.id, card.title, card.width, card.height])).toEqual([
      [projectCardKey("p-bar"), "barterboo-posters", "wide", "fill"],
    ]);
    expect(picked).toHaveBeenLastCalledWith("p-bar");
    expect(openProject("p-bar")).toBe(true);
    expect(cardsOf()).toHaveLength(1);
  });

  it("opens nothing while the panel is off or for a project the board does not list", () => {
    expect(openProject("p-gone")).toBe(false);
    world.panel = false;
    expect(openProject("p-bar")).toBe(false);
    expect(cardsOf()).toEqual([]);
    expect(picked).not.toHaveBeenCalled();
  });
});

describe("letting go of the focus a card set", () => {
  const hide = (id: string) => useShellStore.getState().closePanelCard("projects", id);

  it("gives back the focus the window had when the card goes", () => {
    world.focus = "p-fork";
    openProject("p-bar");
    expect(world.focus).toBe("p-bar");
    hide(projectCardKey("p-bar"));
    expect(picked).toHaveBeenLastCalledWith("p-fork");
  });

  it("lets go to every project when none was focused before", () => {
    openProject("p-bar");
    hide(projectCardKey("p-bar"));
    expect(picked).toHaveBeenLastCalledWith(null);
  });

  it("keeps a focus the person changed while the card was open", () => {
    openProject("p-bar");
    world.focus = "p-fork";
    picked.mockClear();
    hide(projectCardKey("p-bar"));
    expect(picked).not.toHaveBeenCalled();
  });

  it("changes nothing when the window was already focused on the project", () => {
    world.focus = "p-bar";
    openProject("p-bar");
    picked.mockClear();
    hide(projectCardKey("p-bar"));
    expect(picked).not.toHaveBeenCalled();
  });
});

describe("a focus that outlives its cards", () => {
  const hide = (id: string) => useShellStore.getState().closePanelCard("projects", id);

  it("hands the earlier focus on when a card opened over another is hidden after it", () => {
    world.focus = "p-fork";
    openProject("p-bar");
    openProject("p-fork");
    // Opening barterboo's card picked it; only a pick made by a Hide would restore it.
    picked.mockClear();
    hide(projectCardKey("p-bar"));
    hide(projectCardKey("p-fork"));
    expect(world.focus).toBe("p-fork");
    expect(picked).not.toHaveBeenCalledWith("p-bar");
  });

  it("lets go at the next start of a focus a card set before the window closed", () => {
    openProject("p-bar");
    stop();
    useShellStore.setState({ records: [] });
    expect(world.focus).toBe("p-bar");
    stop = startProjectCardFocus();
    expect(picked).toHaveBeenLastCalledWith(null);
    expect(storage.size).toBe(0);
  });

  it("waits for the saved layout before it lets go, since the focus reads null until then", () => {
    openProject("p-bar");
    stop();
    useShellStore.setState({ records: [] });
    rail.hydrated = false;
    world.focus = null;
    picked.mockClear();
    stop = startProjectCardFocus();
    expect(picked).not.toHaveBeenCalled();
    expect(storage.size).toBe(1);
    world.focus = "p-bar";
    rail.hydrated = true;
    for (const listener of rail.listeners) listener();
    expect(picked).toHaveBeenLastCalledWith(null);
    expect(storage.size).toBe(0);
  });
});

import { describe, expect, it, vi } from "vitest";
import { ShellHome, type ShellHomeHost } from "./shellHome";
import type { ShellOptions } from "./shellOptions";

// The home's own window is built here, not beside the shell, so an outside window run
// reaches it only if this constructor is handed the run handler (the fork's wiring).
const built = vi.hoisted(() => ({ options: [] as Record<string, unknown>[] }));
vi.mock("./view/localWindow", () => ({
  LocalWindow: class {
    constructor(options: Record<string, unknown>) {
      built.options.push(options);
    }
    ready = async () => {};
    inReach = () => true;
    close = () => {};
  },
}));

// Any collaborator the home starts answers with another stand-in, so the start reaches the window.
type Stand = (() => Stand) & { [key: string]: Stand };
const stand = (): Stand =>
  new Proxy((() => stand()) as Stand, {
    get: (_target, key) => (key === "then" ? undefined : stand()),
  });

describe("the home's own window", () => {
  it("is handed the outside window-run handler", async () => {
    built.options.length = 0;
    const windowRuns = vi.fn(async () => ({ ran: true }));
    const connection = stand();
    const options = {
      startCore: async () => stand(),
      startConnection: () => connection,
      localDoor: () => stand(),
      windowRuns,
      relaunch: () => {},
    } as unknown as ShellOptions;
    const host = {
      mode: null,
      attendance: null,
      preferences: { use: () => {} },
      now: () => 0,
      firstMates: {},
      ownPush: () => {},
      readAgainHere: () => {},
      linkBackHere: () => {},
      dropLinks: () => {},
    } as unknown as ShellHomeHost;

    await new ShellHome(options, host).becomeHome();

    expect(built.options).toHaveLength(1);
    expect(built.options[0]?.windowRuns).toBe(windowRuns);
  });
});

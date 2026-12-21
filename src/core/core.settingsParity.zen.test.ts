import { rmSync } from "node:fs";
import type { ActionName } from "@shared/actions";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { fakeHost, quotaFixture } from "../../tests/helpers/bootedCore";
import { scratchDir } from "../../tests/helpers/scratchDirs";
import { type Core, startCore } from "./index";
import { createAppTools } from "./pi/appTools";
import { catalogRefreshesSettled } from "./pi/modelRuntime";

vi.mock("./utilityQos", async (importOriginal) =>
  (await import("../../tests/helpers/unclampedQos")).unclampedQos(importOriginal),
);

/**
 * FORK-905's approved plan: the first mate reads and turns the Zen mode switch and this
 * computer's window in or out of Zen through the same requests Settings makes, and cannot enter
 * Zen while it is not offered. Its own file: core.settingsParity.test.ts is at its size line.
 */
describe("the first mate's Zen mode actions, driven through the whole core", () => {
  let userDataDir: string;
  let core: Core;

  beforeAll(async () => {
    userDataDir = scratchDir("infinitary-parity-zen-");
    process.env.PI_OFFLINE = "1";
    quotaFixture("infinitary-parity-zen-quota-", []);
    core = await startCore({
      ...fakeHost(userDataDir).host,
      browser: {
        open: async () => {
          throw new Error("Settings must not open a task browser.");
        },
      },
    });
  }, 60_000);

  afterAll(async () => {
    await core?.dispose();
    await core?.services.workspace.poolSettled();
    await core?.services.workspace.deletionsSettled();
    await catalogRefreshesSettled();
    rmSync(userDataDir, { recursive: true, force: true });
    delete process.env.INFINITARY_QUOTA_FIXTURE_DIR;
  });

  const tool = (name: "app_change" | "app_state") => {
    const found = createAppTools({
      dispatch: core.dispatch,
      actor: () => ({ kind: "firstmate", wake: "captain" }),
    }).find((each) => each.name === name);
    if (!found) throw new Error(`Missing ${name}`);
    return found;
  };
  const operations = () => core.services.tasks.list().filter((task) => task.kind === "operation");
  const asked = async (action: ActionName, value: Record<string, unknown>) => {
    const before = new Set(operations().map((task) => task.id));
    const answer = await tool("app_change").run({ action, value, evidence: "Please." });
    try {
      JSON.parse(answer.text);
    } catch {
      throw new Error(`${action} was refused: ${answer.text}`);
    }
    return operations()
      .filter((task) => !before.has(task.id))
      .map((task) => task.title);
  };
  const appearance = () => core.dispatch("inf:settings:appearance:get", []);
  const line = async (action: string) =>
    JSON.parse((await tool("app_state").run({ area: "appearance" })).text).find(
      (each: { action: string }) => each.action === action,
    ).current;

  it("reads and turns the switch and this window's Zen, refusing Zen while it is not offered", async () => {
    const was = await appearance();
    expect(await line("zen-mode-offered")).toEqual({ on: true });
    expect(await line("zen-mode")).toEqual({ on: false });
    expect(await asked("zen-mode", { on: true })).toEqual(["Zen mode on"]);
    expect(await appearance()).toEqual({ ...was, zen: true });
    expect(await line("zen-mode")).toEqual({ on: true });
    // Off leaves Zen in the same write, so a window never keeps a mode with no way out.
    expect(await asked("zen-mode-offered", { on: false })).toEqual([
      "Zen mode not offered",
      "Zen mode off",
    ]);
    expect(await appearance()).toEqual({ ...was, zenOffered: false });
    expect(await line("zen-mode")).toEqual({ on: false });
    await expect(asked("zen-mode", { on: true })).rejects.toThrow(/not offered/);
    expect(await asked("zen-mode-offered", { on: true })).toEqual(["Zen mode offered"]);
    expect(await appearance()).toEqual(was);
  });
});

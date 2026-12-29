import { rmSync } from "node:fs";
import type { ActionName } from "@shared/actions";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { fakeHost, quotaFixture } from "../../../tests/helpers/bootedCore";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { type Core, startCore } from "../index";
import { createAppTools } from "../pi/appTools";
import { catalogRefreshesSettled } from "../pi/modelRuntime";
import { openDatabase } from "../storage/db";
import { seedProject } from "../workspace/seedProject";

// Not about the utility-QoS clamp: the product's children run at this run's own priority.
vi.mock("../utilityQos", async (importOriginal) =>
  (await import("../../../tests/helpers/unclampedQos")).unclampedQos(importOriginal),
);

/**
 * FORK-1027 part 1 (the captain's ask to see where a project is heading): the
 * project map is on by default, the first mate reads and changes it by asking,
 * one Activity line a change, and what was recorded survives a restart and a
 * switch turned off. The whole core on a scratch folder, the first mate's own
 * tools; no window.
 */
describe("the project map in the whole core", () => {
  let userDataDir: string;
  let core: Core;
  let projectId = "";

  const boot = async () => {
    process.env.PI_OFFLINE = "1";
    quotaFixture("infinitary-project-stages-quota-", []);
    core = await startCore(fakeHost(userDataDir).host);
  };
  const stop = async () => {
    await core.dispose();
    await core.services.workspace.poolSettled();
    await core.services.workspace.deletionsSettled();
    await catalogRefreshesSettled();
  };

  beforeAll(async () => {
    userDataDir = scratchDir("infinitary-project-stages-");
    // The project row is saved before the core opens the same file.
    const db = openDatabase(userDataDir);
    seedProject(db, { id: "barterboo", name: "barterboo-posters", path: "/code/barterboo" });
    db.close();
    await boot();
    projectId =
      core.services.tasks.projects.list().find((p) => p.name === "barterboo-posters")?.id ?? "";
    expect(projectId).not.toBe("");
  }, 60_000);

  afterAll(async () => {
    await stop();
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
    return {
      text: answer.text,
      lines: operations()
        .filter((task) => !before.has(task.id))
        .map((task) => task.title),
    };
  };
  const line = async (action: string) =>
    JSON.parse((await tool("app_state").run({ area: "projects" })).text).find(
      (each: { action: string }) => each.action === action,
    ).current;

  it("starts on, with the five stages and 17 shared gates", async () => {
    expect(await line("project-map")).toEqual({ on: true });
    const map = await line("project-stages");
    expect(map.stages.map((s: { id: string }) => s.id)).toEqual([
      "alpha-1",
      "alpha-2",
      "beta",
      "pre-release",
      "release",
    ]);
    const perStage = (id: string) =>
      map.gates.filter((g: { stage: string }) => g.stage === id).length;
    expect(["alpha-1", "alpha-2", "beta", "pre-release", "release"].map(perStage)).toEqual([
      3, 3, 5, 4, 2,
    ]);
    expect(map.tracks.map((t: { id: string }) => t.id)).toEqual(["production", "personal"]);
  });

  it("sets a goal by asking, with one Activity line, and refuses an unknown stage in words", async () => {
    const done = await asked("project-stages", {
      op: "goal",
      projectId,
      stage: "beta",
      words: "Open to anyone in Los Angeles",
    });
    expect(done.lines).toEqual(["Project map: barterboo-posters now heads for beta"]);
    const map = await line("project-stages");
    expect(map.projects.find((p: { projectId: string }) => p.projectId === projectId).goal).toEqual(
      {
        stage: "beta",
        words: "Open to anyone in Los Angeles",
      },
    );
    const refused = await asked("project-stages", {
      op: "goal",
      projectId,
      stage: "gamma",
      words: "x",
    });
    expect(refused.lines).toEqual([]);
    expect(refused.text).toMatch(/gamma/);
  });

  it("defines, assigns and removes a track by asking, and refuses one that strands the goal", async () => {
    const defined = await asked("project-stages", {
      op: "track",
      track: {
        id: "staging",
        name: "Staging tool",
        last: "alpha-2",
        gates: [
          {
            id: "staging-runs",
            name: "Staging runs",
            how: "Start it from a clean checkout and open its first page.",
            stage: "alpha-1",
          },
        ],
      },
    });
    expect(defined.lines).toEqual(["Project map: added the track Staging tool"]);
    const stranded = await asked("project-stages", {
      op: "project-track",
      projectId,
      trackId: "staging",
    });
    expect(stranded.lines).toEqual([]);
    expect(stranded.text).toMatch(/barterboo-posters/);
    const undefinedTrack = await asked("project-stages", {
      op: "project-track",
      projectId,
      trackId: "nowhere",
    });
    expect(undefinedTrack.lines).toEqual([]);
    expect(undefinedTrack.text).toMatch(/There is no track nowhere\. Tracks: .*production/);
    const removed = await asked("project-stages", { op: "remove-track", trackId: "staging" });
    expect(removed.lines).toEqual(["Project map: removed the track Staging tool"]);
    const tracks = (await line("project-stages")).tracks.map((t: { id: string }) => t.id);
    expect(tracks).toEqual(["production", "personal"]);
  });

  it("keeps the first mate's current value short and answers one project's gates on a named read", async () => {
    const mine = (await line("project-stages")).projects.find(
      (p: { projectId: string }) => p.projectId === projectId,
    );
    expect(mine.name).toBe("barterboo-posters");
    expect(mine.gateCount).toBe(17);
    expect(mine.gateResults).toBeUndefined();
    const named = JSON.parse(
      (await tool("app_state").run({ read: "project.map", args: { project: projectId } })).text,
    ).value;
    expect(named.projects).toHaveLength(1);
    expect(named.projects[0].gates).toHaveLength(17);
    expect(named.projects[0].gates[0]).toMatchObject({
      gate: { id: "runs-from-a-fresh-copy", stage: "alpha-1" },
      latest: null,
    });
  });

  it("assigns, rewrites and changes the ladder by asking, one Activity line each", async () => {
    const assigned = await asked("project-stages", {
      op: "project-track",
      projectId,
      trackId: "production",
    });
    expect(assigned.lines).toEqual(["Project map: barterboo-posters is on the track production"]);
    const rewritten = await asked("project-stages", {
      op: "track",
      track: { id: "personal", name: "Personal tool", last: "alpha-1" },
    });
    expect(rewritten.lines).toEqual(["Project map: rewrote the track Personal tool"]);
    const stage = await asked("project-stages", {
      op: "stage",
      stage: "beta",
      line: "Open to real people in your city",
    });
    expect(stage.lines).toEqual(["Project map: changed the stage beta"]);
    const gate = await asked("project-stages", {
      op: "gate",
      gate: {
        id: "city-pilot",
        name: "City pilot",
        how: "Ask ten people in the city to use it for a week.",
        stage: "beta",
      },
    });
    expect(gate.lines).toEqual(["Project map: added the shared gate City pilot"]);
    const removed = await asked("project-stages", { op: "remove-gate", gateId: "city-pilot" });
    expect(removed.lines).toEqual(["Project map: removed the shared gate City pilot"]);
  });

  it("tells the first mate a recorded result on the named read", async () => {
    core.services.settings.prefixed("project-stages:").set(`p:${projectId}`, {
      goal: { stage: "beta", words: "Open to anyone in Los Angeles" },
      track: "production",
      gates: [
        {
          id: "city-pilot",
          name: "City pilot",
          how: "Ask ten people in the city to use it for a week.",
          stage: "beta",
        },
      ],
      results: {
        "runs-from-a-fresh-copy": [
          {
            status: "passes",
            evidence: "Cloned it fresh and ran the start command.",
            commit: "a".repeat(40),
            at: 1_000,
            task: "BAP-3",
          },
        ],
        "main-journey-works": [
          {
            status: "passes",
            evidence: "Walked it.",
            commit: "a".repeat(40),
            at: 2_000,
            task: "BAP-3",
          },
        ],
        "checks-run-on-every-change": [
          {
            status: "passes",
            evidence: "Green on main.",
            commit: "a".repeat(40),
            at: 3_000,
            task: "BAP-3",
          },
        ],
      },
    });
    core.services.settings
      .prefixed("project-stages:")
      .set(`l:${projectId}`, { "BAP-3": { gate: "runs-from-a-fresh-copy", setter: "captain" } });
    const named = JSON.parse(
      (await tool("app_state").run({ read: "project.map", args: { project: projectId } })).text,
    ).value;
    expect(named.projects[0].links).toEqual({
      "BAP-3": { gate: "runs-from-a-fresh-copy", setter: "captain" },
    });
    expect(named.projects[0].gates[0].latest).toMatchObject({
      status: "passes",
      evidence: "Cloned it fresh and ran the start command.",
      task: "BAP-3",
    });
    const mine = (await line("project-stages")).projects.find(
      (p: { projectId: string }) => p.projectId === projectId,
    );
    expect(mine).toMatchObject({
      passing: 3,
      gateCount: 18,
      stage: "alpha-1",
      next: "alpha-2",
      track: "production",
      ownGates: ["city-pilot"],
    });
  });

  it("turns off and on through the first mate, and keeps the goal while off", async () => {
    const off = await asked("project-map", { on: false });
    expect(off.lines).toEqual(["Project map off"]);
    expect(await line("project-map")).toEqual({ on: false });
    const refused = await asked("project-stages", {
      op: "goal",
      projectId,
      stage: "alpha-2",
      words: "x",
    });
    expect(refused.lines).toEqual([]);
    expect(refused.text).toMatch(/off in Settings/);
    const on = await asked("project-map", { on: true });
    expect(on.lines).toEqual(["Project map on"]);
    const map = await line("project-stages");
    expect(
      map.projects.find((p: { projectId: string }) => p.projectId === projectId).goal.stage,
    ).toBe("beta");
  });

  it("keeps the goal across a restart on the same folder", async () => {
    await stop();
    await boot();
    const map = await line("project-stages");
    expect(map.projects.find((p: { projectId: string }) => p.projectId === projectId).goal).toEqual(
      {
        stage: "beta",
        words: "Open to anyone in Los Angeles",
      },
    );
  }, 60_000);
});

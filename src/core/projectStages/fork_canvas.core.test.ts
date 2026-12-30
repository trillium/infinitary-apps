import { rmSync } from "node:fs";
import type { ActionName } from "@shared/actions";
import { drawCardDiagrams } from "@shared/cardDiagram";
import type { FmEvent } from "@shared/events";
import { taskBoxId } from "@shared/fork_projectCanvas/schema";
import { invokeContract } from "@shared/ipc";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { fakeHost, quotaFixture } from "../../../tests/helpers/bootedCore";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { type Core, startCore } from "../index";
import { createAppTools } from "../pi/appTools";
import { catalogRefreshesSettled } from "../pi/modelRuntime";
import { openDatabase } from "../storage/db";
import { seedTask } from "../tasks/seedTask";
import { TaskService } from "../tasks/taskService";
import { seedProject } from "../workspace/seedProject";

// Not about the utility-QoS clamp: the product's children run at this run's own priority.
vi.mock("../utilityQos", async (importOriginal) =>
  (await import("../../../tests/helpers/unclampedQos")).unclampedQos(importOriginal),
);

/**
 * FORK-2075 (the captain's "canvas view"): the project map's canvas through
 * the whole core. A window reads it over its channel with the linked work in
 * the board's own words, a stored change tells every reader, and the first
 * mate opens it in the window or reads it as a card's figure by asking. The
 * whole core on a scratch folder, the first mate's own tools; no window.
 */
describe("the project canvas in the whole core", () => {
  let userDataDir: string;
  let core: Core;
  let projectId = "";
  let detach = () => {};
  const events: FmEvent[] = [];

  beforeAll(async () => {
    userDataDir = scratchDir("infinitary-project-canvas-");
    // The rows are saved before the core opens the same file.
    const db = openDatabase(userDataDir);
    seedProject(db, { id: "barterboo", name: "barterboo-posters", path: "/code/barterboo" });
    const tasks = new TaskService({ db, strict: true, now: () => Date.now() });
    seedTask(tasks, {
      id: "poster-steps",
      repoId: "barterboo",
      title: "Write the fresh copy steps",
      status: "queued",
      startPolicy: "on-request",
    });
    seedTask(tasks, {
      id: "poster-seed",
      repoId: "barterboo",
      title: "Seed sample posters on first start",
      status: "queued",
      startPolicy: "on-request",
    });
    tasks.close("poster-seed", { status: "done", reason: "finished", actor: "host" });
    db.close();
    process.env.PI_OFFLINE = "1";
    quotaFixture("infinitary-project-canvas-quota-", []);
    core = await startCore(fakeHost(userDataDir).host);
    projectId =
      core.services.tasks.projects.list().find((p) => p.name === "barterboo-posters")?.id ?? "";
    expect(projectId).not.toBe("");
    detach = core.events.subscribe((channel, payload) => {
      if (channel === "inf:event") events.push(payload as FmEvent);
    });
  }, 60_000);

  afterAll(async () => {
    detach();
    await core.services.projectStages?.canvases.settled();
    await core.dispose();
    await core.services.workspace.poolSettled();
    await core.services.workspace.deletionsSettled();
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
    return {
      text: answer.text,
      lines: operations()
        .filter((task) => !before.has(task.id))
        .map((task) => task.title),
    };
  };
  const mapEvents = () =>
    events.filter(
      (event) => event.type === "project_map_changed" || event.type === "project_map_shown",
    );

  it("answers every project in the stage it works toward, with its open work counted", async () => {
    const canvas = await core.dispatch("inf:project-stages:canvas", [{}]);
    expect(canvas).toMatchObject({ on: true, level: "all", refused: null, recheck: null });
    const box = canvas.boxes.find((each) => each.project === projectId && each.kind === "project");
    expect(box?.stage).toBeNull();
    expect(box?.text).toContain("barterboo-posters");
    expect(canvas.svg).toContain(`data-box="${box?.id}"`);
    expect(canvas.svg).toContain("1 open");
  });

  it("tells every reader when a goal is set, and draws the goal's wire", async () => {
    events.length = 0;
    const done = await asked("project-stages", {
      op: "goal",
      projectId,
      stage: "beta",
      words: "Open to anyone in Los Angeles",
    });
    expect(done.lines).toEqual(["Project map: barterboo-posters now heads for beta"]);
    expect(mapEvents()).toContainEqual({ type: "project_map_changed", projectId });
    const canvas = await core.dispatch("inf:project-stages:canvas", [{}]);
    expect(canvas.svg).toContain("11 gates to go");
    expect(canvas.boxes.map((each) => each.kind)).toContain("goal");
  });

  it("draws one project's linked work under its gate, open and finished, by the board's own keys", async () => {
    core.services.settings.prefixed("project-stages:").set(`l:${projectId}`, {
      "poster-steps": { gate: "runs-from-a-fresh-copy", setter: "captain" },
      "poster-seed": { gate: "runs-from-a-fresh-copy", setter: "captain" },
    });
    const canvas = await core.dispatch("inf:project-stages:canvas", [{ project: projectId }]);
    expect(canvas).toMatchObject({
      level: "project",
      refused: null,
      project: { id: projectId, name: "barterboo-posters" },
    });
    const open = canvas.boxes.find((each) => each.id === taskBoxId("poster-steps"));
    const gate = canvas.boxes.find((each) => each.id === "g-runs-from-a-fresh-copy");
    expect(open).toMatchObject({ kind: "task", task: "poster-steps", stage: "alpha-1" });
    expect(open?.x).toBe(gate?.x);
    expect(open?.y).toBeGreaterThan(gate?.y ?? 0);
    const key = core.services.tasks.get("poster-steps")?.key ?? "";
    expect(key).not.toBe("");
    expect(open?.text).toContain(`${key} Write the fresh copy steps`);
    expect(canvas.svg).toContain(key);
    expect(canvas.boxes.find((each) => each.id === taskBoxId("poster-seed"))).toMatchObject({
      stack: "s-g-runs-from-a-fresh-copy",
    });
    expect(canvas.frames.find((each) => each.id === "s-g-runs-from-a-fresh-copy")).toMatchObject({
      stackedBoxCount: 1,
    });
    // The folder is no repository here, so the measure ends with nothing counted and says so.
    await core.services.projectStages?.canvases.settled();
    const settled = await core.dispatch("inf:project-stages:canvas", [{ project: projectId }]);
    expect(settled.recheck).toMatchObject({ running: false });
  });

  it("opens the map in the window by asking, one pointing event and one Activity line a time", async () => {
    events.length = 0;
    const one = await asked("show-project-map", { project: "barterboo-posters" });
    expect(one.lines).toEqual(["opened the project map on barterboo-posters"]);
    const all = await asked("show-project-map", {});
    expect(all.lines).toEqual(["opened the project map"]);
    expect(mapEvents()).toEqual([
      { type: "project_map_shown", projectId },
      { type: "project_map_shown" },
    ]);
    const unknown = await asked("show-project-map", { project: "nowhere" });
    expect(unknown.lines).toEqual([]);
    expect(unknown.text).toMatch(/No project nowhere/);
    expect(mapEvents()).toHaveLength(2);
  });

  it("gives the first mate the canvas as a figure a card draws", async () => {
    const whole = JSON.parse((await tool("app_state").run({ read: "project.canvas" })).text).value;
    // A refused drawing throws; a drawn one answers the body with the figure's picture in it.
    const all = drawCardDiagrams(`<p>Every project.</p>${whole.figure}`);
    expect(all.body).toContain("<svg");
    expect(all.body).toContain("barterboo-posters");
    const one = JSON.parse(
      (await tool("app_state").run({ read: "project.canvas", args: { project: projectId } })).text,
    ).value;
    const drawn = drawCardDiagrams(one.figure);
    expect(drawn.body).toContain("<svg");
    expect(drawn.body).toContain("Goal: Beta");
    expect(drawn.body).toContain("Runs from a fresh");
  });

  it("asks for the figure's project, so no page takes a figure with its first reads", async () => {
    // A browser test's page is given every read that can be asked with nothing, inside a
    // script of its own, and a figure's script element would end that script.
    const { request } = invokeContract["inf:project-stages:figure"];
    expect(request.safeParse([]).success).toBe(false);
    const { figure } = await core.dispatch("inf:project-stages:figure", [null]);
    expect(figure).toContain("</script>");
    expect(drawCardDiagrams(figure).body).toContain("barterboo-posters");
  });

  it("answers nothing to draw and refuses the first mate while the switch is off", async () => {
    events.length = 0;
    await asked("project-map", { on: false });
    expect(mapEvents()).toContainEqual({ type: "project_map_changed" });
    const canvas = await core.dispatch("inf:project-stages:canvas", [{}]);
    expect(canvas).toMatchObject({ on: false, boxes: [], svg: "" });
    const shown = await asked("show-project-map", {});
    expect(shown.lines).toEqual([]);
    expect(shown.text).toMatch(/off in Settings/);
    const figure = await tool("app_state").run({ read: "project.canvas" });
    expect(figure.text).toMatch(/off in Settings/);
    await asked("project-map", { on: true });
    expect((await core.dispatch("inf:project-stages:canvas", [{}])).on).toBe(true);
  });
});

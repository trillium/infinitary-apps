import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { DiagramRefusedError, drawCardDiagrams } from "@shared/cardDiagram";
import { drawPlan } from "@shared/fork_projectCanvas/canvas";
import type { CanvasTask } from "@shared/fork_projectCanvas/model";
import { ProjectStagesRefusal } from "@shared/projectStages";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { taskOf } from "../../../tests/helpers/fork_projectCanvasFacts";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { openInMemoryDatabase } from "../storage/db";
import { SettingsStore } from "../storage/settingsStore";
import { type ProjectCanvasDeps, ProjectCanvases, RECHECK_AFTER_MS } from "./fork_canvas";
import { ProjectStagesService } from "./service";
import { ProjectStagesStore } from "./store";

/**
 * The project canvas at the home on a real git repository and a real SQLite
 * `settings` table (FORK-2075, "Stable while reevaluated"): a read answers
 * the stored results at once, says when they were last measured against the
 * main line and that a new measure runs, and the next read after it ends
 * draws the same boxes with the new counts.
 */
const git = (dir: string, ...args: string[]) =>
  execFileSync("git", ["-C", dir, ...args], { encoding: "utf8" }).trim();

describe("the project canvas at the home", () => {
  let repo: string;
  let first: string;
  let now = 1_000_000;
  const changed = vi.fn<(projectId?: string) => void>();
  const store = new ProjectStagesStore(new SettingsStore(openInMemoryDatabase()), changed);
  const shop = { id: "proj-shop", key: "SHOP", name: "storefront", archivedAt: null };
  const notes = { id: "proj-notes", key: "NOTE", name: "field-notes", archivedAt: null };
  const service = new ProjectStagesService({
    store,
    projects: { get: (id) => [shop, notes].find((p) => p.id === id), list: () => [shop, notes] },
    repoDirs: (id) => (id === shop.id ? [repo] : []),
    taskProject: (taskId) => (taskId.startsWith("t") ? shop.id : undefined),
    now: () => now,
  });
  const tasks: CanvasTask[] = [
    taskOf("t1", "SHOP-1", "Build from a clean clone", { finished: true, word: "Done" }),
    taskOf("t2", "SHOP-2", "Document the start steps", { finished: true, word: "Done" }),
    taskOf("t4", "SHOP-4", "Choose the checkout wording", { word: "Waiting on you", onYou: true }),
  ];
  // Each measure waits here until the test lets it go, so "at once" is not a race.
  let held: Promise<void> = Promise.resolve();
  let fails = false;
  const measures = vi.fn();
  let draw: ProjectCanvasDeps["draw"];
  const canvases = new ProjectCanvases({
    draw: (plan) => (draw ?? drawPlan)(plan),
    service: {
      on: () => service.on(),
      read: (projectId) => service.read(projectId),
      commitCounts: async (projectId) => {
        measures(projectId);
        await held;
        if (fails) throw new Error("git could not read the folder");
        return service.commitCounts(projectId);
      },
    },
    projects: () =>
      [shop, notes].map((project) => ({
        id: project.id,
        key: project.key,
        name: project.name,
        archived: false,
        counts: { needsYou: 0, waitingOnYou: 1, open: 3, active: 2, doneRecent: 0 },
      })),
    tasks: (ids) => tasks.filter((task) => ids.includes(task.id)),
    now: () => now,
    changed,
  });
  const asked = { setter: "firstmate" as const };
  const result = (gateId: string, status: "passes" | "partly" | "fails") =>
    service.change(
      {
        op: "result",
        projectId: shop.id,
        gateId,
        status,
        evidence: "Seen on the live site.",
        commit: first,
        task: "SHOP-9",
      },
      asked,
    );
  const hold = () => {
    let release = () => {};
    held = new Promise<void>((resolve) => {
      release = resolve;
    });
    return release;
  };
  const places = (canvas: Awaited<ReturnType<typeof canvases.read>>) =>
    canvas.boxes.map((box) => [box.id, box.x, box.y, box.width, box.height]);

  beforeAll(async () => {
    repo = scratchDir("project-canvas-repo-");
    git(repo, "init", "-q", "-b", "main");
    git(repo, "config", "user.email", "a@example.com");
    git(repo, "config", "user.name", "A");
    writeFileSync(join(repo, "a.txt"), "1");
    git(repo, "add", ".");
    git(repo, "commit", "-q", "-m", "one");
    first = git(repo, "rev-parse", "HEAD");
    await service.change(
      { op: "goal", projectId: shop.id, stage: "release", words: "Open to anyone" },
      asked,
    );
    await service.change({ op: "project-track", projectId: shop.id, trackId: "production" }, asked);
    await result("runs-from-a-fresh-copy", "passes");
    await result("main-journey-works", "fails");
    for (const [taskId, gate] of [
      ["t1", "runs-from-a-fresh-copy"],
      ["t2", "runs-from-a-fresh-copy"],
      ["t4", "main-journey-works"],
    ] as const)
      await service.change({ op: "link", taskId, gate }, asked);
    for (const name of ["two", "three"]) {
      writeFileSync(join(repo, "a.txt"), name);
      git(repo, "commit", "-qam", name);
    }
  });

  it("tells readers of every write to the stored map, naming the project it belongs to", () => {
    expect(changed).toHaveBeenCalledWith(shop.id);
    expect(changed.mock.calls.every(([projectId]) => projectId === shop.id)).toBe(true);
  });

  it("answers the stored results at once, marked as being measured, before any git run ends", async () => {
    changed.mockClear();
    const release = hold();
    const stale = await canvases.read({ project: shop.id });
    expect(measures).toHaveBeenCalledTimes(1);
    expect(stale).toMatchObject({
      on: true,
      level: "project",
      project: { id: shop.id, name: "storefront" },
      refused: null,
      recheck: { at: null, running: true },
    });
    expect(stale.svg).toContain("fails\u2003");
    expect(stale.svg).toContain("counting commits…");
    expect(stale.boxes.find((box) => box.id === "t-t4")).toMatchObject({
      kind: "task",
      task: "t4",
    });
    expect(changed).not.toHaveBeenCalled();

    // A second reader while it runs starts no second measure.
    await canvases.read({ project: shop.id });
    expect(measures).toHaveBeenCalledTimes(1);

    release();
    await canvases.settled();
    expect(changed).toHaveBeenCalledExactlyOnceWith(shop.id);
    const fresh = await canvases.read({ project: shop.id });
    expect(fresh.recheck).toEqual({ at: now, running: false });
    expect(fresh.svg).toContain("2 commits since");
    expect(fresh.svg).not.toContain("counting commits…");
    // The swap moves nothing: every box is where the stale answer drew it.
    expect(places(fresh)).toEqual(places(stale));
    expect(fresh.bounds).toEqual(stale.bounds);
  });

  it("measures again only once the kept measure is a minute old, with the kept counts in sight meanwhile", async () => {
    measures.mockClear();
    now += RECHECK_AFTER_MS - 1;
    expect((await canvases.read({ project: shop.id })).recheck?.running).toBe(false);
    expect(measures).not.toHaveBeenCalled();

    writeFileSync(join(repo, "a.txt"), "four");
    git(repo, "commit", "-qam", "four");
    now += 1;
    const release = hold();
    const stale = await canvases.read({ project: shop.id });
    expect(stale.recheck).toEqual({ at: now - RECHECK_AFTER_MS, running: true });
    expect(stale.svg).toContain("2 commits since");
    release();
    await canvases.settled();
    const fresh = await canvases.read({ project: shop.id });
    expect(fresh.recheck).toEqual({ at: now, running: false });
    expect(fresh.svg).toContain("3 commits since");
    expect(places(fresh)).toEqual(places(stale));
  });

  it("measures again at once when a reader asks, once for each ask", async () => {
    measures.mockClear();
    const asking = await canvases.read({ project: shop.id, again: 7 });
    expect(asking.recheck?.running).toBe(true);
    await canvases.settled();
    expect(measures).toHaveBeenCalledTimes(1);
    // The same subscription read again asks nothing new.
    expect((await canvases.read({ project: shop.id, again: 7 })).recheck?.running).toBe(false);
    expect(measures).toHaveBeenCalledTimes(1);
    expect((await canvases.read({ project: shop.id, again: 8 })).recheck?.running).toBe(true);
    await canvases.settled();
    expect(measures).toHaveBeenCalledTimes(2);
  });

  it("keeps the last measure when a new one fails, and still tells readers it ended", async () => {
    changed.mockClear();
    const before = await canvases.read({ project: shop.id });
    fails = true;
    await canvases.read({ project: shop.id, again: 9 });
    await canvases.settled();
    fails = false;
    expect(changed).toHaveBeenCalledExactlyOnceWith(shop.id);
    const after = await canvases.read({ project: shop.id });
    expect(after.recheck).toEqual(before.recheck);
    expect(after.svg).toContain("3 commits since");
  });

  it("shows a new result on the next read with no wait, and its write tells readers", async () => {
    changed.mockClear();
    await result("main-journey-works", "partly");
    expect(changed).toHaveBeenCalledWith(shop.id);
    const canvas = await canvases.read({ project: shop.id });
    expect(canvas.svg).toContain("partly\u2003");
    expect(canvas.svg).not.toContain("fails\u2003");
    expect(canvas.svg).toContain("3 commits since");
  });

  it("stacks finished work, opens a stack in place, and lists what a stack hides for Find", async () => {
    const stack = "s-g-runs-from-a-fresh-copy";
    const stacked = await canvases.read({ project: shop.id });
    expect(stacked.frames.find((frame) => frame.id === stack)?.stackedBoxCount).toBe(2);
    expect(stacked.boxes.map((box) => box.id)).not.toContain("t-t2");
    expect(stacked.inner).toEqual([
      { project: "", box: "t-t2", stack, text: "SHOP-2 Document the start steps Done" },
    ]);
    const opened = await canvases.read({ project: shop.id, open: [stack] });
    expect(opened.boxes.map((box) => box.id)).toContain("t-t2");
    expect(opened.inner).toEqual([]);
    expect(opened.frames.find((frame) => frame.id === stack)?.stackedBoxCount).toBeNull();
    const shown = await canvases.read({ project: shop.id, finished: "shown" });
    expect(shown.finished).toBe("shown");
    expect(places(shown)).toEqual(places(opened));
  });

  it("draws every project by stage with no git run, counts and what Find matches inside", async () => {
    measures.mockClear();
    const all = await canvases.read({});
    expect(measures).not.toHaveBeenCalled();
    expect(all).toMatchObject({ level: "all", project: null, recheck: null, refused: null });
    expect(all.boxes.find((box) => box.id === "p-proj-shop")).toMatchObject({
      kind: "project",
      project: shop.id,
      stage: "alpha-1",
    });
    expect(all.boxes.find((box) => box.id === "p-proj-notes")).toMatchObject({ stage: null });
    expect(all.svg).toContain("5 open\u20031 on you");
    expect(all.svg).toContain("16 gates to go");
    expect(all.inner.find((inner) => inner.box === "t-t4")).toMatchObject({ project: shop.id });
  });

  it("answers a project that is gone with no project and nothing drawn", async () => {
    const gone = await canvases.read({ project: "proj-gone" });
    expect(gone).toMatchObject({ on: true, level: "project", project: null, svg: "", boxes: [] });
  });

  it("gives the first mate the canvas as a figure the card tool draws, a stack named on its top card", async () => {
    const { figure } = await canvases.figure(shop.id);
    expect(figure).toMatch(
      /^<figure aria-label="Project map: storefront"><script type="application\/json" data-inf-diagram>/,
    );
    expect(figure).toContain('"canvas":true');
    const drawn = drawCardDiagrams(`<p>Where storefront stands.</p>${figure}`);
    expect(drawn.body).toContain("<svg");
    expect(drawn.body).toContain("Main journey works");
    expect(drawn.body).toContain("2 finished");
    expect(drawn.body).not.toContain("Document the start steps");
    const all = drawCardDiagrams((await canvases.figure(undefined)).figure);
    expect(all.body).toContain("storefront");
    await expect(canvases.figure("proj-gone")).rejects.toBeInstanceOf(ProjectStagesRefusal);
  });

  it("refuses a canvas whose layout has a fault, naming it, with nothing drawn", async () => {
    draw = () => {
      throw new DiagramRefusedError(['Diagram "Project map": box "a" covers box "b".']);
    };
    try {
      const refused = await canvases.read({});
      expect(refused.refused).toBe(
        'The map cannot be drawn. Diagram "Project map": box "a" covers box "b".',
      );
      expect(refused).toMatchObject({ svg: "", boxes: [], frames: [] });
    } finally {
      draw = undefined;
    }
  });

  it("names the project the first mate asks to open, by id, key or name", () => {
    expect(canvases.shown(undefined)).toBeNull();
    for (const ref of [shop.id, "shop", "Storefront"])
      expect(canvases.shown(ref)).toEqual({ id: shop.id, name: "storefront" });
    expect(() => canvases.shown("nowhere")).toThrow(/No project nowhere/);
  });

  it("answers only whether the map is on to a probe, and an empty canvas while it is off", async () => {
    expect(await canvases.read({ probe: true })).toMatchObject({ on: true, svg: "", boxes: [] });
    changed.mockClear();
    service.setOn(false);
    expect(changed).toHaveBeenCalledExactlyOnceWith(undefined);
    expect(await canvases.read({ probe: true })).toMatchObject({ on: false });
    expect(await canvases.read({})).toMatchObject({ on: false, svg: "", boxes: [] });
    expect(await canvases.read({ project: shop.id })).toMatchObject({ on: false, recheck: null });
    expect(() => canvases.shown(shop.id)).toThrow(/Project map is off/);
    await expect(canvases.figure(shop.id)).rejects.toThrow(/Project map is off/);
    service.setOn(true);
  });

  it("starts no measure once it is stopped", async () => {
    measures.mockClear();
    canvases.stop();
    const canvas = await canvases.read({ project: shop.id, again: 99 });
    expect(canvas.recheck?.running).toBe(false);
    expect(measures).not.toHaveBeenCalled();
  });
});

import { describe, expect, it } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { openDatabase } from "../storage/db";
import { seedTask, type TaskSeed } from "../tasks/seedTask";
import { TaskService } from "../tasks/taskService";
import { heldForPace, paceMayHold, paceWaiting } from "./fork_paceHold";

// Named through heldForPace: importing crewCore here puts this file two hops from CrewmateCards,
// which the test selector's own check does not allow for a test that reads none of its parts.
type Core = Parameters<typeof heldForPace>[0];

/**
 * Intent: the approved pacing plan's card: a follow-up a crewmate files waits;
 * never held are running work, Urgent tasks, anything the captain pressed
 * Start on or said, and any follow-up that work you asked for waits on.
 */
function setup(holding = true) {
  const tasks = new TaskService({ db: openDatabase(scratchDir("pace-hold-")), strict: true });
  seedTask(tasks, { id: "origin", title: "Fix the harbour map export", status: "idle" });
  const followup = (id: string, title: string) => {
    tasks.fileFollowup({
      id,
      originId: "origin",
      title,
      goal: `${title} is done.`,
      prompt: "",
      why: "Noticed while fixing the export.",
    });
    return id;
  };
  const queued = (seed: Partial<TaskSeed> & { id: string }) =>
    seedTask(tasks, { title: seed.id, status: "queued", ...seed });
  const core = { options: { tasks, pace: { read: () => ({ holding }) } } } as unknown as Core;
  const held = (id: string, captain = false) => heldForPace(core, tasks.get(id)!, captain);
  return { tasks, followup, queued, held };
}

describe("heldForPace", () => {
  it("holds a crewmate's follow-up and saves its wait while use is ahead", () => {
    const f = setup();
    f.followup("lines", "Coil the mooring lines");
    expect(f.held("lines")).toBe(true);
    expect(f.tasks.get("lines")?.shape?.weekly_pace?.since).toEqual(expect.any(Number));
  });

  it("lets it go and clears the wait once pace no longer holds", () => {
    const ahead = setup();
    ahead.followup("lines", "Coil the mooring lines");
    ahead.held("lines");
    const under = { options: { tasks: ahead.tasks, pace: { read: () => ({ holding: false }) } } };
    expect(heldForPace(under as unknown as Core, ahead.tasks.get("lines")!, false)).toBe(false);
    expect(ahead.tasks.get("lines")?.shape?.weekly_pace).toBeUndefined();
  });

  it("never holds it again once the captain started it", () => {
    const f = setup();
    f.followup("lines", "Coil the mooring lines");
    expect(f.held("lines", true)).toBe(false);
    expect(f.held("lines")).toBe(false);
  });

  it("never holds work no crewmate filed, or an Urgent follow-up", () => {
    const f = setup();
    f.queued({ id: "asked" });
    f.followup("urgent", "Stop the leak in the bilge");
    f.tasks.updateFields("urgent", { priority: 0 }, "host");
    expect(f.held("asked")).toBe(false);
    expect(f.held("urgent")).toBe(false);
  });

  it("never holds a follow-up the captain has said something about", () => {
    const f = setup();
    f.followup("lines", "Coil the mooring lines");
    f.tasks.capture.openAsk({ id: "ask", text: "Do the mooring lines too." });
    f.tasks.capture.attachAsk("ask", "lines", "tool:update_task");
    expect(paceMayHold(f.tasks, f.tasks.get("lines")!)).toBe(false);
  });

  // A follow-up the captain queued is their work, so what it waits on goes first.
  it("never holds a follow-up that the captain's own queued follow-up waits on", () => {
    const f = setup();
    f.followup("lines", "Coil the mooring lines");
    f.followup("locker", "Clear the forward locker");
    f.tasks.graph.insertLink("lines", "locker", "blocks", "host", 1);
    expect(paceMayHold(f.tasks, f.tasks.get("lines")!)).toBe(true);
    f.held("locker", true);
    expect(f.held("lines")).toBe(false);
  });

  // The plan card: it waits, its tile says why, and you can press Start on it.
  it("spends a start time that has passed, so the wait is pace's alone", () => {
    const f = setup();
    f.followup("lines", "Coil the mooring lines");
    f.tasks.updateFields("lines", { startPolicy: "on-request" }, "host");
    f.tasks.placement.setGate("lines", { kind: "at-time", until: Date.UTC(2026, 0, 4, 9) });
    expect(f.held("lines")).toBe(true);
    expect(f.tasks.get("lines")).toMatchObject({ startPolicy: "when-ready" });
    expect(f.tasks.get("lines")?.gate ?? null).toBeNull();
  });

  it("never holds a follow-up made a part of asked work", () => {
    const f = setup();
    f.queued({ id: "refit" });
    f.followup("lines", "Coil the mooring lines");
    f.tasks.setParent("lines", "refit", "firstmate");
    expect(f.held("lines")).toBe(false);
  });

  it("counts as waiting only the held tasks that pace alone keeps from starting", () => {
    const f = setup();
    f.followup("lines", "Coil the mooring lines");
    f.followup("locker", "Clear the forward locker");
    f.held("lines");
    f.held("locker");
    f.tasks.updateFields("locker", { startPolicy: "on-request" }, "host");
    expect(paceWaiting(f.tasks)).toBe(1);
  });

  it("never holds a follow-up that asked work waits on, directly or through another", () => {
    const f = setup();
    f.followup("lines", "Coil the mooring lines");
    f.followup("locker", "Clear the forward locker");
    f.queued({ id: "sail", blockedBy: ["locker"] });
    expect(f.held("locker")).toBe(false);
    expect(f.held("lines")).toBe(true);
    f.tasks.graph.insertLink("lines", "locker", "blocks", "host", 1);
    expect(f.held("lines")).toBe(false);
  });
});

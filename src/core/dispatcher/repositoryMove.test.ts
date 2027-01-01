/**
 * A move's rules (INF-8221's approved plan, the project-file-rules part:
 * a repository joining a project, by adding or a move, brings its rules
 * turned off; docs/project-files.md, "Projects and moves"). The move runs
 * through the real Scheduler; the registry and task record answer the move.
 */
import { describe, expect, it } from "vitest";
import { Scheduler } from "../orchestrator/scheduler";
import { openInMemoryDatabase } from "../storage/db";
import type { ProjectRecord } from "../storage/projectStore";
import { ScheduleStore } from "../storage/scheduleStore";
import type { RepositoryMove } from "../workspace/repositoryMove";
import { moveRepositories } from "./repositoryMove";

const NOW = Date.parse("2026-12-01T12:00:00Z");
const SEA = { id: "project-sea", key: "SEA", name: "Sea" };

function moving(empties: boolean, carried: string[][] = []) {
  const scheduler = new Scheduler({
    store: new ScheduleStore(openInMemoryDatabase()),
    notify: () => null,
    broadcastEvent: () => {},
    now: () => NOW,
  });
  const rule = scheduler.adoptFileRule(
    { repoId: "repo-harbour", key: "outside-intake", commit: "a".repeat(40) },
    {
      name: "Outside intake",
      spec: { kind: "every", minutes: 60 },
      prompt: "Reply to each reporter.",
    },
    "project-docks",
  );
  scheduler.update(rule.id, {}, { enable: true });
  const app = scheduler.create(
    { kind: "every", minutes: 60 },
    "Sum up the docks.",
    true,
    "Docks summary",
    "project-docks",
  );
  const move: RepositoryMove = {
    repos: [{ id: "repo-harbour", name: "harbour", from: "project-docks" }],
    sources: [{ id: "project-docks", key: "DOCK", name: "Docks", empties }],
    target: { kind: "existing", ...SEA },
  };
  const services = {
    scheduler,
    repos: { planMove: () => move, applyMove: () => SEA as ProjectRecord, namesMoved: () => {} },
    projectStages: {
      service: { carryMap: (from: string, to: string) => carried.push([from, to]) },
    },
    tasks: {
      tasksJoining: () => [],
      joinWithRepositories: (_move: unknown, _by: unknown, rows: () => unknown) => {
        rows();
        return 0;
      },
    },
  } as unknown as Parameters<typeof moveRepositories>[0];
  moveRepositories(services, ["repo-harbour"], SEA.id);
  return { scheduler, rule, app };
}

describe("moving a repository with rules in its files", () => {
  for (const empties of [false, true])
    it(`brings its rules to the new project turned off${empties ? ", when the move empties its project" : ""}`, () => {
      const { scheduler, rule, app } = moving(empties);
      expect(scheduler.rule(rule.id)).toMatchObject({
        projectId: SEA.id,
        state: "draft",
        captainRequested: false,
        revision: rule.revision,
      });
      expect(scheduler.rule(app.id)).toMatchObject({
        projectId: empties ? SEA.id : "project-docks",
        state: "enabled",
      });
    });
});

// FORK-1149: a project's release map goes with its repositories only when the move empties it.
describe("moving a repository out of a project with a release map", () => {
  it("carries the map of an emptied project onto the one it joined, and of no other", () => {
    const emptied: string[][] = [];
    moving(true, emptied);
    expect(emptied).toEqual([["project-docks", SEA.id]]);
    const kept: string[][] = [];
    moving(false, kept);
    expect(kept).toEqual([]);
  });
});

import { describe, expect, it } from "vitest";
import { freshDatabase } from "../../../tests/helpers/database";
import { seedProject } from "../workspace/seedProject";
import { TaskService } from "./taskService";

// FORK-89's approved plan: a project's name and a number name the same task
// as its short key does, and a stored key always wins.
function setup(names: { id: string; name: string; key?: string }[]) {
  const db = freshDatabase();
  for (const [at, project] of names.entries()) {
    seedProject(db, {
      id: project.id,
      name: project.name,
      path: `/fleet/${project.id}`,
      delivery: "direct-pr",
      addedAt: at + 1,
      ...(project.key ? { key: project.key } : {}),
    });
  }
  const tasks = new TaskService({
    db,
    repos: { get: () => ({ delivery: "direct-pr" as const }) },
    now: () => 1_000,
    strict: true,
  });
  return tasks;
}

describe("resolving a task by project name and number", () => {
  const tasks = setup([{ id: "r1", name: "Lighthouse", key: "LIGH" }]);
  const one = tasks.create({ id: "a", title: "A", prompt: "p", repoId: "r1" });
  const two = tasks.create({ id: "b", title: "B", prompt: "p", repoId: "r1" });

  it("reads the stored key as before, in any case", () => {
    expect([one.key, two.key]).toEqual(["LIGH-1", "LIGH-2"]);
    expect(tasks.resolve("ligh-2")?.id).toBe("b");
  });

  it.each(["lighthouse-2", "Lighthouse-2", "LIGHTHOUSE – 2", "lighthouse 2", "  lighthouse-2 "])(
    "reads %s as LIGH-2",
    (written) => {
      expect(tasks.resolve(written)?.id).toBe("b");
      expect(tasks.byKey(written)?.key).toBe("LIGH-2");
    },
  );

  it("names no task for a name with no such number or no such project", () => {
    expect(tasks.resolve("lighthouse-9")).toBeUndefined();
    expect(tasks.resolve("scratch-1")).toBeUndefined();
  });

  it("finds the project by its name part, a stored key first", () => {
    expect(tasks.projects.byKeyOrName("Lighthouse")?.key).toBe("LIGH");
    expect(tasks.projects.byKeyOrName("ligh")?.key).toBe("LIGH");
    expect(tasks.projects.byKeyOrName("nothing")).toBeUndefined();
  });

  it("leaves byKey exact, so a key being free is never confused with a name", () => {
    expect(tasks.projects.byKey("lighthouse")).toBeUndefined();
  });
});

describe("a reference written as a project's name", () => {
  // Retention reads a reference as an id or a stored key, so a reference saved as
  // a name would let a closed task's files go while live work builds on it.
  const shape = { kind: "implement", rigor_ask: "standard", autonomy_ask: false } as const;

  it("holds the closed task a new task's basis names", () => {
    const tasks = setup([{ id: "r1", name: "Lighthouse", key: "LIGH" }]);
    const plan = tasks.create({ id: "plan", title: "Plan", prompt: "p", repoId: "r1" });
    tasks.create({
      id: "build",
      title: "Build",
      prompt: "p",
      repoId: "r1",
      shape: { ...shape, basis: "lighthouse-1" },
    });
    tasks.close(plan.id, { status: "done", reason: "settled", actor: "host" });
    expect(tasks.heldByLiveWork().has(plan.id)).toBe(true);
  });

  it("saves an edited branch_from as the source's stored key, so a rename cannot move it", () => {
    const tasks = setup([{ id: "r1", name: "Lighthouse", key: "LIGH" }]);
    const source = tasks.create({ id: "source", title: "Source", prompt: "p", repoId: "r1" });
    const build = tasks.create({
      id: "build",
      title: "Build",
      prompt: "p",
      repoId: "r1",
      shape,
    });
    tasks.updateFields(build.id, { branchFrom: "lighthouse-1" }, "firstmate");
    expect(source.key).toBe("LIGH-1");
    expect(tasks.get(build.id)?.shape).toMatchObject({ branch_from: "LIGH-1" });
  });
});

describe("a name that two projects could mean", () => {
  const tasks = setup([
    { id: "r1", name: "Web app", key: "WEBA" },
    { id: "r2", name: "web  APP", key: "WEBB" },
    { id: "r3", name: "Waves", key: "WAV" },
  ]);
  tasks.create({ id: "a", title: "A", prompt: "p", repoId: "r1" });
  tasks.create({ id: "c", title: "C", prompt: "p", repoId: "r3" });

  it("resolves by neither project's name, and still by their short keys", () => {
    expect(tasks.resolve("web-app-1")).toBeUndefined();
    expect(tasks.resolve("WEBA-1")?.id).toBe("a");
  });

  it("still resolves a project whose name is its own", () => {
    expect(tasks.resolve("waves-1")?.id).toBe("c");
  });
});

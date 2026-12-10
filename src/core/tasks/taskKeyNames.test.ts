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
  const tasks = setup([{ id: "r1", name: "Interceptor", key: "INTE" }]);
  const one = tasks.create({ id: "a", title: "A", prompt: "p", repoId: "r1" });
  const two = tasks.create({ id: "b", title: "B", prompt: "p", repoId: "r1" });

  it("reads the stored key as before, in any case", () => {
    expect([one.key, two.key]).toEqual(["INTE-1", "INTE-2"]);
    expect(tasks.resolve("inte-2")?.id).toBe("b");
  });

  it.each([
    "interceptor-2",
    "Interceptor-2",
    "INTERCEPTOR – 2",
    "interceptor 2",
    "  interceptor-2 ",
  ])("reads %s as INTE-2", (written) => {
    expect(tasks.resolve(written)?.id).toBe("b");
    expect(tasks.byKey(written)?.key).toBe("INTE-2");
  });

  it("names no task for a name with no such number or no such project", () => {
    expect(tasks.resolve("interceptor-9")).toBeUndefined();
    expect(tasks.resolve("scratch-1")).toBeUndefined();
  });

  it("finds the project by its name part, a stored key first", () => {
    expect(tasks.projects.byKeyOrName("Interceptor")?.key).toBe("INTE");
    expect(tasks.projects.byKeyOrName("inte")?.key).toBe("INTE");
    expect(tasks.projects.byKeyOrName("nothing")).toBeUndefined();
  });

  it("reads a stored key exactly through byStoredKey, never a name", () => {
    expect(tasks.writer.store.byStoredKey("inte-2")?.id).toBe("b");
    expect(tasks.writer.store.byStoredKey("interceptor-2")).toBeUndefined();
  });

  it("saves a basis written as a name as the task's stored key, so a rename cannot move it", () => {
    const build = tasks.create({
      id: "c",
      title: "C",
      prompt: "p",
      repoId: "r1",
      shape: {
        kind: "implement",
        rigor_ask: "standard",
        autonomy_ask: false,
        basis: "interceptor-1",
      },
    });
    expect(tasks.get(build.id)?.shape).toMatchObject({ basis: "INTE-1" });
  });

  it("leaves byKey exact, so a key being free is never confused with a name", () => {
    expect(tasks.projects.byKey("interceptor")).toBeUndefined();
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

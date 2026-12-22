import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { ProjectStagesRefusal, projectStagesChangeSchema } from "@shared/projectStages";
import { beforeAll, describe, expect, it } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { openInMemoryDatabase } from "../storage/db";
import { ProjectStagesService } from "./service";
import { ProjectStagesStore } from "./store";

/**
 * The project map's service on a real git repository and a real SQLite
 * `settings` table (FORK-1027 part 1): results are history, the stage is
 * worked out from them, and each result shows the commits the main line moved.
 */
const git = (dir: string, ...args: string[]) =>
  execFileSync("git", ["-C", dir, ...args], { encoding: "utf8" }).trim();

describe("the project map's service", () => {
  let repo: string;
  let first: string;
  let now = 1_000;
  const db = openInMemoryDatabase();
  const store = new ProjectStagesStore(db);
  const project = { id: "proj-barterboo", name: "barterboo-posters", archivedAt: null };
  const service = new ProjectStagesService({
    store,
    projects: { get: (id) => (id === project.id ? project : undefined), list: () => [project] },
    repoDirs: (id) => (id === project.id ? [repo] : []),
    taskProject: (taskId) => (taskId.startsWith("BAP-") ? project.id : undefined),
    now: () => now,
  });
  const asked = { setter: "firstmate" as const, task: "BAP-9" };
  const result = (
    gateId: string,
    status: "passes" | "partly" | "fails" | "unchecked",
    commit = first,
  ) =>
    service.change(
      {
        op: "result",
        projectId: project.id,
        gateId,
        status,
        evidence: "walked it on the live site",
        commit,
      },
      asked,
    );

  beforeAll(() => {
    repo = scratchDir("project-stages-repo-");
    git(repo, "init", "-q", "-b", "main");
    git(repo, "config", "user.email", "a@example.com");
    git(repo, "config", "user.name", "A");
    writeFileSync(join(repo, "a.txt"), "1");
    git(repo, "add", ".");
    git(repo, "commit", "-q", "-m", "one");
    first = git(repo, "rev-parse", "HEAD");
  });

  it("reads the shipped ladder and no stage in a fresh home, with the setting on", async () => {
    const read = await service.read();
    expect(read.on).toBe(true);
    expect(read.ladder.gates).toHaveLength(17);
    expect(read.projects).toMatchObject([
      { projectId: project.id, stage: null, next: "alpha-1", passing: 0 },
    ]);
  });

  it("records results as history and works the stage out of the latest of each gate", async () => {
    await result("runs-from-a-fresh-copy", "passes");
    await result("main-journey-works", "partly");
    now += 1;
    await result("main-journey-works", "passes");
    await result("checks-run-on-every-change", "passes");
    const view = (await service.read(project.id)).projects[0];
    expect(view?.stage).toBe("alpha-1");
    expect(view?.next).toBe("alpha-2");
    const journey = view?.gates.find((g) => g.gate.id === "main-journey-works");
    expect(journey).toMatchObject({
      history: 2,
      latest: { status: "passes", at: 1_001, commit: first, task: "BAP-9" },
    });
  });

  it("shows the commits the main line moved since a result's commit", async () => {
    writeFileSync(join(repo, "b.txt"), "2");
    git(repo, "add", ".");
    git(repo, "commit", "-q", "-m", "two");
    writeFileSync(join(repo, "c.txt"), "3");
    git(repo, "add", ".");
    git(repo, "commit", "-q", "-m", "three");
    const view = (await service.read(project.id)).projects[0];
    expect(
      view?.gates.find((g) => g.gate.id === "runs-from-a-fresh-copy")?.latest?.commitsSince,
    ).toBe(2);
    expect(view?.gates.find((g) => g.gate.id === "saved-data-survives")?.latest).toBeNull();
  });

  it("refuses a commit the project does not hold, a gate it lacks and an unknown project in words", async () => {
    await expect(result("saved-data-survives", "passes", "b".repeat(40))).rejects.toThrow(
      /holds the commit/,
    );
    await expect(result("not-a-gate", "passes")).rejects.toThrow(/no gate not-a-gate/);
    await expect(
      service.change({ op: "goal", projectId: "nope", stage: "beta", words: "x" }, asked),
    ).rejects.toBeInstanceOf(ProjectStagesRefusal);
    expect(() =>
      projectStagesChangeSchema.parse({
        op: "result",
        projectId: "p",
        gateId: "g",
        status: "passes",
        evidence: "x".repeat(301),
        commit: first,
      }),
    ).toThrow();
  });

  it("keeps a goal, and refuses one past the track's last stage", async () => {
    await service.change(
      { op: "goal", projectId: project.id, stage: "beta", words: "Open to anyone in Los Angeles" },
      asked,
    );
    expect((await service.read(project.id)).projects[0]?.goal).toEqual({
      stage: "beta",
      words: "Open to anyone in Los Angeles",
    });
    await service.change(
      { op: "project-track", projectId: project.id, trackId: "personal" },
      asked,
    );
    await expect(
      service.change({ op: "goal", projectId: project.id, stage: "beta", words: "x" }, asked),
    ).rejects.toThrow(/ends at alpha-1/);
    const personal = (await service.read(project.id)).projects[0];
    expect(personal?.gates.map((g) => g.gate.id)).toEqual([
      "personal-runs-from-a-fresh-copy",
      "personal-main-journey-works",
      "personal-checks-run-on-every-change",
    ]);
    await service.change({ op: "project-track", projectId: project.id, trackId: null }, asked);
  });

  it("adds a project's own gate and refuses a shared gate's id", async () => {
    const own = {
      id: "card-data-off-servers",
      name: "Card data off our servers",
      how: "No card number is stored.",
      stage: "alpha-2" as const,
    };
    await service.change({ op: "project-gate", projectId: project.id, gate: own }, asked);
    expect(service.gatesFor(project.id).map((g) => g.id)).toContain("card-data-off-servers");
    await expect(
      service.change(
        { op: "project-gate", projectId: project.id, gate: { ...own, id: "security-basics" } },
        asked,
      ),
    ).rejects.toThrow(/shared gate/);
  });

  it("links a task to one gate or one stage, and a decision never overwrites the captain's link", async () => {
    await service.change(
      { op: "link", taskId: "BAP-1", gate: "saved-data-survives" },
      { setter: "captain" },
    );
    const kept = await service.change(
      { op: "link", taskId: "BAP-1", aim: "beta" },
      { setter: "decision" },
    );
    expect(kept.done).toMatchObject({ kept: "captain" });
    expect(service.linkOf("BAP-1")).toEqual({ gate: "saved-data-survives", setter: "captain" });
    await expect(
      service.change(
        { op: "link", taskId: "BAP-1", gate: "saved-data-survives", aim: "beta" },
        asked,
      ),
    ).rejects.toThrow(/one gate or aims/);
    await expect(
      service.change({ op: "link", taskId: "BAP-2", gate: "nope" }, asked),
    ).rejects.toThrow(/no gate nope/);
  });

  it("keeps the saved data when the setting is turned off, and changes nothing while it is off", async () => {
    service.setOn(false);
    expect((await service.read()).projects).toEqual([]);
    await expect(result("saved-data-survives", "passes")).rejects.toThrow(/off in Settings/);
    service.setOn(true);
    expect((await service.read(project.id)).projects[0]?.passing).toBe(3);
  });

  it("reads the shipped ladder when a saved row is unreadable", async () => {
    db.prepare(
      "INSERT OR REPLACE INTO settings (key, value) VALUES ('project-stages:ladder', '{\"stages\":1}')",
    ).run();
    expect((await service.read()).ladder.gates).toHaveLength(17);
  });
});

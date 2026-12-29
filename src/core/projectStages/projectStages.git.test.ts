import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { projectStageLines } from "@shared/projectStageActions";
import {
  ProjectStagesRefusal,
  projectResultChangeSchema,
  projectStagesChangeSchema,
} from "@shared/projectStages";
import { beforeAll, describe, expect, it } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { openInMemoryDatabase } from "../storage/db";
import { SettingsStore } from "../storage/settingsStore";
import { projectGatesHook } from "./crewHook";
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
  const store = new ProjectStagesStore(new SettingsStore(db));
  const project = { id: "proj-barterboo", key: "BAP", name: "barterboo-posters", archivedAt: null };
  const other = { id: "proj-other", key: "OTH", name: "other-site", archivedAt: null };
  const gone = { id: "proj-gone", key: "GON", name: "removed-site", archivedAt: 5 };
  const service = new ProjectStagesService({
    store,
    projects: {
      get: (id) => [project, other, gone].find((p) => p.id === id),
      list: () => [project, other],
    },
    repoDirs: (id) => (id === project.id ? [repo] : []),
    taskProject: (taskId) => (taskId.startsWith("BAP-") ? project.id : undefined),
    now: () => now,
  });
  const asked = { setter: "firstmate" as const };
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
        task: "BAP-9",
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
    expect(read.projects.map((p) => p.name)).toEqual(["barterboo-posters", "other-site"]);
    expect(read.projects[0]).toMatchObject({ stage: null, next: "alpha-1", passing: 0 });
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

  it("counts from origin's branch when it is ahead of the local one", async () => {
    const origin = scratchDir("project-stages-origin-");
    git(origin, "init", "-q", "--bare", "-b", "main");
    git(repo, "remote", "add", "origin", origin);
    git(repo, "push", "-q", "origin", "main");
    const clone = scratchDir("project-stages-clone-");
    git(clone, "clone", "-q", origin, ".");
    git(clone, "config", "user.email", "a@example.com");
    git(clone, "config", "user.name", "A");
    for (const name of ["d", "e", "f"]) {
      writeFileSync(join(clone, `${name}.txt`), name);
      git(clone, "add", ".");
      git(clone, "commit", "-q", "-m", name);
    }
    git(clone, "push", "-q", "origin", "main");
    git(repo, "fetch", "-q", "origin");
    const view = (await service.read(project.id)).projects[0];
    expect(
      view?.gates.find((g) => g.gate.id === "runs-from-a-fresh-copy")?.latest?.commitsSince,
    ).toBe(5);
  });

  it("reads no commit counts for the whole map, only for one project", async () => {
    const all = (await service.read()).projects.find((p) => p.projectId === project.id);
    expect(
      all?.gates.find((g) => g.gate.id === "runs-from-a-fresh-copy")?.latest?.commitsSince,
    ).toBeNull();
  });

  it("refuses a commit the project does not hold, a gate it lacks and an unknown project in words", async () => {
    await expect(result("saved-data-survives", "passes", "b".repeat(40))).rejects.toThrow(
      /holds the commit/,
    );
    await expect(result("not-a-gate", "passes")).rejects.toThrow(/no gate not-a-gate/);
    await expect(
      service.change({ op: "goal", projectId: "nope", stage: "beta", words: "x" }, asked),
    ).rejects.toBeInstanceOf(ProjectStagesRefusal);
    const valid = {
      op: "result" as const,
      projectId: project.id,
      gateId: "saved-data-survives",
      status: "passes" as const,
      evidence: "x".repeat(300),
      commit: first,
    };
    expect(projectResultChangeSchema.safeParse(valid).success).toBe(true);
    expect(
      projectResultChangeSchema.safeParse({ ...valid, evidence: "x".repeat(301) }).success,
    ).toBe(false);
    // Only a crewmate's command records a pass: the channel's and the first mate's line refuse an otherwise valid one.
    expect(projectStagesChangeSchema.safeParse(valid).success).toBe(false);
    expect(projectStageLines["project-stages"].value.safeParse(valid).success).toBe(false);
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
    await expect(
      service.change({ op: "project-track", projectId: project.id, trackId: "personal" }, asked),
    ).rejects.toThrow(/heads for beta/);
    await service.change(
      { op: "goal", projectId: project.id, stage: "alpha-1", words: "Works for me" },
      asked,
    );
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

  it("defines, rewrites and removes tracks and the shared ladder by asking, and refuses a track that strands a goal", async () => {
    const sprint = { id: "sprint", name: "Sprint demo", last: "alpha-2" as const, gates: [] };
    await service.change({ op: "track", track: sprint }, asked);
    expect((await service.read()).tracks.map((t) => t.id)).toEqual([
      "production",
      "personal",
      "sprint",
    ]);
    await service.change({ op: "project-track", projectId: other.id, trackId: "sprint" }, asked);
    await expect(service.change({ op: "remove-track", trackId: "sprint" }, asked)).rejects.toThrow(
      /Move them/,
    );
    await service.change(
      { op: "goal", projectId: other.id, stage: "alpha-2", words: "Show it" },
      asked,
    );
    await expect(
      service.change({ op: "track", track: { ...sprint, last: "alpha-1" } }, asked),
    ).rejects.toThrow(/before the goal of other-site/);
    await service.change({ op: "clear-goal", projectId: other.id }, asked);
    await service.change({ op: "project-track", projectId: other.id, trackId: null }, asked);
    await service.change({ op: "remove-track", trackId: "sprint" }, asked);
    await service.change({ op: "stage", stage: "beta", name: "Public beta" }, asked);
    expect((await service.read()).ladder.stages.find((st) => st.id === "beta")?.name).toBe(
      "Public beta",
    );
    const gate = { id: "extra", name: "Extra", how: "Looked at.", stage: "beta" as const };
    await service.change({ op: "gate", gate }, asked);
    expect(service.gatesFor(project.id).map((g) => g.id)).toContain("extra");
    await service.change({ op: "remove-gate", gateId: "extra" }, asked);
    expect(service.gatesFor(project.id).map((g) => g.id)).not.toContain("extra");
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
    await service.change(
      { op: "remove-project-gate", projectId: project.id, gateId: "card-data-off-servers" },
      asked,
    );
    expect(service.gatesFor(project.id).map((g) => g.id)).not.toContain("card-data-off-servers");
  });

  it("refuses a 61st own gate in words and keeps the map it had", async () => {
    for (let n = 0; n < 60; n++)
      await service.change(
        {
          op: "project-gate",
          projectId: other.id,
          gate: { id: `own-${n}`, name: `Own ${n}`, how: "Looked at.", stage: "alpha-1" },
        },
        asked,
      );
    await expect(
      service.change(
        {
          op: "project-gate",
          projectId: other.id,
          gate: { id: "own-60", name: "Own 60", how: "Looked at.", stage: "alpha-1" },
        },
        asked,
      ),
    ).rejects.toThrow(/Not saved: project map would not read back/);
    expect(store.project(other.id).gates).toHaveLength(60);
  });

  it("never writes over a kept row this build cannot read", async () => {
    db.prepare(
      "INSERT OR REPLACE INTO settings (key, value) VALUES ('project-stages:p:proj-other', '{\"gates\":\"x\"}')",
    ).run();
    await expect(
      service.change({ op: "goal", projectId: other.id, stage: "alpha-1", words: "x" }, asked),
    ).rejects.toThrow(/cannot be read by this build/);
    expect(
      (
        db
          .prepare("SELECT value FROM settings WHERE key = 'project-stages:p:proj-other'")
          .get() as { value: string }
      ).value,
    ).toBe('{"gates":"x"}');
    db.prepare("DELETE FROM settings WHERE key = 'project-stages:p:proj-other'").run();
  });

  it("names the task by its key and the gate by its name in a link's Activity answer", async () => {
    const named = new ProjectStagesService({
      store,
      projects: { get: () => project, list: () => [project] },
      repoDirs: () => [],
      taskProject: () => project.id,
      taskKey: () => "BAP-4",
      now: () => now,
    });
    const linked = await named.change(
      { op: "link", taskId: "6b1bf15e", gate: "security-basics" },
      asked,
    );
    expect(linked.done).toEqual({ op: "link", task: "BAP-4", gate: "Security basics" });
    expect((await named.change({ op: "unlink", taskId: "6b1bf15e" }, asked)).done).toEqual({
      op: "unlink",
      task: "BAP-4",
    });
  });

  it("never deletes links it cannot read when the last one is removed", async () => {
    db.prepare(
      "INSERT OR REPLACE INTO settings (key, value) VALUES ('project-stages:l:proj-other', '{\"BAP-1\":7}')",
    ).run();
    expect(() => store.setLinks(other.id, {})).toThrow(/cannot be read by this build/);
    expect(
      db.prepare("SELECT 1 AS found FROM settings WHERE key = 'project-stages:l:proj-other'").get(),
    ).toEqual({ found: 1 });
    db.prepare("DELETE FROM settings WHERE key = 'project-stages:l:proj-other'").run();
  });

  it("carries an emptied project's map onto a project that holds nothing, never over one that does", async () => {
    const from = "proj-emptied";
    const into = "proj-joined";
    store.setProject(from, {
      ...store.project(from),
      goal: { stage: "beta", words: "Open to anyone" },
    });
    service.carryMap(from, into);
    expect(store.project(into).goal?.stage).toBe("beta");
    expect(store.hasProject(from)).toBe(false);

    store.setProject(from, { ...store.project(from), goal: { stage: "alpha-2", words: "Mine" } });
    service.carryMap(from, into);
    expect(store.project(into).goal?.stage).toBe("beta");
    expect(store.project(from).goal?.stage).toBe("alpha-2");
  });

  it("keeps no row for a map that holds nothing, so a join into a project whose goal was cleared carries", async () => {
    const into = "proj-cleared";
    await service.change({ op: "goal", projectId: other.id, stage: "alpha-1", words: "x" }, asked);
    await service.change({ op: "clear-goal", projectId: other.id }, asked);
    expect(store.hasProject(other.id)).toBe(false);
    store.setProject("proj-from", { gates: [], results: {}, goal: { stage: "beta", words: "y" } });
    service.carryMap("proj-from", other.id);
    expect(store.project(other.id).goal?.stage).toBe("beta");
    expect(store.hasProject("proj-from")).toBe(false);
    service.carryMap(other.id, into);
    store.setProject(other.id, { gates: [], results: {} });
    expect(store.hasProject(other.id)).toBe(false);
  });

  it("leaves an emptied project's map it cannot read where it is, and lets the move finish", async () => {
    db.prepare(
      'INSERT OR REPLACE INTO settings (key, value) VALUES (\'project-stages:p:proj-newer\', \'{"gates":[],"results":{},"fromANewerBuild":1}\')',
    ).run();
    expect(() => service.carryMap("proj-newer", "proj-receiving")).not.toThrow();
    expect(store.hasProject("proj-receiving")).toBe(false);
    expect(store.hasProject("proj-newer")).toBe(true);
    db.prepare("DELETE FROM settings WHERE key = 'project-stages:p:proj-newer'").run();
  });

  it("removes and shortens a track whose only user was removed", async () => {
    await service.change(
      { op: "track", track: { id: "pilot", name: "Pilot tool", last: "beta" } },
      asked,
    );
    store.setProject(gone.id, {
      gates: [],
      results: {},
      track: "pilot",
      goal: { stage: "beta", words: "z" },
    });
    await service.change(
      { op: "track", track: { id: "pilot", name: "Pilot tool", last: "alpha-2" } },
      asked,
    );
    await service.change({ op: "remove-track", trackId: "pilot" }, asked);
    expect(store.tracks().some((t) => t.id === "pilot")).toBe(false);
    store.removeProject(gone.id);
  });

  it("records through a crewmate's own call, refusing what would not read back before it is saved", async () => {
    const record = projectGatesHook(
      { service, projects: { list: () => [project, other] } },
      { key: "BAP-12", projectId: project.id },
    );
    const base = { action: "record" as const, gate: "security-basics", status: "passes" as const };
    expect(await record({ ...base, evidence: "x".repeat(301), commit: first })).toMatch(
      /^Not recorded: .*evidence.*at most 300 characters \(you sent 301\)/,
    );
    expect(await record({ ...base, evidence: "walked it", commit: "HEAD" })).toMatch(
      /^Not recorded: .*commit/,
    );
    expect(await record({ action: "record", gate: "security-basics" })).toMatch(
      /^Not recorded: .*status/,
    );
    expect(
      await record({ ...base, project: "no-such", evidence: "walked it", commit: first }),
    ).toMatch(/There is no project no-such/);
    expect(await record({ ...base, evidence: "walked it", commit: first.slice(0, 10) })).toBe(
      "Recorded: barterboo-posters, Security basics: passes.",
    );
    const gateOf = async () =>
      (await service.read(project.id)).projects[0]?.gates.find(
        (g) => g.gate.id === "security-basics",
      );
    const kept = await gateOf();
    expect(kept?.latest).toMatchObject({ task: "BAP-12", commit: first });
    // Every refused call above left the history at the one result.
    expect(kept?.history).toBe(1);
    service.setOn(false);
    expect(await record({ ...base, evidence: "walked it", commit: first })).toMatch(
      /off in Settings/,
    );
    expect(await record({ action: "read" })).toMatch(/off in Settings/);
    service.setOn(true);
    expect((await gateOf())?.history).toBe(1);
    const read = await record({ action: "read" });
    expect(read).toMatch(/^barterboo-posters: stage /);
    expect(read).toMatch(/security-basics: Security basics\..*Latest: passes at .*: walked it$/m);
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
    await service.change({ op: "unlink", taskId: "BAP-1" }, asked);
    expect(service.linkOf("BAP-1")).toBeUndefined();
  });

  it("keeps the saved data when the setting is turned off, and changes nothing while it is off", async () => {
    service.setOn(false);
    expect((await service.read()).projects).toEqual([]);
    await expect(result("saved-data-survives", "passes")).rejects.toThrow(/off in Settings/);
    service.setOn(true);
    expect((await service.read(project.id)).projects[0]?.passing).toBe(4);
  });

  it("reads the shipped ladder when a saved row is unreadable", async () => {
    db.prepare(
      "INSERT OR REPLACE INTO settings (key, value) VALUES ('project-stages:ladder', '{\"stages\":1}')",
    ).run();
    expect((await service.read()).ladder.gates).toHaveLength(17);
  });
});

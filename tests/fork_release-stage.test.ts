import { execFileSync, spawnSync } from "node:child_process";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { releaseStage } from "../scripts/fork_release-stage.ts";
import { DEFAULT_LADDER } from "../src/shared/projectStages.ts";
import { scratchDir } from "./helpers/scratchDirs.ts";

// Intent (FORK-1860): each fork release's title names the project's release stage once
// the project map (FORK-1027) holds one.

const PROJECT_ID = "5c1d2f7e-0a43-4b53-9d0b-6a8f9c1e2b10";

/** A home database holding the project map rows the app writes: JSON values under one prefix. */
function home(passing: string[]): string {
  const db = join(scratchDir("fork-release-stage-"), "firstmate.db");
  const results = Object.fromEntries(
    passing.map((gate) => [
      gate,
      [
        {
          status: "passes",
          evidence: "checked",
          commit: "abc1234",
          at: 1767000000000,
          task: "FORK-1",
        },
      ],
    ]),
  );
  const row = `INSERT INTO settings VALUES ('project-stages:p:${PROJECT_ID}', '${JSON.stringify({ results })}');`;
  execFileSync("sqlite3", [
    db,
    `CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
     CREATE TABLE projects (id TEXT PRIMARY KEY, key TEXT NOT NULL UNIQUE);
     INSERT INTO projects VALUES ('${PROJECT_ID}', 'FORK');
     ${row}`,
  ]);
  return db;
}

const gatesAt = (stage: string) =>
  DEFAULT_LADDER.gates.filter((g) => g.stage === stage).map((g) => g.id);

describe("the release stage a fork release names", () => {
  it("is the highest stage whose gates, and every earlier stage's, all pass", () => {
    expect(releaseStage(home(gatesAt("alpha-1")), "FORK")).toBe("Alpha 1");
    expect(releaseStage(home([...gatesAt("alpha-1"), ...gatesAt("alpha-2")]), "FORK")).toBe(
      "Alpha 2",
    );
  });

  it("is nothing while the first stage is not passed or the project is unknown, so the title stays as it was", () => {
    expect(releaseStage(home(gatesAt("alpha-1").slice(1)), "FORK")).toBeNull();
    expect(releaseStage(home(gatesAt("alpha-1")), "OTHER")).toBeNull();
  });

  it("prints through the command line for the publish step", () => {
    const db = home(gatesAt("alpha-1"));
    const ran = spawnSync(
      "node",
      [join(__dirname, "..", "scripts", "fork_release-stage.ts"), "--db", db],
      {
        encoding: "utf8",
      },
    );
    expect(ran.stdout).toBe("Alpha 1\n");
  });
});

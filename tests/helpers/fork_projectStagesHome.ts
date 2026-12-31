import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { DEFAULT_LADDER } from "../../src/shared/projectStages.ts";
import { scratchDir } from "./scratchDirs.ts";

const PROJECT_ID = "5c1d2f7e-0a43-4b53-9d0b-6a8f9c1e2b10";

/** A home database holding the project map rows the app writes: JSON values under one prefix. */
export function home(passing: string[], off = false): string {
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
     ${row}
     ${off ? "INSERT INTO settings VALUES ('project-stages:off', 'true');" : ""}`,
  ]);
  return db;
}

export const gatesAt = (stage: string) =>
  DEFAULT_LADDER.gates.filter((g) => g.stage === stage).map((g) => g.id);

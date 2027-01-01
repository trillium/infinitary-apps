import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { afterEach, expect, test, vi } from "vitest";
import { buildNamed, crewHostWorld, TASK } from "../../../tests/helpers/fork_crewHostWorld";

/**
 * One owner for what the whole computer shares (the fork's hot swap plan,
 * 2026-12-30, part 5: "nothing it starts sweeps another host's files; the load
 * line, the working-copy pool and the trash keep one owner"). The app's own
 * start empties several of these folders (`bootRecovery`, `ProtectedSecrets`,
 * the task channel), so a host that built one of their owners would too.
 */

vi.setConfig({ testTimeout: 15_000 });

const worlds: ReturnType<typeof crewHostWorld>[] = [];
afterEach(async () => {
  for (const each of worlds.splice(0)) await each.end();
});

/** Files the app keeps in the data folder, one in each place a start of its own empties or rewrites. */
const KEPT = [
  "firstmate.db",
  "run-note.json",
  "load/holds.json",
  "worktree-pool/project/slot/file.ts",
  "worktree-seeds/project/file.ts",
  "worktree-trash/retired/file.ts",
  "worktrees/task-other/file.ts",
  "secrets/runs/run-1/value",
  "task-channel/other.key",
  "git-endpoint/keys/other",
  "accounts/registry.json",
  "crewmates/task-other/host/outbox.jsonl",
];

/** Every file under `dir` with its words and the time it was written, by its path there. */
const filesIn = (dir: string): Record<string, string> =>
  Object.fromEntries(
    readdirSync(dir, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => {
        const file = join(entry.parentPath, entry.name);
        return [relative(dir, file), `${statSync(file).mtimeMs} ${readFileSync(file, "utf8")}`];
      }),
  );

test("a host's whole life writes its own folder and its task's, and nothing else in the data folder", async () => {
  const crew = crewHostWorld({
    restMs: 200,
    turn: {
      words: 20,
      everyMs: 0,
      calls: [{ at: 5, tool: "note_progress", args: { text: "on" } }],
    },
  });
  worlds.push(crew);
  for (const file of KEPT) {
    const parts = file.split("/");
    crew.makeFolder(...parts.slice(0, -1));
    writeFileSync(join(crew.dataDir, ...parts), `kept in ${file}`);
  }
  const before = filesIn(crew.dataDir);
  expect(Object.keys(before).sort()).toEqual([...KEPT].sort());

  const app = await crew.startApp();
  await crew.play(app);
  const [id] = await crew.hostIds();
  const during = filesIn(crew.dataDir);
  await app.close();
  // The newer build's start takes the task, so the first host holds nothing and ends.
  const next = await crew.startApp(buildNamed("two"));
  await expect.poll(crew.hostIds).not.toContain(id);
  await next.close();

  for (const now of [during, filesIn(crew.dataDir)]) {
    for (const file of KEPT) expect(now[file]).toBe(before[file]);
    const written = Object.keys(now).filter((file) => !(file in before));
    expect(
      written.filter(
        (file) =>
          file !== "run-number.json" &&
          !file.startsWith("hosts/") &&
          !file.startsWith(`crewmates/${TASK}/`),
      ),
    ).toEqual([]);
  }
});

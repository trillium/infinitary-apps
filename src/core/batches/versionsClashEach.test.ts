import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { expect, it, vi } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { versionsClash } from "./combine";
import { versionsClashEach } from "./stackReplay";

// This file chains real git and is not about the utility-QoS clamp, so what
// the product spawns runs at this run's own priority (tests/helpers/unclampedQos.ts).
vi.mock("../utilityQos", async (importOriginal) =>
  (await import("../../../tests/helpers/unclampedQos")).unclampedQos(importOriginal),
);

const gitProcesses = vi.hoisted(() => ({ started: 0 }));
vi.mock("@core/workspace/gitProcess", async (importOriginal) => {
  const real = await importOriginal<typeof import("@core/workspace/gitProcess")>();
  return {
    ...real,
    runGitProcess: (...args: Parameters<typeof real.runGitProcess>) => {
      gitProcesses.started += 1;
      return real.runGitProcess(...args);
    },
  };
});

// Integration budget (docs/test-cohorts.md): real git in a scratch folder.
vi.setConfig({ testTimeout: 10_000 });

// Intent: INF-17936's ask, from INF-17870's finding: practice over a long line, with a steady
// share of it clashing, started git processes in proportion to the line times that share. Every
// pair a clashing change is compared with is read in one git process, with the answer each pair's
// own read gives.

const run = (dir: string, ...args: string[]) =>
  execFileSync("git", args, {
    cwd: dir,
    encoding: "utf8",
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: "Meter Dev",
      GIT_AUTHOR_EMAIL: "dev@example.com",
      GIT_COMMITTER_NAME: "Meter Dev",
      GIT_COMMITTER_EMAIL: "dev@example.com",
    },
  }).trim();

const write = (dir: string, files: Record<string, string>) => {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
};

/** A project with one version per branch, each built on the same start. */
function project<Name extends string>(branches: Record<Name, Record<string, string>>) {
  const dir = scratchDir("infinitary-clash-each-");
  run(dir, "init", "-q", "-b", "main");
  write(dir, {
    ".gitattributes": "src/rows.generated.ts linguist-generated\n",
    "src/page.ts": "export const title = 'start';\n",
    "src/note.ts": "export const note = 'start';\n",
    "src/rows.generated.ts": "export const rows = ['start'];\n",
  });
  run(dir, "add", "-A");
  run(dir, "commit", "-qm", "chore: start");
  const heads = {} as Record<Name, string>;
  for (const [name, files] of Object.entries(branches) as [Name, Record<string, string>][]) {
    run(dir, "checkout", "-q", "-B", name, "main");
    write(dir, files);
    run(dir, "commit", "-qam", `fix: ${name}`);
    heads[name] = run(dir, "rev-parse", "HEAD");
  }
  return { dir, heads };
}

it("answers every pair in one git process, as each pair's own read does", async () => {
  const { dir, heads } = project({
    title: { "src/page.ts": "export const title = 'Meter';\n" },
    heading: { "src/page.ts": "export const title = 'Gauge';\n" },
    note: { "src/note.ts": "export const note = 'read';\n" },
  });
  const pairs = [
    [heads.title, heads.heading],
    [heads.title, heads.note],
    [heads.note, heads.heading],
  ] as [string, string][];

  const before = gitProcesses.started;
  const answers = await versionsClashEach(dir, pairs);
  expect(gitProcesses.started - before).toBe(1);

  expect(answers).toEqual([true, false, false]);
  const alone = [];
  for (const [ours, theirs] of pairs) alone.push(await versionsClash(dir, ours, theirs));
  expect(answers).toEqual(alone);
});

it("leaves a clash to its own read where batches regenerate, since it may lie in generated files alone", async () => {
  const { dir, heads } = project({
    rows: { "src/rows.generated.ts": "export const rows = ['tax'];\n" },
    fees: { "src/rows.generated.ts": "export const rows = ['fee'];\n" },
    title: { "src/page.ts": "export const title = 'Meter';\n" },
  });

  expect(
    await versionsClashEach(
      dir,
      [
        [heads.rows, heads.fees],
        [heads.rows, heads.title],
      ],
      true,
    ),
  ).toEqual([undefined, false]);
  expect(await versionsClash(dir, heads.rows, heads.fees, undefined, true)).toBe(false);
  expect(await versionsClash(dir, heads.rows, heads.fees, undefined, false)).toBe(true);
});

it("leaves every pair to its own read when git cannot merge one of them", async () => {
  const { dir, heads } = project({
    title: { "src/page.ts": "export const title = 'Meter';\n" },
    note: { "src/note.ts": "export const note = 'read';\n" },
  });
  const missing = "0123456789abcdef0123456789abcdef01234567";

  expect(
    await versionsClashEach(dir, [
      [heads.title, heads.note],
      [heads.title, missing],
    ]),
  ).toEqual([undefined, undefined]);
  expect(await versionsClash(dir, heads.title, heads.note)).toBe(false);
});

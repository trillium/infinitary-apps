#!/usr/bin/env node
// fork_release-stage.ts - the release stage a project is in, for a fork release's title
// (docs/project-stages.md, "The stage"). Reads the home's saved project map read-only through
// the sqlite3 command, so it runs beside the running app and never opens its data for writing.
//
//   fork_release-stage.ts [--db <firstmate.db>] [--project <key>]
//
// Prints the stage's name (for example "Alpha 1") and exits 0; prints nothing when the home
// holds no stage for the project (no map saved, the project not found, or no stage reached).
import { execFileSync } from "node:child_process";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  DEFAULT_LADDER,
  DEFAULT_TRACKS,
  gatesOf,
  ladderSchema,
  projectStagesSchema,
  stageOf,
  trackSchema,
} from "../src/shared/projectStages.ts";
import { z } from "zod";

const SAFE = /^[A-Za-z0-9_-]+$/;

function query(db: string, sql: string): string {
  return execFileSync("sqlite3", ["-readonly", db, sql], { encoding: "utf8" }).trim();
}

/** A saved row's JSON, or undefined when the row is absent or not JSON. */
function row(db: string, key: string): unknown {
  if (!/^[A-Za-z0-9:_-]+$/.test(key)) return undefined;
  const text = query(db, `SELECT value FROM settings WHERE key = '${key}'`);
  if (text === "") return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** The name of the stage the project is in, or null when it is in none. */
export function releaseStage(db: string, projectKey: string): string | null {
  if (!SAFE.test(projectKey)) return null;
  const id = query(db, `SELECT id FROM projects WHERE key = '${projectKey}'`);
  if (id === "") return null;
  const project = projectStagesSchema.safeParse(row(db, `project-stages:p:${id}`));
  if (!project.success) return null;
  const ladder = ladderSchema.safeParse(row(db, "project-stages:ladder"));
  const tracks = z.array(trackSchema).safeParse(row(db, "project-stages:tracks"));
  const ladderIn = ladder.success ? ladder.data : DEFAULT_LADDER;
  const track = (tracks.success ? tracks.data : DEFAULT_TRACKS).find((t) => t.id === project.data.track);
  const reached = stageOf(gatesOf(ladderIn, track, project.data), project.data);
  return ladderIn.stages.find((stage) => stage.id === reached)?.name ?? null;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const option = (name: string) => {
    const at = args.indexOf(`--${name}`);
    return at >= 0 ? args[at + 1] : undefined;
  };
  const db = option("db") ?? join(homedir(), "Library", "Application Support", "infinitary", "firstmate.db");
  try {
    const name = releaseStage(db, option("project") ?? "FORK");
    if (name) process.stdout.write(`${name}\n`);
  } catch (error) {
    console.error(`fork_release-stage: ${error instanceof Error ? error.message : error}`);
    process.exit(1);
  }
}

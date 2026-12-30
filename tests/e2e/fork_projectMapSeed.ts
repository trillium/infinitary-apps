/**
 * The project map's journey data (docs/project-stages.md, "The canvas"):
 * three projects on two tracks with their goals and a fourth with nothing
 * recorded, gate results that name real commits, and tasks linked to gates
 * and stages, written through the stores'
 * own writers before the app opens the same file.
 * @journey-area src/core/projectStages/
 */
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { ProjectStagesStore } from "../../src/core/projectStages/store";
import { CardStore } from "../../src/core/storage/cardStore";
import { openDatabase } from "../../src/core/storage/db";
import { SettingsStore } from "../../src/core/storage/settingsStore";
import { seedTask } from "../../src/core/tasks/seedTask";
import { TaskService } from "../../src/core/tasks/taskService";
import type { GateResult, GateStatus, TaskLink } from "../../src/shared/projectStages";
import { seedHostedOrigins, seedProject } from "./projectSeed";

export type ProjectMapSeed = {
  /** Project ids by the key the board shows. */
  projects: { SHOP: string; MAPS: string; NOTE: string; POND: string };
  /** The Storefront repository, whose main line the journey moves. */
  shopDir: string;
  /** The commit Storefront's gate results name. */
  shopCommit: string;
};

function git(dir: string, ...args: string[]): string {
  return execFileSync("git", ["-C", dir, ...args], { stdio: "pipe" })
    .toString()
    .trim();
}

function repo(dir: string): string {
  execFileSync("git", ["init", "--initial-branch=main", dir], { stdio: "pipe" });
  git(dir, "config", "user.name", "Test");
  git(dir, "config", "user.email", "test@localhost");
  git(dir, "commit", "--allow-empty", "-m", "init");
  return dir;
}

/** Moves a seeded repository's main line by one commit, as a merge does. */
export function commitOnMain(dir: string, subject: string): string {
  git(dir, "commit", "--allow-empty", "-m", subject);
  git(dir, "fetch", "--quiet", "origin");
  return git(dir, "rev-parse", "HEAD");
}

const DAY = 24 * 60 * 60_000;

/** The words this seed puts there itself, named once for the journeys that read them back. */
export const MAP_SEED = {
  shop: "storefront",
  trail: "trail-maps",
  notes: "field-notes",
  pond: "pond-log",
  shopGoal: "A shop anyone in town can order from",
  ownGate: "card-data-stays-off-the-site",
  ownGateName: "Card data stays off the site",
  checkout: "Fix checkout on a slow connection",
  seedProducts: "Seed sample products on first start",
  ci: "Run checks on every pull request",
} as const;

export function seedProjectMap(
  userDataDir: string,
  options: { on?: boolean } = {},
): ProjectMapSeed {
  const db = openDatabase(userDataDir);
  const now = Date.now();
  let clock = now - 12 * DAY;
  const project = (id: string, key: string, name: string) => {
    seedProject(db, {
      id,
      path: repo(join(userDataDir, id)),
      name,
      setupKind: "clone",
      origin: `https://github.com/o/${id}.git`,
      runsOn: null,
      delivery: "direct-pr",
      addedAt: now,
      key,
    });
    seedHostedOrigins(db, userDataDir);
  };
  project("repo-shop", "SHOP", MAP_SEED.shop);
  project("repo-trail", "MAPS", MAP_SEED.trail);
  project("repo-notes", "NOTE", MAP_SEED.notes);
  // Nothing recorded for it: no goal, no track, no result.
  project("repo-pond", "POND", MAP_SEED.pond);

  const tasks = new TaskService({ db, strict: true, now: () => clock });
  const cards = new CardStore(db);
  const worktree = (id: string) => {
    const dir = join(userDataDir, "worktrees", id);
    mkdirSync(dir, { recursive: true });
    return dir;
  };
  const seed = (value: Parameters<typeof seedTask>[1]) => {
    clock += 60_000;
    seedTask(tasks, value);
  };
  const done = (id: string) =>
    tasks.close(id, { status: "done", reason: "finished", actor: "host" });

  // SHOP-1 to SHOP-3: finished work on Alpha 1's first gate, long enough ago to be off the board's week.
  seed({
    id: "shop-setup",
    repoId: "repo-shop",
    title: "Write the fresh copy steps",
    status: "queued",
    startPolicy: "on-request",
  });
  done("shop-setup");
  seed({
    id: "shop-seed",
    repoId: "repo-shop",
    title: MAP_SEED.seedProducts,
    status: "queued",
    startPolicy: "on-request",
  });
  done("shop-seed");
  seed({
    id: "shop-env",
    repoId: "repo-shop",
    title: "Check required settings at start",
    status: "queued",
    startPolicy: "on-request",
  });
  done("shop-env");
  clock = now - 2 * 60 * 60_000;
  // SHOP-4: waits on the captain, with its decision card up.
  seed({
    id: "shop-checkout",
    repoId: "repo-shop",
    title: MAP_SEED.checkout,
    status: "completed",
    worktreeDir: worktree("shop-checkout"),
  });
  tasks.turns.recordReport("shop-checkout", {
    text: "Ready for your review.",
    declared: { wait: { reason: "review the fix" } },
  });
  cards.upsert({
    id: "shop-checkout-choice",
    taskId: "shop-checkout",
    author: "firstmate",
    priority: 0,
    title: MAP_SEED.checkout,
    meta: "firstmate",
    body: "<p>Review the fix.</p>",
    actions: [
      { id: "accept", label: "Accept" },
      { id: "leave", label: "Leave it" },
    ],
    status: "ready",
    createdAt: clock,
  });
  // SHOP-5 and SHOP-6: backlog; SHOP-7: working; SHOP-8: queued behind a date.
  seed({
    id: "shop-ci",
    repoId: "repo-shop",
    title: MAP_SEED.ci,
    status: "queued",
    startPolicy: "on-request",
  });
  seed({
    id: "shop-backup",
    repoId: "repo-shop",
    title: "Restore last night's backup in a scratch copy",
    status: "queued",
    startPolicy: "on-request",
  });
  seed({
    id: "shop-alerts",
    repoId: "repo-shop",
    title: "Send an alert when checkout errors",
    status: "completed",
    worktreeDir: worktree("shop-alerts"),
  });
  seed({
    id: "shop-search",
    repoId: "repo-shop",
    title: "Make product search forgiving",
    status: "queued",
    gate: { kind: "at-time", until: now + 30 * DAY },
  });
  // SHOP-9: finished this week, on the journey gate.
  seed({
    id: "shop-cart",
    repoId: "repo-shop",
    title: "Keep the cart across sign-in",
    status: "queued",
    startPolicy: "on-request",
  });
  done("shop-cart");
  // MAPS-1 and MAPS-2, NOTE-1.
  seed({
    id: "trail-offline",
    repoId: "repo-trail",
    title: "Open saved maps offline",
    status: "queued",
    startPolicy: "on-request",
  });
  seed({
    id: "trail-gpx",
    repoId: "repo-trail",
    title: "Import a GPX track",
    status: "completed",
    worktreeDir: worktree("trail-gpx"),
  });
  seed({
    id: "notes-sync",
    repoId: "repo-notes",
    title: "Sync notes between two computers",
    status: "queued",
    startPolicy: "on-request",
  });
  clock = now;

  const idOf = (name: string) => {
    const found = tasks.projects.list().find((entry) => entry.name === name);
    if (!found) throw new Error(`The seeded project ${name} is missing.`);
    return found.id;
  };
  const projects = {
    SHOP: idOf(MAP_SEED.shop),
    MAPS: idOf(MAP_SEED.trail),
    NOTE: idOf(MAP_SEED.notes),
    POND: idOf(MAP_SEED.pond),
  };
  const shopDir = join(userDataDir, "repo-shop");
  const shopCommit = git(shopDir, "rev-parse", "HEAD");
  const result = (
    status: GateStatus,
    evidence: string,
    daysAgo: number,
    task: string,
  ): GateResult => ({
    status,
    evidence,
    commit: shopCommit,
    at: now - daysAgo * DAY,
    task,
  });

  const stages = new ProjectStagesStore(new SettingsStore(db));
  stages.setProject(projects.SHOP, {
    goal: { stage: "release", words: MAP_SEED.shopGoal },
    track: "production",
    gates: [
      {
        id: MAP_SEED.ownGate,
        name: MAP_SEED.ownGateName,
        how: "Payment fields load from the payment provider's own page.",
        stage: "beta",
      },
    ],
    results: {
      "runs-from-a-fresh-copy": [
        result(
          "passes",
          "A clean copy built and started in 4 minutes with the README's steps.",
          9,
          "SHOP-3",
        ),
      ],
      "main-journey-works": [
        result(
          "partly",
          "Browse and cart work; checkout stalls on a slow connection.",
          9,
          "SHOP-3",
        ),
      ],
      "checks-run-on-every-change": [
        result("fails", "No check has run on the last 6 pull requests.", 9, "SHOP-3"),
      ],
    },
  });
  const links: Record<string, TaskLink> = {
    "shop-setup": { gate: "runs-from-a-fresh-copy", setter: "decision" },
    "shop-seed": { gate: "runs-from-a-fresh-copy", setter: "decision" },
    "shop-env": { gate: "runs-from-a-fresh-copy", setter: "decision" },
    "shop-checkout": { gate: "main-journey-works", setter: "decision" },
    "shop-cart": { gate: "main-journey-works", setter: "decision" },
    "shop-ci": { gate: "checks-run-on-every-change", setter: "decision" },
    "shop-backup": { gate: "saved-data-survives", setter: "firstmate" },
    "shop-alerts": { gate: "you-hear-about-trouble", setter: "decision" },
    "shop-search": { aim: "beta", setter: "decision" },
  };
  stages.setLinks(projects.SHOP, links);
  stages.setProject(projects.MAPS, {
    goal: { stage: "beta", words: "Maps a hiking club can rely on" },
    track: "production",
    gates: [],
    results: {},
  });
  stages.setLinks(projects.MAPS, { "trail-offline": { aim: "alpha-1", setter: "decision" } });
  stages.setProject(projects.NOTE, {
    goal: { stage: "alpha-1", words: "Notes that follow me between computers" },
    track: "personal",
    gates: [],
    results: {},
  });
  if (options.on === false) stages.setOn(false);
  db.close();
  return { projects, shopDir, shopCommit };
}

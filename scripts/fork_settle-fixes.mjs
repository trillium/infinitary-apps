#!/usr/bin/env node
// fork_settle-fixes.mjs - the release job's first step: for each fix a Mac keeps, read whether
// its pull request merged and add the merge commit with app-switch.sh fix add, so a kept fix
// stops refusing main's builds once main carries it (docs/rebuild.md, "Fixes the Mac must keep").
//
//   fork_settle-fixes.mjs [--repo <checkout>] [--remote <name>] [--branch <name>]
//     [--fork <owner/repo>] [--forge <command>] [--app-switch <script>]
//     [--app-dir <dir>] [--side-dir <dir>] [--data-dir <dir>]
//
// A kept fix is a line `<name>: <commit>... pr=<number>` (scripts/app-hotfix.sh records the
// number). The pull request is read through the forge tools of the task that runs the step
// (`infinitary-forge-axi`), which the app signs in; the script holds no token.
//
// Exit status: 0 every kept fix is carried by the branch, 10 a kept fix is still missing from it,
// so the job builds nothing and the report names the fix and its pull request, 1 a read or
// a command failed, 2 bad usage.

import { spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const DEFAULT_FORK = "trillium/infinitary-apps";
const here = dirname(fileURLToPath(import.meta.url));

class Refusal extends Error {}

/** The forge tools' answer: the status line, then the body's `key: value` lines. */
export function parseAnswer(text) {
  const status = Number(/^status:\s*(\d+)/m.exec(text)?.[1] ?? Number.NaN);
  const field = (name) => new RegExp(`^\\s+${name}:\\s*"?([^"\\n]*?)"?\\s*$`, "m").exec(text)?.[1];
  return { status, field };
}

/** Parses the `fix list` lines: `<name>: <commit>... pr=<number>`. */
export function parseKept(listing) {
  const kept = [];
  for (const line of listing.split("\n")) {
    // `fix list` heads its answer with a line of its own ("app-switch: fixes this Mac keeps:").
    if (line.startsWith("app-switch:")) continue;
    const m = /^([A-Za-z0-9_-]+): (.+)$/.exec(line.trim());
    if (!m) continue;
    const words = m[2].split(/\s+/);
    const pr = words.find((w) => /^pr=[1-9][0-9]*$/.test(w))?.slice(3);
    kept.push({ name: m[1], pr: pr ? Number(pr) : null, commits: words.filter((w) => /^[0-9a-f]{7,40}$/.test(w)) });
  }
  return kept;
}

const git = (repo, ...args) => spawnSync("git", ["-C", repo, ...args], { encoding: "utf8" });

export function settle({ repo, remote, branch, fork, forge, appSwitch, folders, log }) {
  const run = (cmd, args) => {
    const r = spawnSync(cmd, args, { encoding: "utf8" });
    if (r.error) throw new Refusal(`${cmd} could not run: ${r.error.message}`);
    if (r.status !== 0) throw new Refusal(`${cmd} ${args.slice(0, 3).join(" ")} failed: ${(r.stderr || r.stdout).trim()}`);
    return r.stdout;
  };
  const kept = parseKept(run(appSwitch, ["fix", "list", ...folders]));
  if (kept.length === 0) {
    log("no fixes kept");
    return { waiting: [] };
  }
  const fetched = git(repo, "fetch", "--quiet", remote, branch);
  if (fetched.status !== 0) throw new Refusal(`could not fetch ${remote} ${branch}: ${fetched.stderr.trim()}`);
  const tip = `refs/remotes/${remote}/${branch}`;
  const carried = (commits) =>
    commits.some((c) => git(repo, "cat-file", "-e", `${c}^{commit}`).status === 0 && git(repo, "merge-base", "--is-ancestor", c, tip).status === 0);

  const waiting = [];
  for (const fix of kept) {
    let why = `keeps no pull request: record it with app-switch.sh fix add ${fix.name} <hotfix commit> --pr <number>, or add its merge commit by hand`;
    if (fix.pr !== null && !carried(fix.commits)) {
      const read = spawnSync(forge, ["read", "--path", `/repos/${fork}/pulls/${fix.pr}`, "--fields", "merged", "--fields", "merge_commit_sha", "--fields", "state"], { encoding: "utf8" });
      if (read.error) throw new Refusal(`the forge tool ${forge} could not run: ${read.error.message}`);
      if (read.status !== 0) throw new Refusal(`reading pull request ${fix.pr} failed: ${(read.stderr || read.stdout).trim()}`);
      const answer = parseAnswer(read.stdout);
      if (answer.status !== 200) throw new Refusal(`reading pull request ${fix.pr} of ${fork} answered ${answer.status}`);
      const sha = answer.field("merge_commit_sha");
      const merged = answer.field("merged") === "true";
      why = merged
        ? `pull request ${fix.pr} merged, but its merge commit is not on ${remote}/${branch}: it merged into another branch`
        : answer.field("state") === "closed"
          ? `pull request ${fix.pr} was closed without merging: open a new pull request and record it with fix add --pr, or retire the fix with fix remove ${fix.name}`
          : `pull request ${fix.pr} has not merged: it must merge first`;
      if (merged && /^[0-9a-f]{40}$/.test(sha ?? "")) {
        run(appSwitch, ["fix", "add", fix.name, sha, ...folders]);
        log(`pull request ${fix.pr} of the fix ${fix.name} merged; added its merge commit ${sha}`);
        fix.commits.push(sha);
      }
    }
    if (carried(fix.commits)) {
      log(`the fix ${fix.name} is carried by ${remote}/${branch}`);
    } else {
      waiting.push({ name: fix.name, why });
      log(`waiting: ${remote}/${branch} lacks the kept fix ${fix.name}: ${why}`);
    }
  }
  return { waiting };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const o = {};
  for (let i = 0; i < args.length; i += 2) {
    if (!args[i].startsWith("--") || args[i + 1] === undefined) {
      console.error(`fork-settle-fixes: bad argument ${args[i]}`);
      process.exit(2);
    }
    o[args[i].slice(2)] = args[i + 1];
  }
  const known = ["repo", "remote", "branch", "fork", "forge", "app-switch", "app-dir", "side-dir", "data-dir"];
  if (Object.keys(o).some((k) => !known.includes(k))) {
    console.error(`usage: fork_settle-fixes.mjs [--repo <checkout>] [--remote <name>] [--branch <name>] [--fork <owner/repo>] [--forge <command>] [--app-switch <script>] [--app-dir <dir>] [--side-dir <dir>] [--data-dir <dir>]`);
    process.exit(2);
  }
  const repo = resolve(o.repo ?? dirname(here));
  const folders = ["app-dir", "side-dir", "data-dir"].flatMap((k) => (o[k] ? [`--${k}`, o[k]] : [])).concat(["--repo", repo]);
  try {
    const { waiting } = settle({
      repo,
      remote: o.remote ?? "origin",
      branch: o.branch ?? "main",
      fork: o.fork ?? DEFAULT_FORK,
      forge: o.forge ?? "infinitary-forge-axi",
      appSwitch: o["app-switch"] ?? resolve(here, "app-switch.sh"),
      folders,
      log: (line) => console.log(`fork-settle-fixes: ${line}`),
    });
    if (waiting.length > 0) {
      console.log(`fork-settle-fixes: the release builds nothing while main lacks a kept fix, for the first mate to carry:`);
      for (const w of waiting) console.log(`fork-settle-fixes:   ${w.name}: ${w.why}`);
      process.exit(10);
    }
  } catch (error) {
    console.error(`fork-settle-fixes: ${error instanceof Refusal ? error.message : error.stack}`);
    process.exit(1);
  }
}

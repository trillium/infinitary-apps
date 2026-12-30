#!/usr/bin/env node
// fork-publish-release.mjs - the idempotent step that gives a running fork
// build its release on the fork's own GitHub repository (docs/rebuild.md,
// "Publishing a fork build's release").
//
//   fork-publish-release.mjs <bundle.app> [--repo <checkout>] [--remote <name>]
//     [--fork <owner/repo>] [--forge <command>] [--phone-record <file>]
//     [--allowance <id>]
//
// The bundle's own self-map.json names the version and commit (fork-release.mjs).
// When the fork has no release for v<version>, the step sends fork-release.mjs's
// create-release request, which makes the tag at the build's commit; a commit the
// fork lacks (a hotfix's) is pushed first as the branch release-build/<version>.
// The tag is never pushed: the app's git endpoint refuses crewmate pushes to
// refs/tags/. A tag that already names another commit is refused: a release would
// silently describe other code.
//
// GitHub is reached only through the forge tools of the crew task that runs the
// step (`infinitary-forge-axi`) and the checkout's own remote, which the app
// signs in; the script holds no token.
//
// Exit status: 0 published or already published, 1 refused or failed, 2 bad usage.

import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { forkRelease } from "./fork-release.mjs";

const DEFAULT_FORK = "trillium/infinitary-apps";

class Refusal extends Error {}

/**
 * Parses the forge tools' answer: a `status:` line, then the body's fields indented under `body:`.
 * `sha` and `type` are the body's `object:` block when it has one: an annotated tag's own sha
 * comes first in GitHub's answer and names the tag object, not its commit.
 */
export function parseForgeAnswer(text) {
  const status = Number(/^status:\s*(\d+)/m.exec(text)?.[1] ?? Number.NaN);
  const lines = text.split("\n");
  const objectAt = lines.findIndex((line) => /^\s+object:\s*$/.test(line));
  const scope = objectAt === -1 ? lines : lines.slice(objectAt + 1);
  const field = (name) => scope.map((line) => new RegExp(`^\\s+${name}:\\s*"?([^"]+?)"?\\s*$`).exec(line)?.[1]).find((v) => v !== undefined);
  return { status, sha: field("sha"), type: field("type"), text };
}

function makeForge({ forge, allowance }) {
  const run = (args) => {
    const result = spawnSync(forge, args, { encoding: "utf8" });
    if (result.error) throw new Refusal(`the forge tool ${forge} could not run: ${result.error.message}`);
    if (result.status !== 0) throw new Refusal(`the forge tool failed (${args.slice(0, 3).join(" ")}): ${result.stderr || result.stdout}`);
    return parseForgeAnswer(result.stdout);
  };
  return {
    read: (path, ...fields) => run(["read", "--path", path, ...fields.flatMap((f) => ["--fields", f])]),
    write: (path, body, reason) =>
      run([
        "write",
        "--method",
        "POST",
        "--path",
        path,
        "--body",
        JSON.stringify(body),
        "--reason",
        reason,
        ...(allowance ? ["--allowance", allowance] : []),
      ]),
  };
}

/** The commit a tag on the fork names, following an annotated tag to its commit; null when there is no tag. */
function tagCommit(forge, fork, tag) {
  const ref = forge.read(`/repos/${fork}/git/ref/tags/${encodeURIComponent(tag)}`, "object.sha", "object.type");
  if (ref.status === 404) return null;
  if (ref.status !== 200 || !ref.sha) throw new Refusal(`reading the tag ${tag} answered ${ref.status}`);
  if (ref.type !== "tag") return ref.sha;
  const annotated = forge.read(`/repos/${fork}/git/tags/${ref.sha}`, "object.sha", "object.type");
  if (annotated.status !== 200 || !annotated.sha) throw new Refusal(`reading the annotated tag ${tag} answered ${annotated.status}`);
  return annotated.sha;
}

function remoteOf(repo) {
  const branch = spawnSync("git", ["-C", repo, "symbolic-ref", "--short", "HEAD"], { encoding: "utf8" }).stdout.trim();
  const configured = branch ? spawnSync("git", ["-C", repo, "config", `branch.${branch}.remote`], { encoding: "utf8" }).stdout.trim() : "";
  return configured || "origin";
}

/** The phone job's record of the alpha it installed last, or null when none exists or it cannot be read. */
function phoneLine(file) {
  if (!file || !existsSync(file)) return null;
  try {
    const record = JSON.parse(readFileSync(file, "utf8"));
    if (typeof record.version !== "string" || record.version === "") return null;
    const commit = typeof record.commit === "string" && record.commit ? `, built from commit ${record.commit}` : "";
    const when = typeof record.installedAt === "string" && record.installedAt ? `, installed ${record.installedAt}` : "";
    return `The iPhone alpha the phone job installed last is ${record.version}${commit}${when}.`;
  } catch {
    return null;
  }
}

/**
 * Publishes the release of the bundle at `app`. Returns what happened; throws Refusal with the reason.
 * `forgeRunner` is the forge tool's command.
 */
export function publish({ app, repo, remote, fork, forgeRunner, phoneRecord, allowance, stage, log }) {
  const { problems, request } = forkRelease(app, { stage });
  if (problems.length > 0) throw new Refusal(`${app} is not a fork build that can be released: ${problems.join("; ")}`);
  const tag = request.tag_name;
  const commit = request.target_commitish;
  const version = tag.slice(1);
  const forge = makeForge({ forge: forgeRunner, allowance });

  const existing = forge.read(`/repos/${fork}/releases/tags/${encodeURIComponent(tag)}`);
  if (existing.status === 200) {
    log(`${fork} already has the release ${tag}; nothing to publish`);
    return "present";
  }
  if (existing.status !== 404) throw new Refusal(`looking up the release ${tag} answered ${existing.status}`);

  const named = tagCommit(forge, fork, tag);
  if (named !== null && named !== commit) {
    throw new Refusal(`the tag ${tag} on ${fork} names commit ${named}, not the build's commit ${commit}; a release there would describe other code, so nothing was sent`);
  }
  if (named === null) {
    // The app's git endpoint refuses crewmate pushes to refs/tags/, so the tag is made by the
    // create-release request below; a commit the fork lacks (a hotfix) goes up as a branch first.
    const known = forge.read(`/repos/${fork}/commits/${commit}`, "sha");
    if (known.status !== 200) {
      if (spawnSync("git", ["-C", repo, "cat-file", "-e", `${commit}^{commit}`], { stdio: "ignore" }).status !== 0) {
        throw new Refusal(`neither ${fork} nor the checkout ${repo} holds commit ${commit}; fetch it into the checkout first`);
      }
      execFileSync("git", ["-C", repo, "push", remote, `${commit}:refs/heads/release-build/${version}`], { stdio: ["ignore", 2, 2] });
      log(`pushed ${commit} to the branch release-build/${version}, which the fork lacked`);
    }
  }

  const phone = phoneLine(phoneRecord);
  const body = phone ? `${request.body}\n## iPhone alpha\n\n${phone}\n` : request.body;
  const sent = forge.write(`/repos/${fork}/releases`, { ...request, body }, `Publish the fork's release ${tag} for the build that runs on the captain's Mac`);
  if (sent.status === 422 && forge.read(`/repos/${fork}/releases/tags/${encodeURIComponent(tag)}`).status === 200) {
    log(`${fork} already has the release ${tag}; a concurrent run made it first`);
    return "present";
  }
  if (sent.status !== 201) throw new Refusal(`creating the release ${tag} was not done: ${sent.text.trim()}`);
  const made = tagCommit(forge, fork, tag);
  if (made !== commit) throw new Refusal(`the release ${tag} was created but its tag names ${made}, not the build's commit ${commit}`);
  log(`published the release ${tag}`);
  return "published";
}

/**
 * The project's release stage name from the home's saved project map, or undefined when it holds
 * none or cannot be read: a release is never held back for its title's stage.
 */
function stageOf({ db, project }) {
  const args = [join(dirname(fileURLToPath(import.meta.url)), "fork_release-stage.ts")];
  if (db) args.push("--db", db);
  if (project) args.push("--project", project);
  const read = spawnSync("node", args, { encoding: "utf8" });
  if (read.status !== 0) console.error(`fork-publish-release: the release stage was not read, so the title names none: ${read.stderr.trim()}`);
  return read.status === 0 && read.stdout.trim() !== "" ? read.stdout.trim() : undefined;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const options = {};
  let app = null;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg.startsWith("--")) options[arg.slice(2)] = args[++i];
    else app = arg;
  }
  if (!app || Object.keys(options).some((k) => !["repo", "remote", "fork", "forge", "phone-record", "allowance", "stage", "db", "project"].includes(k))) {
    console.error("usage: fork-publish-release.mjs <bundle.app> [--repo <checkout>] [--remote <name>] [--fork <owner/repo>] [--forge <command>] [--phone-record <file>] [--allowance <id>] [--stage <name>] [--db <firstmate.db>] [--project <key>]");
    process.exit(2);
  }
  const repo = resolve(options.repo ?? dirname(dirname(fileURLToPath(import.meta.url))));
  try {
    publish({
      stage: options.stage ?? stageOf(options),
      app: resolve(app),
      repo,
      remote: options.remote ?? remoteOf(repo),
      fork: options.fork ?? DEFAULT_FORK,
      forgeRunner: options.forge ?? "infinitary-forge-axi",
      phoneRecord: options["phone-record"] ?? join(dirname(resolve(app)), ".switch", "phone-install.json"),
      allowance: options.allowance,
      log: (line) => console.log(`fork-publish-release: ${line}`),
    });
  } catch (error) {
    console.error(`fork-publish-release: ${error instanceof Refusal ? error.message : error.stack}`);
    process.exit(1);
  }
}

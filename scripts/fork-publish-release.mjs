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
// When the fork has no release for v<version>, the step pushes the commit as the
// tag, from refs/hotfix/<fix>-<version> when the checkout holds the commit only
// there, then sends fork-release.mjs's create-release request. A tag that already
// names another commit is refused: a release would silently describe other code.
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

/** Parses the forge tools' answer: a `status:` line, then the body's fields indented under `body:`. */
export function parseForgeAnswer(text) {
  const status = Number(/^status:\s*(\d+)/m.exec(text)?.[1] ?? Number.NaN);
  const field = (name) => new RegExp(`^\\s+${name}:\\s*"?([^"\\n]+)"?\\s*$`, "m").exec(text)?.[1];
  return { status, sha: field("sha"), type: field("type"), field };
}

function makeForge({ forge, allowance }) {
  const run = (args) => {
    const result = spawnSync(forge, args, { encoding: "utf8" });
    if (result.error) throw new Refusal(`the forge tool ${forge} could not run: ${result.error.message}`);
    if (result.status !== 0) throw new Refusal(`the forge tool failed (${args.slice(0, 3).join(" ")}): ${result.stderr || result.stdout}`);
    return parseForgeAnswer(result.stdout);
  };
  return {
    read: (path) => run(["read", "--path", path]),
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

const git = (repo, args, options = {}) => execFileSync("git", ["-C", repo, ...args], { encoding: "utf8", ...options }).trim();

function gitOk(repo, args) {
  return spawnSync("git", ["-C", repo, ...args], { stdio: "ignore" }).status === 0;
}

/** The commit a tag on the fork names, following an annotated tag to its commit; null when there is no tag. */
function tagCommit(forge, fork, tag) {
  const ref = forge.read(`/repos/${fork}/git/ref/tags/${encodeURIComponent(tag)}`);
  if (ref.status === 404) return null;
  if (ref.status !== 200 || !ref.sha) throw new Refusal(`reading the tag ${tag} answered ${ref.status}`);
  if (ref.type !== "tag") return ref.sha;
  const annotated = forge.read(`/repos/${fork}/git/tags/${ref.sha}`);
  if (annotated.status !== 200 || !annotated.sha) throw new Refusal(`reading the annotated tag ${tag} answered ${annotated.status}`);
  return annotated.sha;
}

/** What to push to name the commit: the hotfix ref that holds it, else the commit itself. */
function pushSource(repo, commit, version) {
  const refs = git(repo, ["for-each-ref", "--format=%(refname) %(objectname)", "refs/hotfix/"]).split("\n");
  const hotfix = refs.map((line) => line.split(" ")).find(([name, sha]) => name.endsWith(`-${version}`) && sha === commit);
  if (hotfix) return hotfix[0];
  if (gitOk(repo, ["cat-file", "-e", `${commit}^{commit}`])) return commit;
  throw new Refusal(`commit ${commit} is neither in ${repo} nor under refs/hotfix/<fix>-${version}, so it cannot be pushed as the tag; fetch it or rebuild the hotfix ref first`);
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
export function publish({ app, repo, remote, fork, forgeRunner, phoneRecord, allowance, log }) {
  const { problems, request } = forkRelease(app);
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
    const source = pushSource(repo, commit, version);
    execFileSync("git", ["-C", repo, "push", remote, `${source}:refs/tags/${tag}`], { stdio: ["ignore", 2, 2] });
    log(`pushed ${commit} (from ${source}) as the tag ${tag}`);
  }

  const phone = phoneLine(phoneRecord);
  const body = phone ? `${request.body}\n## iPhone alpha\n\n${phone}\n` : request.body;
  const sent = forge.write(`/repos/${fork}/releases`, { ...request, body }, `Publish the fork's release ${tag} for the build that runs on the captain's Mac`);
  if (sent.status !== 201) throw new Refusal(`creating the release ${tag} answered ${sent.status}`);
  log(`published the release ${tag}`);
  return "published";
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
  if (!app || Object.keys(options).some((k) => !["repo", "remote", "fork", "forge", "phone-record", "allowance"].includes(k))) {
    console.error("usage: fork-publish-release.mjs <bundle.app> [--repo <checkout>] [--remote <name>] [--fork <owner/repo>] [--forge <command>] [--phone-record <file>] [--allowance <id>]");
    process.exit(2);
  }
  const repo = resolve(options.repo ?? dirname(dirname(fileURLToPath(import.meta.url))));
  try {
    publish({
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

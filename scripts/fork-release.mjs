#!/usr/bin/env node
// fork-release.mjs - the release a fork build gets on the fork's own GitHub
// repository (docs/rebuild.md, "A fork build's release"), read from the built
// bundle itself so the number, the commit and the notes are the build's own.
//
//   fork-release.mjs <app> [--db <firstmate.db>] [--project <key>]
//
// Prints the JSON body of GitHub's create-release request
// (POST /repos/{owner}/{repo}/releases): the tag is v and the build's version,
// at the commit its self-map.json names. Sending it is the caller's step, so
// the script holds no credential and writes nothing.
//
// A bundle that is not a fork build is refused by the release gate's own rules
// (verify-fork-release.mjs): every reason goes to stderr, nothing to stdout,
// and it exits 1.

import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { forkArtifactProblems, readJson, readPackaged } from "./verify-fork-release.mjs";

/** The upstream version a fork version stands on, and whether it is a fork alpha. */
function upstreamOf(version) {
  const [base] = version.split("+");
  const upstream = base.replace(/-alpha\.\d+$/, "");
  return { upstream, alpha: upstream !== base };
}

function notes({ version, commit, contents }) {
  const { upstream } = upstreamOf(version);
  const lines = [
    `Infinitary fork build ${version}: upstream Infinitary ${upstream} with this fork's own changes, built from commit ${commit}.`,
    "",
    "The part after the plus is the date and 24-hour time the build was made, which makes it the fork's release number (docs/alpha.md, \"Fork versions\").",
    "This release names the build and carries no download: a fork build is signed on the Mac that builds it and installed there with scripts/app-switch.sh (docs/rebuild.md).",
    "",
    `## What this build adds to upstream ${upstream}`,
    "",
  ];
  if (Array.isArray(contents) && contents.length > 0) {
    for (const change of contents) lines.push(`- ${change.title} (${change.kind}, ${change.landed})`);
  } else {
    // A build made where the history does not reach back to where the fork
    // began carries no list (docs/alpha.md, "What's in this build").
    lines.push("This build carries no list of the fork's changes.");
  }
  return `${lines.join("\n")}\n`;
}

/**
 * The project's release stage name from the home's saved project map (default: this Mac's home and
 * the project key FORK), or undefined when it holds none or cannot be read: a release is never held
 * back for its title's stage.
 */
export async function readReleaseStage({ db, project } = {}) {
  try {
    const { HOME_DB, releaseStage } = await import("./fork_release-stage.ts");
    return releaseStage(db ?? HOME_DB, project ?? "FORK") ?? undefined;
  } catch (error) {
    console.error(`fork-release: the release stage was not read, so the title names none: ${error instanceof Error ? error.message : error}`);
    return undefined;
  }
}

/**
 * The create-release request for the bundle at `app`, or the reasons it gets none.
 * `stage` is the project's release stage name (docs/project-stages.md); the title names it
 * when given and reads as before when not.
 */
export function forkRelease(app, { stage } = {}) {
  const resources = join(app, "Contents", "Resources");
  const selfMap = readJson(join(resources, "self-map.json"));
  if (selfMap === null) return { problems: [`${app} has no readable Contents/Resources/self-map.json: it is not a packaged build`] };
  let packaged = null;
  const problems = [];
  try {
    packaged = readPackaged(resources);
  } catch (error) {
    problems.push(`the packaged app's package.json could not be read from app.asar: ${error.message}`);
  }
  // The app's own version is the one in app.asar's package.json (docs/alpha.md,
  // "Two version identities"); Info.plist holds only its numeric core.
  const version = String(packaged?.version ?? selfMap.version ?? "");
  const commit = String(selfMap.commit ?? "");
  problems.push(...forkArtifactProblems({ version, source: commit, packaged, selfMap, contains: () => true }));
  if (problems.length > 0) return { problems };
  return {
    problems,
    request: {
      tag_name: `v${version}`,
      target_commitish: commit,
      name: stage ? `Infinitary fork ${version} (${stage})` : `Infinitary fork ${version}`,
      body: notes({ version, commit, contents: selfMap.contents }),
      prerelease: upstreamOf(version).alpha,
    },
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [app, ...rest] = process.argv.slice(2);
  const option = (name) => (rest.includes(`--${name}`) ? rest[rest.indexOf(`--${name}`) + 1] : undefined);
  if (!app || rest.some((arg) => arg.startsWith("--") && !["--db", "--project"].includes(arg))) {
    console.error("usage: fork-release.mjs <app> [--db <firstmate.db>] [--project <key>]");
    process.exit(1);
  }
  const stage = await readReleaseStage({ db: option("db"), project: option("project") });
  const { problems, request } = forkRelease(app, { stage });
  if (problems.length > 0) {
    for (const problem of problems) console.error(`fork-release: ${problem}`);
    process.exit(1);
  }
  process.stdout.write(`${JSON.stringify(request, null, 2)}\n`);
}

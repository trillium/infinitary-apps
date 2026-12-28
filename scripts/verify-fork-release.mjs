#!/usr/bin/env node
// verify-fork-release.mjs - the gates a fork's release passes so it never
// reads as upstream's (docs/alpha.md "Fork versions"). Plain Node with the
// project's installed dependencies: the release workflow runs it on the signing
// runner after pnpm install, against the packaged app.
//
//   verify-fork-release.mjs version <version>
//     The version carries the build's date and 24-hour time after upstream's
//     number: X.Y.Z+YYYYMMDD.HHMM or X.Y.Z-alpha.R+YYYYMMDD.HHMM. A bare
//     upstream-looking number, such as 0.8.16 or 0.8.14-alpha.113-1, and the
//     X.Y.Z-fork.N builds were named by before are refused.
//
//   verify-fork-release.mjs artifact <app> --version <v> --source <sha> [--main <sha>]
//     The packaged app is this fork's own build: its package.json version is
//     the fork version, its self-map.json names the release's source commit
//     (the commit the build read the tree from, so an installer built
//     somewhere else, upstream's included, names another), and, when --main
//     names the fork's main commit the release was cut from, that source
//     contains it.
//
// Every refusal exits 1 and prints each reason.

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const FORK_VERSION =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(-alpha\.[1-9]\d*)?\+\d{4}(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])\.([01]\d|2[0-3])[0-5]\d$/;
const COMMIT = /^[0-9a-f]{40}$/;

/** The reasons a version is not a fork's; none when it is. */
export function forkVersionProblems(version) {
  return FORK_VERSION.test(version)
    ? []
    : [
        `${version} does not carry its build's date and 24-hour time after upstream's number (X.Y.Z+YYYYMMDD.HHMM or X.Y.Z-alpha.R+YYYYMMDD.HHMM): a fork never releases under a number that looks like upstream's`,
      ];
}

/**
 * The reasons a packaged app is not this fork's build of `source` at
 * `version`. `contains(main, source)` says whether `source` has `main` in its
 * history.
 */
export function forkArtifactProblems({ version, source, main, packaged, selfMap, contains }) {
  const problems = forkVersionProblems(version);
  if (!COMMIT.test(source)) problems.push(`source ${source} is not a full commit id`);
  if (packaged?.version !== version) {
    problems.push(
      `the packaged app's version is ${packaged?.version ?? "unreadable"}, not ${version}: it is not this release's build`,
    );
  }
  if (selfMap?.commit !== source) {
    problems.push(
      `the packaged app was built from ${selfMap?.commit ?? "no recorded commit"}, not the release's source ${source}: it is not a build of the fork's own code`,
    );
  }
  if (main !== undefined) {
    if (!COMMIT.test(main)) problems.push(`the fork's main commit ${main} is not a full commit id`);
    else if (COMMIT.test(source) && !contains(main, source)) {
      problems.push(`the release's source ${source} does not contain the fork's main commit ${main}`);
    }
  }
  return problems;
}

export function readJson(path) {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return null;
  }
}

/**
 * @electron/asar, the library electron-builder packs app.asar with. The project
 * installs it only as electron-builder's own dependency, so it is reached
 * through that package, from this script's folder rather than the current one.
 * Its command line is no substitute: extract-file writes the member into the
 * current folder instead of printing it, which from the checkout's root
 * replaces the checkout's own package.json.
 */
function asarLibrary() {
  const fromBuilder = createRequire(createRequire(import.meta.url).resolve("electron-builder"));
  return createRequire(fromBuilder.resolve("app-builder-lib"))("@electron/asar");
}

/**
 * The packaged app's package.json, read from its asar when it is packed there.
 * Throws why when app.asar holds none that can be read.
 */
export function readPackaged(resources) {
  const loose = join(resources, "app", "package.json");
  if (existsSync(loose)) return readJson(loose);
  const asar = join(resources, "app.asar");
  if (!existsSync(asar)) return null;
  return JSON.parse(asarLibrary().extractFile(asar, "package.json").toString("utf8"));
}

function gitContains(main, source) {
  try {
    execFileSync("git", ["merge-base", "--is-ancestor", main, source], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

function flag(argv, name) {
  const at = argv.indexOf(`--${name}`);
  return at === -1 ? undefined : argv[at + 1];
}

export function run(argv) {
  const [command, subject] = argv;
  if (command === "version" && subject) return forkVersionProblems(subject);
  if (command === "artifact" && subject) {
    const version = flag(argv, "version");
    const source = flag(argv, "source");
    if (!version || !source) return ["usage: artifact <app> --version <v> --source <sha> [--main <sha>]"];
    const resources = join(subject, "Contents", "Resources");
    let packaged = null;
    let unread;
    try {
      packaged = readPackaged(resources);
    } catch (error) {
      unread = `the packaged app's package.json could not be read from app.asar: ${error.message}`;
    }
    const problems = forkArtifactProblems({
      version,
      source,
      main: flag(argv, "main"),
      packaged,
      selfMap: readJson(join(resources, "self-map.json")),
      contains: gitContains,
    });
    return unread === undefined ? problems : [...problems, unread];
  }
  return ["usage: verify-fork-release.mjs version <version> | artifact <app> --version <v> --source <sha> [--main <sha>]"];
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const problems = run(process.argv.slice(2));
  if (problems.length > 0) {
    for (const problem of problems) console.error(`::error title=Not a fork release::${problem}`);
    process.exit(1);
  }
  console.log(`verify-fork-release: ${process.argv[2]} passed`);
}

import { mkdirSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { expect, test } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { folderRuns } from "../helper/fork_runsFrom";
import type { Launchctl } from "../helper/serviceLifecycle";
import { hostPlaces, hostsDir } from "./fork_hostFolder";
import { hostJobs, hostLabel } from "./fork_hostJob";

/**
 * A crew host's launchd job (the fork's hot swap plan, 2026-12-30, part 5:
 * "started as its own launchd job from its build's own folder" and "a build's
 * folder is kept while its host lives").
 */

const APP_LABEL = "app.infinitary.run";
const ID = "0123456789ab";

/** launchd as far as a load asks it: it keeps every job it is given, and says each one runs. */
function launchd() {
  const asked: string[][] = [];
  const launchctl: Launchctl = async (args) => {
    asked.push([...args]);
    return { ok: true, code: 0, output: args[0] === "print" ? "\truns = 1\n\tpid = 41\n" : "" };
  };
  return { asked, launchctl };
}

/** The program and words a job's file starts. */
const commandOf = (plist: string): string[] =>
  [
    ...(
      /<key>ProgramArguments<\/key>\s*<array>([\s\S]*?)<\/array>/.exec(plist)?.[1] ?? ""
    ).matchAll(/<string>([^<]*)<\/string>/g),
  ].map(([, word = ""]) => word);

test("the host is a job apart from the app's, whose command keeps its build's folder", async () => {
  const root = realpathSync(scratchDir("infinitary-host-job-"));
  const build = join(root, "builds", "v2");
  const program = join(build, "Contents", "MacOS", "Infinitary");
  mkdirSync(dirname(program), { recursive: true });
  writeFileSync(program, "");
  // A link leads to the newest build, as the one a switch of builds keeps does.
  const live = join(root, "live");
  symlinkSync(build, live);
  const dir = join(hostsDir(join(root, "data")), ID);
  mkdirSync(dir, { recursive: true });
  const { asked, launchctl } = launchd();
  const jobs = hostJobs({
    launchctl,
    uid: 501,
    label: APP_LABEL,
    launcher: { executable: join(live, "Contents", "MacOS", "Infinitary"), args: [] },
    env: {},
  });

  await jobs.start(ID, dir);

  const file = hostPlaces(dir).job;
  const label = hostLabel(APP_LABEL, ID);
  expect(label).not.toBe(APP_LABEL);
  expect(asked).toContainEqual(["bootstrap", "gui/501", file]);
  expect(asked.flat().filter((word) => word === `gui/501/${APP_LABEL}`)).toEqual([]);
  const command = commandOf(readFileSync(file, "utf8"));
  expect(command.slice(1)).toEqual(["work", "crew-host", dir]);

  // The clean-up of builds reads the command lines that run (`retireStrays`): this one keeps its build.
  const runs = folderRuns(async () => [command.join(" ")]);
  expect(await runs(build)).toBe(true);
  expect(await runs(join(root, "builds", "v1"))).toBe(false);
});

import { expect, test } from "vitest";
import { ProcessRoots } from "../placed/processRoots";
import { ShellGroups } from "../placed/shellGroups";
import type { HostPrograms } from "./fork_hostAsks";
import { HeardPrograms } from "./fork_hostPrograms";

/**
 * docs/helper/fork_crew-host.md, "What a host has of its own": "the memory and
 * disk watches, the privacy watches and the load line read a hosted
 * crewmate's programs as its own, and never end the host itself".
 */
const HOST = 4_100;
const CLIENT = 4_111;
const STARTED = "Fri Jan  1 20:14:31 2027";
const said = (programs: Partial<HostPrograms>): HostPrograms => ({
  pid: HOST,
  roots: [{ pid: CLIENT, owner: "task-a", kept: true, session: true }],
  groups: [],
  shells: [],
  ownBrowsers: [],
  ownWork: [],
  ...programs,
});

test("a program a host still runs stays on the watches' lists however often the host tells of it", () => {
  const roots = new ProcessRoots();
  const shells = new ShellGroups();
  const heard = new HeardPrograms(() => shells, roots);
  const shell = { group: 4_200, owner: "task-a", started: STARTED };
  heard.hear("one", said({}));
  heard.hear("one", said({ shells: [shell] }));
  heard.hear("one", said({ shells: [{ ...shell, ended: true }] }));

  expect(roots.read()).toEqual(new Map([[CLIENT, "task-a"]]));
  expect(roots.sessions()).toEqual(new Set([CLIENT]));
  expect(roots.protected()).toEqual(new Set([HOST, CLIENT]));
  expect(shells.of(4_200)).toEqual({ owner: "task-a", shellEnded: true, started: STARTED });
});

test("a number that passes to another task's program is that task's, and goes with its host", () => {
  const roots = new ProcessRoots();
  const heard = new HeardPrograms(() => undefined, roots);
  heard.hear("one", said({}));
  heard.hear(
    "one",
    said({ roots: [{ pid: CLIENT, owner: "task-b", kept: false, session: false }] }),
  );
  expect(roots.read()).toEqual(new Map([[CLIENT, "task-b"]]));
  expect(roots.protected()).toEqual(new Set([HOST]));

  heard.gone("one");
  expect(roots.read()).toEqual(new Map());
  expect(roots.protected()).toEqual(new Set());
});

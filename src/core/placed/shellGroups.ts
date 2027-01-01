import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { hostPlatform } from "../platform";
import type { TaskService } from "../tasks/taskService";
import { descendsFrom, type ProcessReading, readProcesses } from "./processResources";
import { type WindowsJobs, windowsJobs } from "./windowsProcesses";

/**
 * A crewmate shell's own process group (docs/axi-commands.md, "The crew's
 * programs"): whose task it is, whether the shell that leads it has ended, and
 * the leader's birth stamp when the app read it (`claimShellGroup`), which a
 * program that later took the group's number does not share.
 */
export type ShellGroup = { owner: string; shellEnded: boolean; started?: string };

/**
 * The process groups crewmate shells started in, each kept after its shell
 * ends until its task closes (`forgetClosed`, `forget`): a program the shell left
 * running, with `&` or nohup, is still in its group. A program that starts a
 * group of its own, as setsid and tmux do, is not.
 *
 * It is kept apart from `ProcessRoots.addGroup`, whose groups end with the run
 * that declared them and decide whose processor, memory and leftover programs
 * a program counts as: a group kept here until its task closes changes neither.
 */
export class ShellGroups {
  private readonly groups = new Map<number, ShellGroup>();
  private readonly owners = new Map<string, Set<number>>();
  private readonly listeners = new Set<(group: number, shell: ShellGroup | null) => void>();

  /**
   * `open` says whether an owner's task is still open; absent, every owner's
   * is. `changed` hears the open groups after each change, so a program in
   * another process can read them (`keepShellGroups`).
   */
  constructor(
    private readonly open: (owner: string) => boolean = () => true,
    private readonly changed?: (groups: ReadonlyMap<number, ShellGroup>) => void,
  ) {}

  private tell(): void {
    if (!this.changed) return;
    // Not asked of `open` per group: it can read a task's state from disk, and
    // `forgetClosed` already drops a closed task's groups.
    this.changed(new Map([...this.groups].map(([group, shell]) => [group, { ...shell }])));
  }

  /** A shell started leading `group` for `owner`, born at `started` when known; the answer marks its end. */
  add(group: number, owner: string, started?: string): () => void {
    // The system gives a number to a new group only once the old one is empty;
    // on Windows the app makes no job under a number whose old job still holds a program.
    const before = this.groups.get(group);
    if (before) this.owners.get(before.owner)?.delete(group);
    const shell: ShellGroup = { owner, shellEnded: false, ...(started ? { started } : {}) };
    this.groups.set(group, shell);
    const owned = this.owners.get(owner) ?? new Set<number>();
    owned.add(group);
    this.owners.set(owner, owned);
    this.tell();
    this.say(group);
    return () => {
      shell.shellEnded = true;
      this.tell();
    };
  }

  /** Hears every group there is, each new one, and each one forgotten (null). */
  follow(listener: (group: number, shell: ShellGroup | null) => void): () => void {
    this.listeners.add(listener);
    for (const [group, shell] of this.groups) listener(group, shell);
    return () => this.listeners.delete(listener);
  }

  private say(group: number): void {
    const shell = this.groups.get(group) ?? null;
    for (const listener of [...this.listeners]) listener(group, shell);
  }

  of(group: number): ShellGroup | undefined {
    const shell = this.groups.get(group);
    return shell && this.open(shell.owner) ? { ...shell } : undefined;
  }

  forgetClosed(owners: Iterable<string>): void {
    for (const owner of owners) if (!this.open(owner)) this.forget(owner);
  }

  /** The owner's task closed; opened again, it does not get these groups back. */
  forget(owner: string): void {
    const owned = this.owners.get(owner) ?? [];
    this.owners.delete(owner);
    let forgot = false;
    for (const group of owned) {
      forgot = true;
      this.groups.delete(group);
      this.say(group);
    }
    if (forgot) this.tell();
  }
}

/**
 * The home's shell groups, each the crew's while its task is open and
 * forgotten once it closes or is removed.
 */
// The window's main process loads this module at its start, so the closed rule stands here
// (`TaskService.isClosed`) instead of importing the task service (window-loads-no-core).
export function shellGroupsOf(
  tasks: Pick<TaskService, "get" | "onChange">,
  isClosed: (record: Parameters<typeof TaskService.isClosed>[0]) => boolean = ({ status }) =>
    status !== "open" && status !== "active",
): ShellGroups {
  const groups = new ShellGroups((owner) => {
    const record = tasks.get(owner);
    return record !== undefined && !isClosed(record);
  });
  tasks.onChange(({ taskIds, removed }) => groups.forgetClosed([...taskIds, ...removed]));
  return groups;
}

/**
 * A work run's shell groups, each the crew's while `open` says its task is
 * and written to `path` after every change, where a window app on the same
 * computer reads them (`readShellGroups`). The file starts empty: a group a
 * run before this one kept is not this run's to vouch for.
 */
export function keptShellGroups(open: (owner: string) => boolean, path: string): ShellGroups {
  keepShellGroups(path, new Map());
  return new ShellGroups(open, (live) => keepShellGroups(path, live));
}

/**
 * Adds each shell's group to every one of `kept`, which each forget it by
 * their own rule: a work run's window door drops a group once its task
 * closes, while its yes door refuses what that shell left running until the
 * run ends (`startWorkLocalYes`), so the two never share one `ShellGroups`.
 */
export function toEachShellGroups(
  ...kept: readonly Pick<ShellGroups, "add">[]
): Pick<ShellGroups, "add"> {
  return {
    add: (group, owner, started) => {
      const ended = kept.map((groups) => groups.add(group, owner, started));
      return () => {
        for (const end of ended) end();
      };
    },
  };
}

/**
 * A crewmate's shell told the task channel its process number
 * (`resources/axi-bin/infinitary-crew-shell`, which Claude's client and the
 * Windows `.cmd` task command launchers run through): keep its shell's group
 * for `owner`. The client starts
 * each command's shell leading a process group of its own, and the shell
 * runs the program as itself, or, when it does not replace itself, as its
 * child; so the group kept is the one the program or its parent leads.
 * The client also runs its servers and hooks through the program, inside
 * the client's group, which neither they nor the client leads, so none of
 * those is kept.
 * The leader must be a program this app started, directly or through
 * programs it started (`appPid`), never the app itself, so no program can
 * name another's group; its birth stamp is kept with it, since the app
 * never hears that shell end.
 * Windows starts no group for the shell, so there the program itself, once
 * the app has checked it started it, leads a job the app makes, which
 * everything the command starts is in.
 */
export async function claimShellGroup(
  groups: Pick<ShellGroups, "add">,
  owner: string,
  pid: number,
  options: {
    appPid?: number;
    read?: () => Promise<ProcessReading[] | null>;
    platform?: NodeJS.Platform;
    jobs?: Pick<WindowsJobs, "lead">;
  } = {},
): Promise<boolean> {
  const rows = await (options.read ?? readProcesses)();
  if (!rows) return false;
  const byPid = new Map(rows.map((row) => [row.pid, row]));
  const row = byPid.get(pid);
  if (!row || row.exited) return false;
  if ((options.platform ?? hostPlatform()) === "win32") {
    if (descendsFrom(pid, options.appPid ?? process.pid, byPid) !== true) return false;
    // Inside the crew job, under the crew's memory ceiling (./windowsCrew.ts).
    const started = (options.jobs ?? windowsJobs).lead(pid, row.started, { owner });
    if (!started) return false;
    groups.add(pid, owner, started);
    return true;
  }
  const leader = row.group === pid ? row : byPid.get(row.parent);
  if (!leader || leader.exited || leader.pid !== row.group || leader.group !== leader.pid)
    return false;
  if (!leader.started) return false;
  if (descendsFrom(leader.pid, options.appPid ?? process.pid, byPid) !== true) return false;
  groups.add(leader.pid, owner, leader.started);
  return true;
}

/** The file in a run's data folder that holds its open shell groups. */
export const SHELL_GROUPS_FILE = "shell-groups.json";

/**
 * Writes the open groups to `path`, where a window app on the same computer
 * reads them (`readShellGroups`): its door refuses a program a crewmate's
 * shell left running, whose shell this run started. A failed write leaves the
 * earlier file.
 */
export function keepShellGroups(path: string, groups: ReadonlyMap<number, ShellGroup>): void {
  try {
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    const temporary = `${path}.${process.pid}.tmp`;
    writeFileSync(temporary, JSON.stringify([...groups]), { mode: 0o600 });
    renameSync(temporary, path);
  } catch (error) {
    console.warn(`[shell-groups] could not keep the shell groups: ${String(error)}`);
  }
}

/** The groups another run kept at `path`, read afresh at each call; none where unreadable. */
export function readShellGroups(path: string): (group: number) => ShellGroup | undefined {
  try {
    const kept = new Map(JSON.parse(readFileSync(path, "utf8")) as [number, ShellGroup][]);
    return (group) => kept.get(group);
  } catch {
    return () => undefined;
  }
}

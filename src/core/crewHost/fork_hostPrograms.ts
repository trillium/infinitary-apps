import { type ProcessRoots, processRoots } from "../placed/processRoots";
import { ShellGroups } from "../placed/shellGroups";
import type { AskApp, HostPrograms } from "./fork_hostAsks";

/**
 * The programs a crew host runs, told to the app (docs/helper/fork_crew-host.md):
 * the app alone watches this computer's memory, disk and privacy questions and
 * keeps the line for heavy runs, and each of those asks whose a program is of
 * lists only the process that started it fills.
 */
const LOOK_MS = 1_000;

export class ToldPrograms {
  readonly shellGroups = new ShellGroups();
  private readonly shells = new Map<number, { owner: string; started?: string; ended?: true }>();
  private told = "";
  private readonly timer: NodeJS.Timeout;

  constructor(
    private readonly host: string,
    private readonly ask: AskApp,
    private readonly linked: () => boolean,
  ) {
    const { shellGroups } = this;
    const add = shellGroups.add.bind(shellGroups);
    shellGroups.add = (group, owner, started) => {
      const shell: { owner: string; started?: string; ended?: true } = { owner };
      if (started) shell.started = started;
      this.shells.set(group, shell);
      const end = add(group, owner, started);
      return () => {
        shell.ended = true;
        end();
      };
    };
    this.timer = setInterval(() => void this.tell(), LOOK_MS);
  }

  /** The app reads what runs here now; resolves once it does, at once when nothing changed. */
  async tell(): Promise<void> {
    if (!this.linked()) return;
    const programs = this.read();
    const now = JSON.stringify(programs);
    if (now === this.told) return;
    this.told = now;
    await this.ask("host:note", { note: "programs", host: this.host, programs }).catch(() => {
      this.told = "";
    });
  }

  /** A new app knows none of it. */
  greeted(): void {
    this.told = "";
    void this.tell();
  }

  /** The task's conversation is no longer this host's: its shells are nobody's here. */
  forget(task: string): void {
    this.shellGroups.forget(task);
    for (const [group, { owner }] of this.shells) if (owner === task) this.shells.delete(group);
  }

  close(): void {
    clearInterval(this.timer);
  }

  private read(): HostPrograms {
    const kept = processRoots.protected();
    const sessions = processRoots.sessions();
    return {
      pid: process.pid,
      roots: [...processRoots.read()].map(([pid, owner]) => ({
        pid,
        owner,
        kept: kept.has(pid),
        session: sessions.has(pid),
      })),
      groups: [...processRoots.readGroups()].map(([group, claim]) => ({ group, ...claim })),
      shells: [...this.shells].map(([group, shell]) => ({ group, ...shell })),
      ownBrowsers: [...processRoots.readOwnBrowsers()],
      ownWork: [...processRoots.readOwnWork()],
    };
  }
}

/** The app's side: what each host last told, in the lists the app's own watches read. */
export class HeardPrograms {
  /** What takes each program of a host off those lists again, by what was told of it. */
  private readonly undos = new Map<string, Map<string, () => void>>();

  constructor(
    private readonly shellGroups: () => Pick<ShellGroups, "add" | "of"> | undefined,
    private readonly roots: ProcessRoots = processRoots,
  ) {}

  hear(host: string, programs: HostPrograms): void {
    const { roots } = this;
    const told = new Map<string, () => () => void>([
      [`host ${programs.pid}`, () => roots.protectOwn(programs.pid)],
    ]);
    for (const { pid, owner, session, kept } of programs.roots)
      told.set(`root ${pid} ${owner} ${session} ${kept}`, () =>
        roots.add(pid, owner, session ? "session" : kept),
      );
    for (const { group, owner, started } of programs.groups)
      told.set(`group ${group} ${owner} ${started}`, () => roots.addGroup(group, owner, started));
    for (const pid of programs.ownBrowsers)
      told.set(`browser ${pid}`, () => roots.addOwnBrowser(pid));
    for (const pid of programs.ownWork) told.set(`work ${pid}`, () => roots.addOwnWork(pid));
    this.keep(host, told);

    const shellGroups = this.shellGroups();
    for (const { group, owner, started, ended } of programs.shells) {
      const known = shellGroups?.of(group);
      if (known?.owner === owner && known.shellEnded === (ended === true)) continue;
      const end = shellGroups?.add(group, owner, started);
      if (ended) end?.();
    }
  }

  /** The host is gone, and the programs it kept with it. */
  gone(host: string): void {
    this.keep(host, new Map());
  }

  close(): void {
    for (const host of [...this.undos.keys()]) this.gone(host);
  }

  private keep(host: string, told: ReadonlyMap<string, () => () => void>): void {
    const before = this.undos.get(host) ?? new Map<string, () => void>();
    // First, since each goes by its number alone, which one told now may have taken over.
    for (const [key, undo] of before) if (!told.has(key)) undo();
    const now = [...told].map(([key, add]) => [key, before.get(key) ?? add()] as const);
    if (now.length > 0) this.undos.set(host, new Map(now));
    else this.undos.delete(host);
  }
}

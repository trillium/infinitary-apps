import { setTimeout as delay } from "node:timers/promises";
import { CLAUDE_CONTROL_PROFILE } from "../claude/claudeQueryCore";
import { shareStores } from "../claude/claudeStoreLease";
import { forgetStoreMarks, SharedStores, sharedStoresDir } from "../claude/fork_sharedStores";
import type { AppPaths } from "../paths";
import { CREWMATE_TOOLS } from "../pi/crewmateTaskTools";
import type { AnsweredWait, PlacedHost } from "../placed/crewMachines";
import { NotHeldHere } from "../placed/placedCallbacks";
import { processRoots } from "../placed/processRoots";
import {
  LOCAL_MACHINE_ID,
  type ModelSession,
  type SessionFactories,
  type SessionSpec,
} from "../session/session";
import { bindTools } from "../session/tools";
import { TaskService } from "../tasks/taskService";
import { AnsweredOnce } from "./fork_answeredOnce";
import { CrewHosts, NoCrewHost } from "./fork_crewHosts";
import type { HeldSessions, HeldSide } from "./fork_heldSessions";
import type { HostNews, OwnAsk, OwnAsks } from "./fork_hostAsks";
import { HostBrowsers, pickFor } from "./fork_hostBrowsers";
import { namedToHost } from "./fork_hostCrossing";
import { borrowed, type HostedCrew, type Lent } from "./fork_hostedCrew";
import type { HostBuild } from "./fork_hostFolder";
import type { HostJobs } from "./fork_hostJob";
import { messageOf } from "./fork_hostWire";
import { type CrewScript, playScript, scriptedHost } from "./fork_scriptedCrew";

/**
 * The home's Claude crew in its crew hosts, as the app keeps it
 * (docs/helper/fork_crew-host.md): which conversation opens in a host, what
 * the hosts are answered beside what a computer that runs work is, and what
 * the rest of the app reads of a task held in one (`HostedCrew`).
 */

/** How long a host may take to have told everything of a conversation that rests. */
const LET_GO_MS = 10_000;
const LET_GO_LOOK_MS = 100;

export type HomeCrewOptions = {
  paths: AppPaths;
  build: HostBuild;
  jobs: HostJobs;
  /** The developers' scripted crewmate, which no record holds. */
  script?: CrewScript | undefined;
  superseded(run: number): void;
  startMs?: number;
  log(line: string): void;
};

export class HomeCrew implements HostedCrew {
  private hosts!: CrewHosts;
  private readonly crewReady: Promise<void>;
  private hasCrew!: () => void;
  readonly browsers = new HostBrowsers(
    () => this.sessions,
    () => this.hosts.inReach(),
  );
  private readonly once = new AnsweredOnce(() => this.sessions.ending);
  private readonly edits = new Map<string, NonNullable<SessionSpec["edits"]>>();
  /** What undoes what the app's watches were last told of each host's programs. */
  private readonly programs = new Map<string, (() => void)[]>();
  private readonly closing = new Set<string>();
  /** The scripted crewmate, as the crew opens it. */
  readonly scripted: ReturnType<typeof scriptedHost>;
  private unfollow: (() => void) | undefined;

  private constructor(private readonly options: HomeCrewOptions) {
    this.crewReady = new Promise((resolve) => {
      this.hasCrew = resolve;
    });
    const { script, paths } = options;
    const dir = `${paths.crewmatesDir}/${script?.task ?? "script"}/sessions`;
    this.scripted = scriptedHost(script, () => this.hosts, dir);
  }

  /** Called before the core starts: what a host holds is known before anything here recovers a turn. */
  static async start(options: HomeCrewOptions): Promise<HomeCrew> {
    const crew = new HomeCrew(options);
    const { paths, log } = options;
    crew.hosts = await CrewHosts.start({
      dataDir: paths.userData,
      paths,
      build: options.build,
      jobs: options.jobs,
      superseded: options.superseded,
      ...(options.startMs === undefined ? {} : { startMs: options.startMs }),
      crewReady: crew.crewReady,
      followed: (id, gone, pid) => {
        if (!gone) {
          // What was finished while the host was away closes there now.
          for (const task of crew.held()) void crew.closeIfOver(task);
          crew.browsers.changed();
          return;
        }
        crew.heardPrograms(id, []);
        if (pid !== null)
          void forgetStoreMarks(paths.userData, pid).catch((error: unknown) =>
            // i18n-exempt: a line of the log, which developers read
            log(`could not forget what a gone crew host marked: ${messageOf(error)}`),
          );
      },
      taken: () => crew.browsers.changed(),
      putDown: (task) => {
        const supervisor = task === options.script?.task ? undefined : borrowed().supervisor;
        return supervisor ? supervisor.sessions.releaseConversation(task) : crew.letGo(task);
      },
      tasks: {
        get: (task) => crew.scripted.tasks.get(task) ?? borrowed().tasks?.get(task),
        resumeObservations: (...told) => borrowed().tasks?.resumeObservations(...told),
      },
      crew: () => crew.crew(),
      browsers: () => borrowed().browsers?.there,
      named: (spec) => {
        const created = borrowed().gitRoute?.endpoint.createdBy(spec.owner);
        return { ...namedToHost(spec), ...(created ? { created } : {}) };
      },
      answerOwn: (side, channel, request) => crew.answerOwn(side, channel as OwnAsk, request),
      now: Date.now,
      log,
    });
    shareStores(
      new SharedStores(sharedStoresDir(paths.userData), () => crew.sessions.refreshRecords()),
    );
    return crew;
  }

  get run(): number {
    return this.hosts.run;
  }

  get sessions(): HeldSessions {
    return this.hosts.sessions;
  }

  /** The core stands, so its crew can answer: what the hosts hold is taken up. */
  attach(): void {
    const { tasks } = borrowed();
    this.unfollow = tasks?.onChange(({ taskIds, removed }) => {
      for (const task of [...taskIds, ...removed]) void this.closeIfOver(task);
    });
    for (const task of this.held()) void this.closeIfOver(task);
    const { script, log } = this.options;
    if (!script) return;
    void this.greeted()
      .then(() => playScript(script, this.run, this.scripted.open))
      // i18n-exempt: a line of the log, which developers read
      .catch((error: unknown) => log(`the scripted conversation stopped: ${messageOf(error)}`));
  }

  /** Resolves once every host that was there as the app started is greeted, or found gone. */
  greeted(): Promise<void> {
    return this.hosts.greeted();
  }

  /** The app ends: from here on nothing that fails is answered, so the next start answers it. */
  stopping(): void {
    this.sessions.stopping();
  }

  async close(): Promise<void> {
    this.unfollow?.();
    await this.hosts.close();
    for (const host of [...this.programs.keys()]) this.heardPrograms(host, []);
    shareStores(undefined);
  }

  lent(name: keyof Lent): void {
    // The last of what answering a host takes (`servePlacedToCrew`).
    if (name === "crew") this.hasCrew();
  }

  factories(home: SessionFactories): SessionFactories {
    const { claude } = home;
    if (!claude) return home;
    return {
      ...home,
      claude: {
        ...claude,
        open: async (spec) => {
          if (!goesToHost(spec)) return claude.open(spec);
          try {
            return await this.openHeld(spec);
          } catch (error) {
            if (!(error instanceof NoCrewHost) || this.holds(spec.owner)) throw error;
            // i18n-exempt: a line of the log, which developers read
            this.options.log(`${spec.owner} opens in the app: ${messageOf(error)}`);
            return claude.open(spec);
          }
        },
      },
    };
  }

  holds(task: string): boolean {
    return this.sessions.holds(task);
  }

  held(): string[] {
    return this.sessions.held();
  }

  ready(task: string): boolean {
    return this.sessions.ready(task);
  }

  confirm(task: string): Promise<boolean> {
    return this.sessions.confirm(task);
  }

  answerReads(task: string): Promise<AnsweredWait[]> {
    return this.sessions.answerReads(task);
  }

  refused(task: string): boolean {
    return this.sessions.refused(task);
  }

  refuse(task: string, refused: boolean): void {
    this.sessions.refuse(task, refused);
  }

  async letGo(task: string): Promise<boolean> {
    // What its client said as the app let go of it may still be on its way here.
    const until = performance.now() + LET_GO_MS;
    while (!((await this.scripted.putDown(task)) && (await this.sessions.leave(task)))) {
      if (performance.now() > until) return false;
      await delay(LET_GO_LOOK_MS);
    }
    return true;
  }

  private async openHeld(spec: SessionSpec): Promise<ModelSession> {
    if (spec.edits) this.edits.set(spec.owner, spec.edits);
    const callbacks = {
      ...spec.callbacks,
      ...borrowed().supervisor?.toolHooks.hostedCallbacks(spec.owner),
    };
    const session = await this.sessions.open({ ...spec, callbacks }, CLAUDE_CONTROL_PROFILE);
    // A page kept from the task's last browser is its host's to tell now.
    this.browsers.changed();
    return session;
  }

  private crew(): PlacedHost | undefined {
    const { crew } = borrowed();
    const { script } = this.options;
    if (!script) return crew;
    const played = this.scripted.crew;
    return {
      ...(crew ?? played),
      adopt: (task) => (task === script.task || !crew ? played : crew).adopt(task),
      caughtUp: (tasks, ahead) => {
        const others = tasks.filter((task) => task !== script.task);
        if (others.length < tasks.length) played.caughtUp([script.task]);
        crew?.caughtUp(others, ahead);
      },
      settled: (task) => (task === script.task ? undefined : crew?.settled(task)),
      reopened: (task) => (task === script.task ? undefined : crew?.reopened(task)),
    };
  }

  /** A finished task's conversation closes for good in its host, which then holds it no more. */
  private async closeIfOver(task: string): Promise<void> {
    if (!this.holds(task) || this.closing.has(task) || task === this.options.script?.task) return;
    const record = borrowed().tasks?.get(task);
    if (record && !TaskService.isClosed(record) && !record.deviceId) return;
    this.closing.add(task);
    try {
      if (!record || TaskService.isClosed(record)) await this.sessions.closeTask(task);
      await this.letGo(task);
      this.edits.delete(task);
    } catch (error) {
      // Its host is away: it is closed as that host is greeted again.
      // i18n-exempt: a line of the log, which developers read
      this.options.log(`could not close ${task} in its crew host: ${messageOf(error)}`);
    } finally {
      this.closing.delete(task);
    }
  }

  private answerOwn(
    side: HeldSide,
    channel: OwnAsk,
    request: Record<string, unknown>,
  ): Promise<unknown> | undefined {
    switch (channel) {
      case "host:tool":
        return this.once.answer(side, channel, request as OwnAsks["host:tool"]["asked"], (asked) =>
          this.runTool(side, asked),
        );
      case "host:command": {
        const asked = request as OwnAsks["host:command"]["asked"];
        const answer = async () => {
          await side.live();
          const { channel: commands } = borrowed();
          // i18n-exempt: words between the app and its crew host, which no person reads
          if (!commands) throw new NotHeldHere("The app has no task channel.");
          return commands.relayed(asked.task, asked, asked.message);
        };
        // The line answers a claim asked again as it answered it: it keeps each by its own name.
        return asked.message.op.startsWith("load.")
          ? answer()
          : this.once.answer(side, channel, asked, answer);
      }
      case "host:git":
        return this.readGit(request as OwnAsks["host:git"]["asked"]);
      case "host:choose-files": {
        const { multiple } = request as OwnAsks["host:choose-files"]["asked"];
        return borrowed().pageHost?.chooseFiles?.({ multiple }) ?? Promise.resolve([]);
      }
      case "host:open-app": {
        const { url } = request as OwnAsks["host:open-app"]["asked"];
        return (borrowed().pageHost?.openApp?.(url) ?? Promise.resolve()).then(() => ({
          ok: true,
        }));
      }
      case "host:pick": {
        const { deviceId, request: piece } = request as OwnAsks["host:pick"]["asked"];
        return pickFor(deviceId, piece);
      }
      case "host:note":
        return this.hear(side, request as HostNews).then(() => ({ ok: true }));
      default:
        return undefined;
    }
  }

  private async runTool(side: HeldSide, asked: OwnAsks["host:tool"]["asked"]): Promise<unknown> {
    const session = await side.live();
    const [tool] = bindTools(
      CREWMATE_TOOLS.filter((each) => each.name === asked.name),
      session.callbacks ?? {},
    );
    if (!tool) throw new Error("That tool is not this task's.");
    return tool.run(asked.args as never);
  }

  private async readGit(asked: OwnAsks["host:git"]["asked"]): Promise<unknown> {
    const { forges, gitReads } = borrowed();
    switch (asked.read) {
      case "sign-in":
        return (await forges?.gitSignIn(asked.key)) ?? null;
      case "branches":
        return (await gitReads?.ownedBranches(asked.of)) ?? [];
      case "working":
        return (await gitReads?.workingBranches?.(asked.host, asked.repository)) ?? [];
      case "account":
        return (await gitReads?.accountFor?.(asked.owner, asked.host, asked.repository)) ?? null;
    }
  }

  private async hear(side: HeldSide, news: HostNews): Promise<void> {
    switch (news.note) {
      case "account": {
        const hears = borrowed().claude?.[news.told] as ((...args: unknown[]) => void) | undefined;
        hears?.(...news.args);
        return;
      }
      case "edit": {
        if (!this.edits.has(news.task)) await side.live();
        this.edits.get(news.task)?.(news.path);
        return;
      }
      case "created":
        borrowed().gitRoute?.endpoint.carryCreated(news.task, news.branches);
        return;
      case "rejected":
        borrowed().forges?.rejected(news.host);
        return;
      case "programs": {
        const { pid, roots, groups, shells, ownBrowsers, ownWork } = news.programs;
        const { shellGroups } = borrowed();
        this.heardPrograms(news.host, [
          processRoots.protectOwn(pid),
          ...roots.map((root) =>
            processRoots.add(root.pid, root.owner, root.session ? "session" : root.kept),
          ),
          ...groups.map((each) => processRoots.addGroup(each.group, each.owner, each.started)),
          ...ownBrowsers.map((each) => processRoots.addOwnBrowser(each)),
          ...ownWork.map((each) => processRoots.addOwnWork(each)),
        ]);
        for (const { group, owner, started, ended } of shells) {
          const known = shellGroups?.of(group);
          if (known?.owner === owner && known.shellEnded === (ended === true)) continue;
          const end = shellGroups?.add(group, owner, started);
          if (ended) end?.();
        }
      }
    }
  }

  private heardPrograms(host: string, now: (() => void)[]): void {
    for (const undo of this.programs.get(host) ?? []) undo();
    if (now.length > 0) this.programs.set(host, now);
    else this.programs.delete(host);
  }
}

/**
 * A home Claude crewmate's own conversation. The first mate's, a one-shot
 * question, and a task whose commands run in a container stay in the app.
 */
function goesToHost(spec: SessionSpec): boolean {
  return (
    spec.machine === LOCAL_MACHINE_ID &&
    spec.binding.backend === "claude" &&
    spec.binding.accountId !== "" &&
    spec.shape.turns === "rolling" &&
    spec.builtins === "coding" &&
    !spec.runsIn &&
    borrowed().tasks?.get(spec.owner) !== undefined
  );
}

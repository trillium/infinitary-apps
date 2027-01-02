import { type WorkOrderRequest, workOrders } from "@shared/work";
import { LinkedTime } from "../axi/fork_countedTime";
import { ConversationNotOpenError } from "../connection/conversationNotOpen";
import { SessionHost } from "../helper/sessionHost";
import type { HostWork, WorkPlace } from "./fork_crewWork";
import type { AskApp } from "./fork_hostAsks";
import type { NamedToHost } from "./fork_hostCrossing";
import { HostedTasks } from "./fork_hostedTasks";
import { type HostBuild, HostFolder } from "./fork_hostFolder";
import { HostLink } from "./fork_hostLink";
import { messageOf } from "./fork_hostWire";

/**
 * A crew host (docs/helper/fork_crew-host.md): the process beside the app
 * that holds conversations, so stopping or replacing the app cuts none of
 * their turns. It is a computer that runs work (`SessionHost`) for the home on
 * this very computer: the same orders, numbered events and callbacks, over a
 * link only this account can open, in the home's own task folders.
 *
 * The record, the load line, the working-copy pool, the trash and the account
 * list each keep one owner, the app: nothing here opens, builds or sweeps one
 * (`fork_crewHost.owners.integration.test.ts`).
 */

/** How long a host that holds nothing waits for a task before it ends. */
const REST_MS = 60_000;

export type CrewHostOptions = {
  dataDir: string;
  crewmatesDir: string;
  dir: string;
  id: string;
  build: HostBuild;
  /** What it holds conversations with (`openCrewWork`), opened in the host's own folder. */
  work(place: WorkPlace): Promise<HostWork>;
  restMs?: number;
  now?: () => number;
  log: (line: string) => void;
};

/** The stay an ask of the host's own is made in, as every work request says it. */
function stayIn(tasks: HostedTasks, task: string): { stay?: number } {
  const { stay } = tasks.list().includes(task) ? tasks.state(task) : {};
  return stay === undefined ? {} : { stay };
}

/** Which task an order is about, or undefined for the roster. */
function taskOf(args: unknown): string | undefined {
  const [fields] = Array.isArray(args) ? (args as [{ task?: unknown }?]) : [];
  return typeof fields?.task === "string" ? fields.task : undefined;
}

export class CrewHost {
  /** Resolves once the host let go of everything, by itself or because it was told to stop. */
  readonly ended: Promise<void>;
  private hasEnded!: () => void;
  private ending: Promise<void> | undefined;
  private readonly timer: NodeJS.Timeout;
  private restingSince: number | undefined;
  private looking = false;
  /** Orders under way, which a host about to end waits out. */
  private ordering = 0;

  private constructor(
    private readonly options: CrewHostOptions,
    private readonly folder: HostFolder,
    private readonly tasks: HostedTasks,
    private readonly host: SessionHost,
    private readonly link: HostLink,
    private readonly work: HostWork,
  ) {
    this.ended = new Promise((resolve) => {
      this.hasEnded = resolve;
    });
    const restMs = options.restMs ?? REST_MS;
    this.timer = setInterval(
      () => void this.look(restMs),
      Math.max(20, Math.min(5_000, restMs / 4)),
    );
  }

  static async start(options: CrewHostOptions): Promise<CrewHost> {
    const now = options.now ?? Date.now;
    const folder = await HostFolder.open(options.dir, options.id, options.build);
    const me = { host: folder.id, pid: process.pid, startedAt: folder.startedAt };
    const tasks = new HostedTasks({ ...options, hostDir: options.dir, me, now });
    await tasks.reclaim();
    const made: { crew?: CrewHost; link?: HostLink } = {};
    const ask = (
      channel: Parameters<HostLink["ask"]>[0],
      asked: unknown,
      signal?: AbortSignal,
    ): Promise<unknown> => {
      if (!made.link) throw new Error("The crew host asked its home before its link was open.");
      return made.link.ask(channel, asked, signal);
    };
    // Typed by its channel alone (`OwnAsks`): both ends are this build or the one before it.
    const askApp = ((channel, asked, signal) =>
      ask(
        channel,
        [{ ...asked, ...("task" in asked ? stayIn(tasks, asked.task) : {}) }],
        signal,
      )) as AskApp;
    const counted = new LinkedTime();
    const homeChanges = () => made.link?.homeChanges() ?? null;
    const work = await options.work({
      folder,
      tasks,
      ask,
      askApp,
      linked: () => made.link?.linked() === true,
      named: (task) => tasks.named(task),
      homeChanges,
      counted,
      log: options.log,
    });
    const host = new SessionHost({
      tasks,
      ...work.session,
      ask,
      secretRunsDir: folder.places.secretRuns,
      homeVersion: () => made.link?.homeVersion() ?? null,
      homeChanges,
      now,
      log: options.log,
    });
    work.attach?.(host);
    const link = await HostLink.open({
      folder,
      order: async (channel, args, named) => {
        if (!made.crew) throw new Error("This crew host is still starting.");
        return made.crew.order(channel, args, named);
      },
      rests: async (task) => made.crew?.working(task) === false,
      letGo: async (task, through) => (await made.crew?.letGo(task, through)) ?? false,
      stopSafely: (task) => host.beside.stopSafely(task),
      reached: () => {
        counted.back();
        host.reached();
        work.greeted?.();
      },
      away: () => {
        counted.away();
        work.away?.();
      },
      log: options.log,
    });
    made.link = link;
    made.crew = new CrewHost(options, folder, tasks, host, link, work);
    return made.crew;
  }

  /** Ends now: a running turn is cut, as when the app that held one in its own process quit. */
  stop(): Promise<void> {
    return this.end(false);
  }

  private async order(
    channel: string,
    args: unknown,
    named: NamedToHost | undefined,
  ): Promise<unknown> {
    this.ordering += 1;
    try {
      const task = taskOf(args);
      const held = task === undefined || this.tasks.list().includes(task);
      if (channel === "inf:session:open") await this.takeUp(args, named);
      else if (!held) throw new ConversationNotOpenError();
      const answer = await (this.work.order?.(channel, args) ?? this.host.answer(channel, args));
      // What an earlier host left unsaid of a task taken just now goes on, once the app has this
      // answer, and so does the end of each job that host was still running as it ended.
      if (!held && task !== undefined)
        setImmediate(() => {
          this.host.beside.tellCutJobs(task);
          this.host.reached();
        });
      return answer;
    } finally {
      this.ordering -= 1;
    }
  }

  /** The task is this host's before its conversation opens, in the folders the app made for it. */
  private async takeUp(args: unknown, named: NamedToHost | undefined): Promise<void> {
    const [{ task, spec }]: WorkOrderRequest<"inf:session:open"> =
      workOrders["inf:session:open"].request.parse(args);
    if (!named) throw new Error("An open for a crew host names the folders it runs in.");
    await this.tasks.claim(task);
    this.tasks.name(task, { ...named, spec });
  }

  private async letGo(task: string, through = 0): Promise<boolean> {
    if (!this.tasks.list().includes(task)) return true;
    if (this.working(task) || !(await this.host.letGo(task, through))) return false;
    this.work.letGo?.(task);
    await this.tasks.release(task);
    return true;
  }

  /** A turn, the client's own background work, or a job whose end the app has not answered. */
  private working(task: string): boolean {
    return (
      this.host.working(task) ||
      this.tasks.jobs(task).length > 0 ||
      this.work.working?.(task) === true
    );
  }

  /**
   * Lets go of each task with no open conversation and nothing left to say,
   * and ends the host once it has held nothing for `restMs`. One that is still
   * the newest keeps a conversation at rest, whose next turn opens here; the
   * app takes those of an older one (`letGo`).
   */
  private async look(restMs: number): Promise<void> {
    if (this.looking || this.ending) return;
    this.looking = true;
    try {
      const open = new Set(
        workOrders["inf:session:roster"].response
          .parse(await this.host.answer("inf:session:roster", []))
          .tasks.flatMap((row) => (row.open ? [row.task] : [])),
      );
      for (const task of this.tasks.list()) if (!open.has(task)) await this.letGo(task);
      if (this.tasks.list().length > 0 || this.ordering > 0) {
        this.restingSince = undefined;
        return;
      }
      this.restingSince ??= performance.now();
      if (performance.now() - this.restingSince >= restMs) await this.end(true);
    } catch (error) {
      // i18n-exempt: a line of the log, which developers read
      this.options.log(`could not tell what this crew host still holds: ${messageOf(error)}`);
    } finally {
      this.looking = false;
    }
  }

  private end(holdsNothing: boolean): Promise<void> {
    this.ending ??= (async () => {
      clearInterval(this.timer);
      if (holdsNothing) {
        // i18n-exempt: a line of the log, which developers read
        this.options.log("this crew host holds nothing and ends");
        // Before the link closes, so an app whose order that cuts asks another host.
        this.folder.ends();
      }
      // An answer the link's close brings reads as this stop's, never as the app's.
      this.host.stopping();
      await this.link.close();
      await this.host.close();
      await this.work.close();
      for (const task of this.tasks.list()) await this.tasks.release(task);
      this.folder.close();
      this.hasEnded();
    })();
    return this.ending;
  }
}

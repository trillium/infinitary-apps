import { type WorkOrderRequest, workOrders } from "@shared/work";
import { ConversationNotOpenError } from "../connection/conversationNotOpen";
import { SessionHost } from "../helper/sessionHost";
import type { SessionHostOptions } from "../helper/sessionHostOptions";
import type { NamedFolders } from "./fork_hostCrossing";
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

/** The commands of the crew's shells here, kept under the host's own keys. */
export type HostCommands = {
  commands: NonNullable<SessionHostOptions["commands"]>;
  close(): void;
};

export type CrewHostOptions = Pick<SessionHostOptions, "factories" | "bind"> & {
  dataDir: string;
  crewmatesDir: string;
  dir: string;
  id: string;
  build: HostBuild;
  commands?: (keysDir: string) => Promise<HostCommands>;
  restMs?: number;
  now?: () => number;
  log: (line: string) => void;
};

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
    private readonly shells: HostCommands | undefined,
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
    const shells = await options.commands?.(folder.places.taskChannel);
    const made: { crew?: CrewHost; link?: HostLink } = {};
    const host = new SessionHost({
      tasks,
      factories: options.factories,
      bind: options.bind,
      ask: (channel, args, signal) => {
        if (!made.link) throw new Error("The crew host asked its home before its link was open.");
        return made.link.ask(channel, args, signal);
      },
      secretRunsDir: folder.places.secretRuns,
      homeVersion: () => made.link?.homeVersion() ?? null,
      homeChanges: () => made.link?.homeChanges() ?? null,
      ...(shells ? { commands: shells.commands } : {}),
      now,
      log: options.log,
    });
    const link = await HostLink.open({
      folder,
      order: async (channel, args, folders) => {
        if (!made.crew) throw new Error("This crew host is still starting.");
        return made.crew.order(channel, args, folders);
      },
      letGo: async (task) => (await made.crew?.letGo(task)) ?? false,
      reached: () => host.reached(),
      log: options.log,
    });
    made.link = link;
    made.crew = new CrewHost(options, folder, tasks, host, link, shells);
    return made.crew;
  }

  /** Ends now: a running turn is cut, as when the app that held one in its own process quit. */
  stop(): Promise<void> {
    return this.end(false);
  }

  private async order(
    channel: string,
    args: unknown,
    folders: NamedFolders | undefined,
  ): Promise<unknown> {
    this.ordering += 1;
    try {
      const task = taskOf(args);
      const held = task === undefined || this.tasks.list().includes(task);
      if (channel === "inf:session:open") await this.takeUp(args, folders);
      else if (!held) throw new ConversationNotOpenError();
      const answer = await this.host.answer(channel, args);
      // What an earlier host left unsaid of a task taken just now goes on, once the app has this answer.
      if (!held) setImmediate(() => this.host.reached());
      return answer;
    } finally {
      this.ordering -= 1;
    }
  }

  /** The task is this host's before its conversation opens, in the folders the app made for it. */
  private async takeUp(args: unknown, folders: NamedFolders | undefined): Promise<void> {
    const [{ task }]: WorkOrderRequest<"inf:session:open"> =
      workOrders["inf:session:open"].request.parse(args);
    if (!folders) throw new Error("An open for a crew host names the folders it runs in.");
    await this.tasks.claim(task);
    this.tasks.name(task, folders);
  }

  private async letGo(task: string): Promise<boolean> {
    if (!this.tasks.list().includes(task)) return true;
    if (this.working(task) || !(await this.host.letGo(task))) return false;
    this.shells?.commands.close(task);
    await this.tasks.release(task);
    return true;
  }

  /** A turn, the client's own background work, or a job whose end the app has not answered. */
  private working(task: string): boolean {
    return this.host.working(task) || this.tasks.jobs(task).length > 0;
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
      this.shells?.close();
      for (const task of this.tasks.list()) await this.tasks.release(task);
      this.folder.close();
      this.hasEnded();
    })();
    return this.ending;
  }
}

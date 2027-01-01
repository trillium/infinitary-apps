import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { predatesBoot } from "../helper/lock";
import { HeldSessions, type HeldSessionsOptions } from "./fork_heldSessions";
import { HostClient } from "./fork_hostClient";
import {
  type HostBuild,
  type HostSeen,
  hostsDir,
  newHostId,
  sameBuild,
  seeHost,
  seeHosts,
} from "./fork_hostFolder";
import type { HostJobs } from "./fork_hostJob";
import { messageOf } from "./fork_hostWire";
import { takeRunNumber } from "./fork_runNumber";

/**
 * The crew hosts on this computer as the app keeps them
 * (docs/helper/fork_crew-host.md): each start takes the next run number and
 * greets every host that lives. New conversations open in the host of the app's
 * own build, started when there is none; an older build's host keeps the turns
 * it runs and gives up each conversation as it comes to rest, then ends by
 * itself. No host is ever stopped here. The app removes the job and folder of
 * one that is gone.
 */

/** How long a host may take to open its door, a crashed one's start again included (launchd waits 10 s). */
const START_MS = 30_000;
const LOOK_MS = 1_000;

export type CrewHostsOptions = Omit<HeldSessionsOptions, "hosts"> & {
  dataDir: string;
  build: HostBuild;
  jobs: HostJobs;
  /** A newer start of the app speaks to the hosts now, so this one orders nothing more. */
  superseded(run: number): void;
  startMs?: number;
};

type Followed = {
  readonly client: HostClient;
  /** Since when it is out of reach; undefined while it is in reach. */
  awaySince: number | undefined;
  /** Settles once it is greeted, or given up. */
  readonly greeted: Promise<void>;
  settle(): void;
};

export class CrewHosts {
  readonly sessions: HeldSessions;
  private readonly followed = new Map<string, Followed>();
  private starting: Promise<HostClient> | undefined;
  private looking: Promise<void> | undefined;
  private readonly timer: NodeJS.Timeout;
  private closed = false;
  private readonly startMs: number;

  private constructor(
    private readonly options: CrewHostsOptions,
    /** This start's number (`takeRunNumber`). */
    readonly run: number,
    seen: readonly HostSeen[],
  ) {
    this.startMs = options.startMs ?? START_MS;
    this.sessions = new HeldSessions({
      ...options,
      hosts: { get: (id) => this.followed.get(id)?.client, newest: () => this.newest() },
    });
    for (const host of seen) this.follow(host.id);
    this.timer = setInterval(() => void this.look(), LOOK_MS);
  }

  /** Called only by the process that holds the data folder's lock, which makes the run number its own. */
  static async start(options: CrewHostsOptions): Promise<CrewHosts> {
    const seen = await seeHosts(options.dataDir);
    const heard = seen.flatMap(({ note }) => (note ? [note.run] : []));
    return new CrewHosts(options, await takeRunNumber(options.dataDir, heard), seen);
  }

  /** Resolves once every host that was there as the app started is greeted, or found gone. */
  async greeted(): Promise<void> {
    await Promise.all([...this.followed.values()].map(({ greeted }) => greeted));
  }

  /** The hosts go on with everything they hold. */
  async close(): Promise<void> {
    this.closed = true;
    clearInterval(this.timer);
    for (const { client, settle } of this.followed.values()) {
      client.close();
      settle();
    }
    await this.sessions.close();
  }

  private newest(): Promise<HostClient> {
    this.starting ??= this.findOrStart().finally(() => {
      this.starting = undefined;
    });
    return this.starting;
  }

  private async findOrStart(): Promise<HostClient> {
    const { dataDir, jobs } = this.options;
    const followed = [...this.followed.keys()];
    const seen = await Promise.all(followed.map((each) => seeHost(dataDir, each)));
    let id = seen.find(
      (host) => this.ofOwnBuild(host) && host.note?.endedAt === undefined && !this.gone(host),
    )?.id;
    if (!id) {
      id = newHostId();
      const dir = join(hostsDir(dataDir), id);
      await mkdir(dir, { recursive: true, mode: 0o700 });
      try {
        await jobs.start(id, dir);
      } catch (error) {
        await jobs.forget(id, dir);
        throw error;
      }
      this.follow(id);
    }
    const host = this.followed.get(id);
    let late: NodeJS.Timeout | undefined;
    await Promise.race([
      host?.greeted,
      new Promise((resolve) => {
        late = setTimeout(resolve, this.startMs);
      }),
    ]);
    clearTimeout(late);
    if (!host?.client.inReach) throw new Error(`The crew host ${id} did not open its door.`);
    return host.client;
  }

  private ofOwnBuild({ note }: HostSeen): boolean {
    return note !== null && sameBuild(note.build, this.options.build);
  }

  private follow(id: string): void {
    const { dataDir, log } = this.options;
    let settle = () => {};
    const greeted = new Promise<void>((resolve) => {
      settle = resolve;
    });
    const client: HostClient = new HostClient({
      id,
      dir: join(hostsDir(dataDir), id),
      run: this.run,
      welcomed: async () => {
        followed.awaySince = undefined;
        try {
          await this.sessions.takeUp(client);
        } finally {
          settle();
        }
      },
      answer: (channel, args) => this.sessions.answer(channel, args),
      away: () => {
        followed.awaySince = performance.now();
      },
      refused: (heard) => {
        settle();
        this.options.superseded(heard);
      },
      log,
    });
    const followed: Followed = { client, awaySince: performance.now(), greeted, settle };
    this.followed.set(id, followed);
  }

  /**
   * Whether a host is gone for good: it ended by itself, this computer started
   * again since, or its process is not there and its job has not brought it
   * back in time.
   */
  private gone(host: HostSeen): boolean {
    if (host.pid !== null) return false;
    if (host.note?.endedAt !== undefined || predatesBoot(join(host.dir, "host.json"))) return true;
    const away = this.followed.get(host.id)?.awaySince;
    return away !== undefined && performance.now() - away > this.startMs;
  }

  private look(): Promise<void> {
    this.looking ??= this.lookNow()
      .catch((error: unknown) =>
        // i18n-exempt: a line of the log, which developers read
        this.options.log(`could not look after the crew hosts: ${messageOf(error)}`),
      )
      .finally(() => {
        this.looking = undefined;
      });
    return this.looking;
  }

  private async lookNow(): Promise<void> {
    for (const { client } of this.followed.values()) {
      const host = await seeHost(this.options.dataDir, client.id);
      if (this.gone(host)) await this.forget(client, host);
      else if (client.inReach && !this.ofOwnBuild(host)) await this.empty(client);
      if (this.closed) return;
    }
  }

  private async forget(client: HostClient, { id, dir }: HostSeen): Promise<void> {
    client.close();
    this.followed.get(id)?.settle();
    this.followed.delete(id);
    await this.options.jobs.forget(id, dir);
    await this.sessions.lost(id);
  }

  private async empty(client: HostClient): Promise<void> {
    for (const task of this.sessions.restingIn(client.id))
      if (await client.letGo(task)) this.sessions.letGone(task);
  }
}

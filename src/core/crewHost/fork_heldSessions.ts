import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { HERE } from "@shared/deviceNames";
import { invokeContract, type WorkInvokeChannel } from "@shared/ipc";
import {
  type PlacedRosterTask,
  type PlacedSpec,
  type WorkOrderChannel,
  type WorkOrderResponse,
  workOrders,
} from "@shared/work";
import { staySchema } from "@shared/workStay";
import { z } from "zod";
import { DeviceOutOfReachError } from "../connection/connection";
import { predatesBoot } from "../helper/lock";
import { type AppPaths, crewmatePlacedDir, crewmateSessionsDir } from "../paths";
import type { PlacedHost } from "../placed/crewMachines";
import { NotHeldHere } from "../placed/placedCallbacks";
import { PlacedLedger } from "../placed/placedLedger";
import { PlacedRequests } from "../placed/placedRequests";
import { PlacedSession } from "../placed/placedSession";
import { heldSession, loadPlaced, newDevice, type Placed } from "../placed/placedState";
import { RecordCopy } from "../placed/recordCopy";
import type { WorkDevices } from "../placed/workDevices";
import type { ControlProfile } from "../session/session";
import type { CrewmateToolDelegate } from "../session/tools";
import { writePlainly } from "../storage/fork_plainWrites";
import type { TaskService } from "../tasks/taskService";
import { AskLater, type HostClient } from "./fork_hostClient";
import type { NamedFolders } from "./fork_hostCrossing";
import { hostSideOf } from "./fork_hostedTasks";
import { messageOf } from "./fork_hostWire";

/**
 * The app's side of the conversations crew hosts hold
 * (docs/helper/fork_crew-host.md): what `PlacedSessions` is for another
 * computer's, with the same parts doing the work - `PlacedSession` for each
 * conversation, `PlacedRequests` answering each ask once, `PlacedLedger`
 * keeping both - over whichever host holds the task. What differs on one
 * computer is here:
 *
 * - The task's record names no computer. The transport's rules read one, so
 *   every task held here shows them `CREW_HOST`, and nothing else ever does.
 * - The host writes the conversation's record in the home's own folder, so
 *   nothing is copied (`KeptInPlace`).
 * - What is kept is written without waiting for the drive (`writePlainly`),
 *   and a conversation last written before this computer started begins a new
 *   stay, whose numbers say nothing of the one the power cut.
 */

/** The one computer every crew host stands for in the placed transport. */
const CREW_HOST = "crew-host";

/** What the app opens a task's conversation with. */
export type HeldOpening = {
  spec: PlacedSpec;
  folders: NamedFolders;
  callbacks?: CrewmateToolDelegate;
  controlProfile: ControlProfile;
};

/** What a task's row says to the transport, and where a resumed stream of its completions goes. */
export type HeldTasks = Pick<TaskService, "get" | "resumeObservations">;

export type HeldSessionsOptions = {
  paths: AppPaths;
  tasks: HeldTasks;
  opening(task: string): HeldOpening;
  hosts: {
    get(id: string): HostClient | undefined;
    /** The host the next conversation opens in, started when there is none. */
    newest(): Promise<HostClient>;
  };
  now(): number;
  log(line: string): void;
};

const keptStaySchema = z.object({ stay: staySchema.optional() });
const stayLineSchema = keptStaySchema.extend({ state: keptStaySchema.optional() });

/** No copy: the record the home reads is the one the host writes. */
class KeptInPlace extends RecordCopy {
  override growing(): boolean {
    return false;
  }
  override awaitsAnyResult(): boolean {
    return false;
  }
  override duringTurn(): void {}
  override async copy(): Promise<void> {}
  override async copyAgain(): Promise<void> {}
}

export class HeldSessions {
  /** The app's side of each conversation, as it keeps one held on another computer. */
  private readonly sides = new Map<string, Placed>();
  /** Which host holds each task, by the hosts' own rosters and what was opened since. */
  private readonly holders = new Map<string, string>();
  private readonly rows = new Map<string, PlacedRosterTask>();
  /** Where each conversation goes on from in another open, as its host last said. */
  private readonly resumes = new Map<string, string>();
  private readonly stays = new Map<string, number>();
  private readonly opening = new Map<string, Promise<PlacedSession>>();
  private readonly plain: (() => void)[] = [];
  private readonly requests: PlacedRequests;
  private closed = false;

  constructor(private readonly options: HeldSessionsOptions) {
    // Always there and read: which host is in reach is asked of that host's own link.
    const device = newDevice(CREW_HOST, options.now());
    device.roster = { tasksDir: "", tasks: this.rows, browsers: false, taskCommands: true };
    const host: PlacedHost = {
      adopt: async (task) => {
        await this.open(task);
      },
      caughtUp: () => {},
      settled: () => {},
      reopened: () => {},
      jobExit: (task, exit) =>
        options.log(
          // i18n-exempt: a line of the log, which developers read
          `${task}'s job ${exit.jobId} ended in a crew host, where no crewmate waits for it`,
        ),
    };
    this.requests = new PlacedRequests(
      {
        tasks: this.asPlaced(),
        devices: { inReach: () => true } as Partial<WorkDevices> as WorkDevices,
        now: options.now,
      },
      {
        callbackReach: {
          paths: options.paths,
          host: () => host,
          browsers: () => undefined,
          takesSharedCards: () => true,
          takesCheckDeclarations: () => true,
          asksRunWatch: () => true,
        },
        host: () => host,
        log: options.log,
        load: (task) => this.load(task),
        device: () => device,
        nameOf: () => HERE.this,
        release: () => {},
        settleSaid: async () => false,
        reopenIfOwed: () => {},
        recount: async () => {},
        numbersStays: () => true,
      },
    );
  }

  /** The task's conversation: the one held here, else opened in its host, or in the newest one. */
  open(task: string): Promise<PlacedSession> {
    const held = this.stays.has(task) ? heldSession(this.load(task)) : undefined;
    if (held) return Promise.resolve(held);
    const under = this.opening.get(task);
    if (under) return under;
    const opening = this.openNow(task).finally(() => this.opening.delete(task));
    this.opening.set(task, opening);
    return opening;
  }

  /** The tasks `host` holds that no turn runs for, as far as this side knows. */
  restingIn(host: string): string[] {
    return [...this.holders].flatMap(([task, id]) =>
      id === host && !this.opening.has(task) && !this.working(task) ? [task] : [],
    );
  }

  /**
   * An older host let the task go: its session here ends, and its next one
   * opens in the newest host from where the conversation stands.
   */
  letGone(task: string): void {
    this.holders.delete(task);
    heldSession(this.load(task))?.dispose();
  }

  /**
   * A host is in reach: takes up what it holds before it is answered anything.
   * A conversation this app followed goes on, one the host lost in a crash
   * opens there again, and a turn no session here follows is adopted.
   */
  async takeUp(host: HostClient): Promise<void> {
    const roster = workOrders["inf:session:roster"].response.parse(
      await host.order("inf:session:roster", []),
    );
    for (const [task, id] of this.holders) if (id === host.id) this.holders.delete(task);
    for (const row of roster.tasks) {
      await this.readStay(row.task);
      this.holders.set(row.task, host.id);
      this.rows.set(row.task, row);
      this.keepResume(row.task, row.state?.resume);
      startFrom(this.load(row.task), row.kept ?? 0);
    }
    await this.carryOn(
      roster.tasks.map((row) => row.task),
      (task) => this.rows.get(task)?.open === true,
    );
  }

  /** The host is gone for good: what it held opens in the newest one, which ends the turns it cut. */
  async lost(host: string): Promise<void> {
    const tasks = [...this.holders].flatMap(([task, id]) => (id === host ? [task] : []));
    for (const task of tasks) this.holders.delete(task);
    await this.carryOn(tasks, () => false);
  }

  /** Answers one work request of a host, as the home answers a paired computer's. */
  async answer(channel: string, args: unknown): Promise<unknown> {
    // i18n-exempt: words between the app and its crew host, which no person reads
    if (this.closed) throw new AskLater("The app is stopping.");
    const contract = invokeContract[channel as WorkInvokeChannel];
    if (!contract || !channel.startsWith("inf:work:"))
      throw new Error(`${channel} is not a request a crew host may ask.`);
    const [request] = contract.request.parse(args) as [never];
    const { task } = request as { task?: unknown };
    if (typeof task === "string") await this.readStay(task);
    try {
      return await this.requests.answer(CREW_HOST, channel as WorkInvokeChannel, request);
    } catch (error) {
      if (error instanceof NotHeldHere) throw new AskLater(error.message);
      throw error;
    }
  }

  /** The app stops: every conversation and its turn go on in its host. Resolves once what was answered is kept. */
  async close(): Promise<void> {
    this.closed = true;
    await Promise.all([...this.sides.values()].map((side) => side.ledger.written()));
    for (const stop of this.plain.splice(0)) stop();
  }

  private async carryOn(tasks: readonly string[], open: (task: string) => boolean): Promise<void> {
    await Promise.all(
      tasks.map(async (task) => {
        const side = this.load(task);
        const session = heldSession(side);
        const row = this.rows.get(task);
        try {
          if (session && open(task) && row) session.adopt(row, row.seq >= side.through);
          else if (session) session.reopened((await this.askOpen(task)).state);
          else if (row && unfinished(row)) await this.open(task);
          session?.reached();
        } catch (error) {
          // i18n-exempt: a line of the log, which developers read
          this.options.log(`could not take up ${task}'s conversation: ${messageOf(error)}`);
        }
      }),
    );
  }

  private async openNow(task: string): Promise<PlacedSession> {
    await this.readStay(task);
    const side = this.load(task);
    await side.ledgerRead;
    const { state, asked } = await this.askOpen(task);
    const session: PlacedSession = new PlacedSession(
      {
        task,
        backend: state.backend,
        recordDir: crewmateSessionsDir(this.options.paths, task),
        callbacks: asked.callbacks,
        order: (channel, args) => this.order(task, channel, args),
        inReach: () => this.holderOf(task)?.inReach === true,
        takesIdleLetGo: () => true,
        takesFirstSteer: () => true,
        takesBackgroundCommands: () => true,
        copy: () => side.record.copy(),
        // i18n-exempt: words of a scripted conversation alone, which no person reads
        interrupted: () => "The crew host ended before this turn finished.",
        // i18n-exempt: as above
        unheard: () => "The crew host no longer runs this turn, and its end never arrived.",
        released: (released) => {
          this.keepResume(task, released.resumeToken());
          if (side.session === released) side.session = undefined;
        },
      },
      asked.controlProfile,
      state,
    );
    side.session = session;
    // The turn the host runs for it, from the roster that found it, unless events since ended it.
    const row = this.rows.get(task);
    if (row?.state?.sessionId === state.sessionId) {
      const { running, ...rest } = row;
      const current = row.seq >= side.through;
      const runs = running && (current || state.streaming);
      session.adopt({ ...rest, state, ...(runs ? { running } : {}) }, current);
    }
    return session;
  }

  private async askOpen(task: string) {
    const asked = this.options.opening(task);
    const resume = this.resumes.get(task);
    const spec = { ...asked.spec, ...(resume ? { resume } : {}) };
    const order = { orderId: `open:${task}:${randomUUID()}`, task, stay: this.stayOf(task), spec };
    const askOf = (host: HostClient) => host.order("inf:session:open", [order], asked.folders);
    let host = this.holderOf(task) ?? (await this.options.hosts.newest());
    const raw = await askOf(host).catch(async (error: unknown) => {
      if (!(error instanceof DeviceOutOfReachError) || this.holders.has(task)) throw error;
      // It held nothing and ended as it was asked: the newest host is another one now.
      host = await this.options.hosts.newest();
      return askOf(host);
    });
    const answer = workOrders["inf:session:open"].response.parse(raw);
    if (!answer.state) throw new Error(`The crew host opened no conversation for ${task}.`);
    this.holders.set(task, host.id);
    this.keepResume(task, answer.state.resume);
    return { state: answer.state, asked };
  }

  private async order<C extends WorkOrderChannel>(
    task: string,
    channel: C,
    args: unknown,
  ): Promise<WorkOrderResponse<C>> {
    const host = this.holderOf(task);
    if (!host) throw new DeviceOutOfReachError("No crew host holds that conversation now.");
    const [fields] = args as [object];
    return (await host.order(channel, [
      { ...fields, stay: this.stayOf(task) },
    ])) as WorkOrderResponse<C>;
  }

  private holderOf(task: string): HostClient | undefined {
    const id = this.holders.get(task);
    return id === undefined ? undefined : this.options.hosts.get(id);
  }

  private working(task: string): boolean {
    return heldSession(this.load(task))?.isStreaming() === true;
  }

  private keepResume(task: string, resume: string | undefined): void {
    if (resume) this.resumes.set(task, resume);
  }

  private load(task: string): Placed {
    const known = this.sides.get(task);
    const { paths, now, log } = this.options;
    const devices = { inReach: () => true } as Partial<WorkDevices> as WorkDevices;
    if (!known) this.plain.push(writePlainly(crewmatePlacedDir(paths, task)));
    const side = loadPlaced(
      this.sides,
      task,
      CREW_HOST,
      { paths, now, devices },
      log,
      this.stayOf(task),
    );
    if (side !== known) {
      const dir = crewmateSessionsDir(paths, task);
      const copied = { task, deviceId: CREW_HOST, devices, now, log };
      const never = { following: () => false, callOpen: () => false };
      Object.assign(side, { record: new KeptInPlace({ ...copied, ...never }, dir) });
    }
    return side;
  }

  /**
   * The stay both sides count, chosen once per start of the app. What either
   * wrote last before this computer started may have been lost with the power,
   * so its numbers are never gone on from: the next stay begins past both.
   */
  private async readStay(task: string): Promise<void> {
    if (this.stays.has(task)) return;
    const { paths } = this.options;
    const kept = new PlacedLedger(crewmatePlacedDir(paths, task)).stay();
    const side = hostSideOf(paths.crewmatesDir, task);
    const stay = predatesBoot(join(side, "state.json"))
      ? Math.max(kept, await hostStay(side)) + 1
      : kept;
    if (!this.stays.has(task)) this.stays.set(task, stay);
  }

  private stayOf(task: string): number {
    const stay = this.stays.get(task);
    if (stay === undefined) throw new Error(`The stay of ${task} was not read yet.`);
    return stay;
  }

  /** The record's rows as the transport reads them: each held task on `CREW_HOST`, at its stay. */
  private asPlaced(): TaskService {
    const { tasks } = this.options;
    const read: HeldTasks & { placement: Pick<TaskService["placement"], "stayOf"> } = {
      get: (task) => {
        const record = tasks.get(task);
        return record && { ...record, deviceId: CREW_HOST };
      },
      resumeObservations: (task, stream, sequence) =>
        tasks.resumeObservations(task, stream, sequence),
      placement: { stayOf: (task) => ({ stay: this.stayOf(task), on: CREW_HOST }) },
    };
    // The three reads `PlacedRequests` makes of it; it writes nothing through the service.
    return read as Partial<TaskService> as TaskService;
  }
}

/**
 * The latest stay the host's files name. A rewrite of the outbox starts with
 * the state it was made at (`OutboxWriter`), which a power cut can leave there
 * while `state.json` comes back older or empty.
 */
async function hostStay(side: string): Promise<number> {
  const stays = ["state.json", "outbox.jsonl"].map(async (name) => {
    try {
      const [line = ""] = (await readFile(join(side, name), "utf8")).split("\n", 1);
      const { stay, state } = stayLineSchema.parse(JSON.parse(line));
      return stay ?? state?.stay ?? 1;
    } catch {
      return 1;
    }
  });
  return Math.max(...(await Promise.all(stays)));
}

/**
 * Where a start of the app goes on in a conversation its host kept running:
 * after what the host let go of, which never comes again. The batch the host
 * sends first may be a later one, which an earlier start never answered: the
 * place is the host's own word, so that batch reads as a gap and the host goes
 * back to the first event this start is owed.
 */
function startFrom(side: Placed, kept: number): void {
  if (side.placeFrom !== "disk") return;
  side.through = Math.max(side.through, kept);
  side.kept = Math.max(side.kept, kept);
  side.placeFrom = "events";
}

/** A turn runs for it there, or it said something the app has not kept. */
const unfinished = (row: PlacedRosterTask): boolean =>
  row.running !== undefined || row.state?.streaming === true || row.seq > (row.kept ?? 0);

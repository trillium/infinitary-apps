import { readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { HERE } from "@shared/deviceNames";
import {
  type InvokeRequest,
  invokeContract,
  PROTOCOL_VERSION,
  type WorkInvokeChannel,
} from "@shared/ipc";
import { type PlacedRosterTask, workOrders } from "@shared/work";
import { staySchema } from "@shared/workStay";
import { z } from "zod";
import { DeviceOutOfReachError } from "../connection/connection";
import { CONTRACT_CHANGES } from "../connection/contractChanges";
import { predatesBoot } from "../helper/lock";
import { crewmateResume } from "../orchestrator/crewSession";
import { type AppPaths, crewmatePlacedDir } from "../paths";
import { PI_CONTROL_PROFILE } from "../pi/controlProfile";
import type { AnsweredWait, PlacedHost } from "../placed/crewMachines";
import { NotHeldHere } from "../placed/placedCallbacks";
import type { PlacedCopies } from "../placed/placedCopies";
import { PlacedLedger } from "../placed/placedLedger";
import { PlacedOpens } from "../placed/placedOpens";
import { PlacedRequests } from "../placed/placedRequests";
import type { PlacedSession } from "../placed/placedSession";
import type { OpenTakes } from "../placed/placedSpecs";
import { heldSession, loadPlaced, newDevice, type Placed } from "../placed/placedState";
import { RecordCopy } from "../placed/recordCopy";
import type { WorkDevices } from "../placed/workDevices";
import {
  type ControlProfile,
  LOCAL_MACHINE_ID,
  type ModelSession,
  type SafeStopOutcome,
  type SessionResume,
  type SessionSpec,
} from "../session/session";
import { writePlainly } from "../storage/fork_plainWrites";
import type { TaskService } from "../tasks/taskService";
import { AskLater, type HostClient } from "./fork_hostClient";
import type { NamedToHost } from "./fork_hostCrossing";
import { CREW_HOST } from "./fork_hostedCrew";
import { hostSideOf } from "./fork_hostedTasks";
import { messageOf } from "./fork_hostWire";

/**
 * The app's side of the conversations crew hosts hold
 * (docs/helper/fork_crew-host.md): what `PlacedSessions` is for another
 * computer's, with the same parts doing the work - `PlacedOpens` opening each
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

/** What a task's row says to the transport, and where a resumed stream of its completions goes. */
export type HeldTasks = Pick<TaskService, "get" | "resumeObservations">;

export type HeldSessionsOptions = {
  paths: AppPaths;
  tasks: HeldTasks;
  /** The crew's side; its `adopt` opens the task's conversation through `open` when a host asks first. */
  crew(): PlacedHost | undefined;
  /** What the app names beside the spec as a conversation opens (`NamedToHost`). */
  named(spec: SessionSpec): NamedToHost;
  hosts: {
    get(id: string): HostClient | undefined;
    /** The host the next conversation opens in, started when there is none. */
    newest(): Promise<HostClient>;
  };
  /** Answers an ask only a crew host makes (`fork_hostAsks.ts`); undefined for every other. */
  answerOwn?(
    side: HeldSide,
    channel: string,
    request: Record<string, unknown>,
  ): Promise<unknown> | undefined;
  browsers?: ConstructorParameters<typeof PlacedRequests>[0]["browsers"];
  now(): number;
  log(line: string): void;
};

/** One held task, as the asks of its host alone read it. */
export type HeldSide = {
  readonly task: string;
  readonly ledger: PlacedLedger;
  /** The newest event taken here. */
  through(): number;
  /** Its conversation, opened in the app first when nothing here holds it. */
  live(): Promise<PlacedSession>;
};

const keptStaySchema = z.object({ stay: staySchema.optional() });
const stayLineSchema = keptStaySchema.extend({ state: keptStaySchema.optional() });

/** A host and the app are this one build or the one before it, which the same contract serves. */
const EVERYTHING: OpenTakes = {
  takesStops: () => true,
  takesKeeps: () => true,
  takesIntegrations: () => true,
  takesFiles: () => true,
  takesClientCopy: () => true,
  takesSecrets: () => true,
  takesSecretUses: () => true,
  takesSecretAsks: () => true,
  takesSecretBrings: () => true,
  listsChange: () => true,
};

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
  /** Tasks whose host was greeted: how many events it had counted, until every one is taken here. */
  private readonly behind = new Map<string, number>();
  /** Each host's link whose list of conversations was read: until then, whether a turn runs there is unknown. */
  private readonly read = new Map<string, number>();
  private readonly stays = new Map<string, number>();
  /**
   * Tasks whose next open begins a new stay: one whose host was gone for good
   * as the app started, whose count ended with it, and one closed since.
   */
  private readonly cut = new Set<string>();
  private readonly named = new Map<string, NamedToHost>();
  /** Tasks whose conversation this start of the app followed: one with no session here now was let go of. */
  private readonly followed = new Set<string>();
  /** Opens under way, which no let-go overlaps, and let-goes under way, which each open waits for. */
  private readonly opening = new Set<string>();
  private readonly leaving = new Map<string, Promise<boolean>>();
  /** What `refuse` said of a task whose stay was not read yet, kept as its next open reads it. */
  private readonly refusals = new Map<string, boolean>();
  private readonly plain: (() => void)[] = [];
  private readonly requests: PlacedRequests;
  private readonly device = newDevice(CREW_HOST, 0);
  private closed = false;

  constructor(private readonly options: HeldSessionsOptions) {
    // Always there and read: which host is in reach is asked of that host's own link.
    this.device.roster = { tasksDir: "", tasks: this.rows, browsers: true, taskCommands: true };
    const host = () => this.crew();
    this.requests = new PlacedRequests(
      {
        tasks: this.asPlaced(),
        devices: { inReach: () => true } as Partial<WorkDevices> as WorkDevices,
        now: options.now,
        ...(options.browsers ? { browsers: options.browsers } : {}),
      },
      {
        callbackReach: {
          paths: options.paths,
          host,
          browsers: () => options.browsers?.(),
          takesSharedCards: () => true,
          takesCheckDeclarations: () => true,
          asksRunWatch: () => true,
        },
        host,
        log: options.log,
        load: (task) => this.load(task),
        device: () => this.device,
        nameOf: () => HERE.this,
        release: () => this.release(),
        settleSaid: (side) => this.settleSaid(side),
        reopenIfOwed: (side) => this.reopenIfOwed(side),
        recount: async () => {},
        numbersStays: () => true,
      },
    );
  }

  /** Before any host is greeted: what each task's folder says holds it, and which of those hosts are gone for good. */
  recall(found: readonly { task: string; host: string; gone: boolean }[]): void {
    for (const { task, host, gone } of found)
      if (gone) this.cut.add(task);
      else this.holders.set(task, host);
  }

  holds(task: string): boolean {
    return this.holders.has(task);
  }

  held(): string[] {
    return [...this.holders.keys()];
  }

  ready(task: string): boolean {
    const host = this.holderOf(task);
    if (!host?.inReach || this.read.get(host.id) !== host.link) return false;
    const side = this.sides.get(task);
    return !this.behind.has(task) && !side?.adopting && !side?.ledgerRead;
  }

  /** The conversation the app opens for the task, in the host that holds it or in the newest one. */
  async open(spec: SessionSpec, controlProfile: ControlProfile): Promise<ModelSession> {
    const task = spec.owner;
    while (this.leaving.has(task)) await this.leaving.get(task)?.catch(() => false);
    this.opening.add(task);
    try {
      return await this.openNow(spec, controlProfile);
    } finally {
      this.opening.delete(task);
    }
  }

  private async openNow(spec: SessionSpec, controlProfile: ControlProfile): Promise<ModelSession> {
    const task = spec.owner;
    await this.readStay(task);
    const refused = this.refusals.get(task);
    if (refused !== undefined) this.load(task).ledger.keepRefused(refused);
    this.refusals.delete(task);
    this.named.set(task, this.options.named(spec));
    const session = await this.opens(task).open(CREW_HOST, "claude", controlProfile, {
      ...spec,
      machine: CREW_HOST,
    });
    this.cut.delete(task);
    this.followed.add(task);
    // Not one of the orders another computer takes: the app's own stop at a cost limit.
    const stopSafely = async (): Promise<SafeStopOutcome> => {
      const host = this.holderOf(task);
      if (host?.inReach) await host.stopSafely(task);
      else await session.abort();
      return "stopped";
    };
    return Object.assign(session, { stopSafely });
  }

  /** The tasks `host` holds that no turn runs for, as far as this side knows. */
  restingIn(host: string): string[] {
    return [...this.holders].flatMap(([task, id]) =>
      id === host && !this.sides.get(task)?.asking && !this.working(task) ? [task] : [],
    );
  }

  /**
   * Has the task's host let its conversation go, and removes what both sides
   * kept of it beside its record. False while a session here holds it, which
   * would take words its host gave up, while it works and while its host has
   * more to tell.
   */
  async leave(task: string): Promise<boolean> {
    const side = this.sides.get(task);
    const here = side && (heldSession(side) || side.asking || side.adopting);
    if (here || this.opening.has(task) || this.leaving.has(task)) return false;
    const leaving = this.leaveNow(task);
    this.leaving.set(task, leaving);
    try {
      return await leaving;
    } finally {
      this.leaving.delete(task);
    }
  }

  private async leaveNow(task: string): Promise<boolean> {
    if (this.holds(task)) {
      const host = this.holderOf(task);
      const through = this.sides.get(task)?.through ?? 0;
      if (!host?.inReach || !(await host.letGo(task, through))) return false;
      this.letGone(task);
    }
    if (this.options.tasks.get(task)?.deviceId == null) await this.forgetSaid(task);
    return true;
  }

  /** The task is no host's now: its session here ends, and its next one opens in the newest host. */
  private letGone(task: string): void {
    this.holders.delete(task);
    this.followed.delete(task);
    this.behind.delete(task);
    this.rows.delete(task);
    const side = this.sides.get(task);
    if (side) heldSession(side)?.dispose();
  }

  /**
   * A host is in reach: takes up what it holds before it is answered anything.
   * A conversation this app followed goes on, one the host lost in a crash
   * opens there again, and a turn no session here follows is adopted.
   */
  async takeUp(host: HostClient): Promise<void> {
    const { link } = host;
    const rows = await this.rosterOf(host);
    for (const [task, id] of this.holders)
      if (id === host.id && !rows.some((row) => row.task === task)) this.letGone(task);
    for (const row of rows) {
      await this.readStay(row.task);
      this.holders.set(row.task, host.id);
      this.rows.set(row.task, row);
      const side = this.load(row.task);
      startFrom(side, row.kept ?? 0);
      side.released = false;
      this.behind.set(row.task, row.seq);
    }
    this.read.set(host.id, link);
    await this.carryOn(
      rows.map((row) => row.task),
      (task) => this.rows.get(task)?.open === true,
    );
    this.release();
  }

  /** The host is gone for good: what it held opens in the newest one, which ends the turns it cut. */
  async lost(host: string): Promise<void> {
    const tasks = [...this.holders].flatMap(([task, id]) => (id === host ? [task] : []));
    const open = tasks.filter((task) => {
      const side = this.sides.get(task);
      // One never greeted since this start may have been in a turn, which its next host ends as cut.
      return !this.rows.has(task) || (side && heldSession(side)) || unfinished(this.rows.get(task));
    });
    for (const task of tasks) if (!open.includes(task)) this.letGone(task);
    for (const task of open) this.holders.delete(task);
    await this.carryOn(open, () => false);
    // One that opened nowhere is this process's to recover, as any conversation it cut short.
    for (const task of open) if (!this.holders.has(task)) this.letGone(task);
    this.release();
  }

  /** Answers one work request of a host, as the home answers a paired computer's. */
  async answer(channel: string, args: unknown): Promise<unknown> {
    // i18n-exempt: words between the app and its crew host, which no person reads
    if (this.closed) throw new AskLater("The app is stopping.");
    try {
      const own = await this.answerOwn(channel, args);
      if (own) return own.value;
      const contract = invokeContract[channel as WorkInvokeChannel];
      if (!contract || !channel.startsWith("inf:work:"))
        throw new Error(`${channel} is not a request a crew host may ask.`);
      const [request] = contract.request.parse(args) as [never];
      const { task } = request as { task?: unknown };
      if (typeof task === "string") await this.readStay(task);
      const unheard = channel === "inf:work:events" && (await this.takeUnheard(request));
      if (unheard) return unheard;
      return await this.requests.answer(CREW_HOST, channel as WorkInvokeChannel, request);
    } catch (error) {
      if (error instanceof NotHeldHere) throw new AskLater(error.message);
      // What failed because this process is ending is asked again of the next one.
      if (this.closed) throw new AskLater(messageOf(error));
      throw error;
    }
  }

  /**
   * A client the crew let go of says last that its background work went with
   * it, which the crew settled as it let go. Nobody in the app hears that of
   * a conversation in its own process, and opening this one to hear it would
   * bring back what was let go of, such as one on an account it may not use.
   */
  private async takeUnheard({
    task,
    events,
  }: InvokeRequest<"inf:work:events">[0]): Promise<{ through: number; kept: number } | undefined> {
    if (!this.followed.has(task)) return undefined;
    const side = this.load(task);
    await side.chain;
    if (
      heldSession(side) ||
      side.asking ||
      side.adopting ||
      events[0]?.seq !== side.through + 1 ||
      !events.every(({ event }) => event.type === "background_work_changed")
    )
      return undefined;
    side.through += events.length;
    return { through: side.through, kept: side.kept };
  }

  /** The host that holds the task, by its id. */
  holderName(task: string): string | undefined {
    return this.holders.get(task);
  }

  /** Whether this start of the app is ending. */
  get ending(): boolean {
    return this.closed;
  }

  /** The app ends from here on: an answer that fails now is the next start's to give. */
  stopping(): void {
    this.closed = true;
  }

  /** Whether the task's turn still runs, by its host's own answer. */
  async confirm(task: string): Promise<boolean> {
    const host = this.holderOf(task);
    const side = this.sides.get(task);
    if (!host?.inReach || !side) return false;
    const row = (await this.rosterOf(host)).find((each) => each.task === task);
    if (!row) return false;
    side.said = { seq: row.seq, working: working(row) };
    return this.settleSaid(side);
  }

  async answerReads(task: string): Promise<AnsweredWait[]> {
    const host = this.holderOf(task);
    if (!host?.inReach) return [];
    const asked = { task, through: this.load(task).through };
    return workOrders["inf:session:answer-reads"].response.parse(
      await host.order("inf:session:answer-reads", [asked]),
    ).answered;
  }

  refused(task: string): boolean {
    return this.holds(task) && this.load(task).ledger.refused();
  }

  refuse(task: string, refused: boolean): void {
    if (this.stays.has(task)) this.load(task).ledger.keepRefused(refused);
    else this.refusals.set(task, refused);
  }

  /** Where the task's conversation goes on from in another open, as its host last said. */
  resumeOf(task: string): SessionResume | undefined {
    return crewmateResume(this.rows.get(task)?.state?.resume, "claude");
  }

  /** Has every live conversation write its client's record down now (`mirrorBeforeLogout`). */
  async refreshRecords(): Promise<void> {
    await Promise.all(
      this.held().map((task) =>
        this.orderOf(task, "inf:session:copy", [{ task, refresh: true, from: [] }]).catch(
          () => undefined,
        ),
      ),
    );
  }

  /** Closes a finished task's conversation for good in its host. */
  async closeTask(task: string): Promise<void> {
    await this.readStay(task);
    await this.orderOf(task, "inf:session:close", [
      { orderId: `close:${task}:${this.stayOf(task)}`, task },
    ]);
    // A conversation closed for good opens no more in this stay: one of the task reopened begins the next.
    this.cut.add(task);
    this.stays.delete(task);
  }

  /**
   * Removes what both sides kept of a conversation no host holds now, whose
   * words its own files alone may keep (`LIVE_PLACES`). The next one begins
   * the next stay.
   */
  private async forgetSaid(task: string): Promise<void> {
    await this.readStay(task);
    await this.sides.get(task)?.ledger.written();
    if (this.holds(task)) return;
    const { paths } = this.options;
    this.sides.delete(task);
    this.cut.delete(task);
    this.stays.set(task, this.stayOf(task) + 1);
    for (const dir of [hostSideOf(paths.crewmatesDir, task), crewmatePlacedDir(paths, task)])
      await rm(dir, { recursive: true, force: true });
  }

  /** The app stops: every conversation and its turn go on in its host. Resolves once what was answered is kept. */
  async close(): Promise<void> {
    this.closed = true;
    await Promise.all([...this.sides.values()].map((side) => side.ledger.written()));
    for (const stop of this.plain.splice(0)) stop();
  }

  private crew(): PlacedHost | undefined {
    const crew = this.options.crew();
    if (!crew) return undefined;
    return {
      ...crew,
      // The task is this computer's: its models and accounts are the home's own.
      reopenModel: (task, _machine, attach) => crew.reopenModel?.(task, LOCAL_MACHINE_ID, attach),
      modelKept: (task, _machine) =>
        crew.modelKept?.(task, LOCAL_MACHINE_ID) ?? Promise.resolve(true),
    };
  }

  private async carryOn(tasks: readonly string[], open: (task: string) => boolean): Promise<void> {
    await Promise.all(
      tasks.map(async (task) => {
        await this.readStay(task);
        const side = this.load(task);
        const session = heldSession(side);
        const row = this.rows.get(task);
        try {
          if (row?.closed) return;
          if (session && open(task) && row) {
            side.said = { seq: row.seq, working: working(row) };
            session.adopt(row, row.seq >= side.through);
            await this.settleSaid(side);
          } else if (session) {
            this.requests.secretUsesGone(task, CREW_HOST);
            await this.opens(task).reopen(side, session, CREW_HOST);
          } else if (!row || unfinished(row)) await this.requests.live(side);
          session?.reached();
        } catch (error) {
          // i18n-exempt: a line of the log, which developers read
          this.options.log(`could not take up ${task}'s conversation: ${messageOf(error)}`);
        }
      }),
    );
  }

  /** Lets each task whose every event is taken go on, its waiting words first. */
  private release(): void {
    const caught = [...this.behind].flatMap(([task, seq]) => {
      const side = this.load(task);
      return side.through >= seq && !side.adopting && !side.ledgerRead ? [task] : [];
    });
    for (const task of caught) {
      this.behind.delete(task);
      this.load(task).released = true;
    }
    if (caught.length > 0) this.options.crew()?.caughtUp(caught);
  }

  /** As `PlacedSessions` settles a computer's answer, once the home took every event it had counted. */
  private async settleSaid(side: Placed): Promise<boolean> {
    const { said } = side;
    if (!said || side.through < said.seq) return false;
    side.said = undefined;
    if (said.working || side.through > said.seq) return false;
    const session = heldSession(side);
    if (!session) return false;
    const following = session.isStreaming();
    if (following) await session.endedThere();
    this.reopenIfOwed(side);
    return following && !session.isStreaming();
  }

  private reopenIfOwed(side: Placed): void {
    const session = heldSession(side);
    if (!side.reopenOwed || !session || session.isStreaming()) return;
    side.reopenOwed = false;
    void this.opens(side.task).reopen(side, session, CREW_HOST, { owed: true });
  }

  /** One per task, since which host is in reach is that task's own question. */
  private opens(task: string): PlacedOpens {
    const devices: Partial<WorkDevices> = {
      inReach: () => !this.holders.has(task) || this.holderOf(task)?.inReach === true,
      version: () => ({
        takesWork: true,
        contract: PROTOCOL_VERSION,
        changes: [...CONTRACT_CHANGES.names],
      }),
      takesCurrentWork: () => true,
      ask: (_device: string, channel: string, args: unknown) => this.orderOf(task, channel, args),
    };
    return new PlacedOpens(
      {
        tasks: this.asPlaced(),
        devices: devices as WorkDevices,
        profiles: { pi: PI_CONTROL_PROFILE },
        now: this.options.now,
      },
      {
        host: () => this.crew(),
        log: this.options.log,
        load: () => this.load(task),
        device: () => this.device,
        nameOf: () => HERE.this,
        listsChange: () => true,
        refuseHeld: (_task, refused) => this.load(task).ledger.keepRefused(refused),
        takes: EVERYTHING,
        personal: undefined,
        // Its working copy is the home's own, whose project it already is.
        copies: {
          followProject: async (_device, _task, from) => from,
        } as Partial<PlacedCopies> as PlacedCopies,
      },
    );
  }

  private async orderOf(task: string, channel: string, args: unknown): Promise<unknown> {
    const [fields] = args as [object];
    const asked = [{ ...fields, stay: this.stayOf(task) }];
    if (channel === "inf:session:open") return this.askOpen(task, asked);
    const host = this.holderOf(task);
    if (!host) throw new DeviceOutOfReachError("No crew host holds that conversation now.");
    return host.order(channel, asked);
  }

  private async askOpen(task: string, args: unknown): Promise<unknown> {
    const named = this.named.get(task);
    const ask = (host: HostClient) => host.order("inf:session:open", args, named);
    let host = this.holderOf(task) ?? (await this.options.hosts.newest());
    const answer = await ask(host).catch(async (error: unknown) => {
      if (!(error instanceof DeviceOutOfReachError) || this.holders.has(task)) throw error;
      // It held nothing and ended as it was asked: the newest host is another one now.
      host = await this.options.hosts.newest();
      return ask(host);
    });
    if ((answer as { state?: unknown }).state) this.holders.set(task, host.id);
    return answer;
  }

  private async rosterOf(host: HostClient): Promise<PlacedRosterTask[]> {
    return workOrders["inf:session:roster"].response.parse(
      await host.order("inf:session:roster", []),
    ).tasks;
  }

  private async answerOwn(channel: string, args: unknown): Promise<{ value: unknown } | undefined> {
    const [request] = Array.isArray(args) ? (args as [Record<string, unknown>?]) : [];
    if (!request || !this.options.answerOwn) return undefined;
    const task = String(request.task ?? "");
    const side: HeldSide = {
      task,
      get ledger() {
        return load().ledger;
      },
      through: () => load().through,
      live: async () => {
        await this.readStay(task);
        return this.requests.live(load());
      },
    };
    const load = () => this.load(task);
    if (task) await this.readStay(task);
    const answering = this.options.answerOwn(side, channel, request);
    return answering && { value: await answering };
  }

  private holderOf(task: string): HostClient | undefined {
    const id = this.holders.get(task);
    return id === undefined ? undefined : this.options.hosts.get(id);
  }

  private working(task: string): boolean {
    const side = this.sides.get(task);
    return side !== undefined && heldSession(side)?.isStreaming() === true;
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
      const copied = { task, deviceId: CREW_HOST, devices, now, log };
      const never = { following: () => false, callOpen: () => false };
      Object.assign(side, { record: new KeptInPlace({ ...copied, ...never }, side.record.dir) });
      void side.ledgerRead?.then(() => this.release());
    }
    return side;
  }

  /**
   * The stay both sides count, chosen once per start of the app. What either
   * wrote last before this computer started may have been lost with the power,
   * so its numbers are never gone on from: the next stay begins past both. So
   * does one whose host was gone as the app started, whose turn this start
   * recovers as its own.
   */
  private async readStay(task: string): Promise<void> {
    if (this.stays.has(task)) return;
    const { paths } = this.options;
    const kept = new PlacedLedger(crewmatePlacedDir(paths, task)).stay();
    const side = hostSideOf(paths.crewmatesDir, task);
    const stay =
      this.cut.has(task) || predatesBoot(join(side, "state.json"))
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
        // A record that moved to another computer is no longer a host's.
        return record && !record.deviceId ? { ...record, deviceId: CREW_HOST } : record;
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

const working = (row: PlacedRosterTask): boolean =>
  row.running !== undefined || row.state?.streaming === true;

/** A turn runs for it there, or it said something the app has not kept. */
const unfinished = (row: PlacedRosterTask | undefined): boolean =>
  row !== undefined && (working(row) || row.seq > (row.kept ?? 0));

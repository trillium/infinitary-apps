import { mkdir, readdir } from "node:fs/promises";
import { join } from "node:path";
import { type PlacedEvent, type PlacedSpec, placedTaskIdSchema } from "@shared/work";
import { type OutboxTransportFactory, outboxThread } from "../helper/outboxWriter";
import { PlacedTasks } from "../helper/placedTasks";
import { KeyedTurns } from "../keyedTurns";
import { COMMAND_OUTPUT_DIR_NAME } from "../tasks/keptFilesStore";
import type { NamedToHost } from "./fork_hostCrossing";
import { ifMissing, seeHost } from "./fork_hostFolder";
import {
  claimTask,
  holderLives,
  readHolder,
  type TaskHolder,
  unclaimTask,
} from "./fork_taskHolder";

/**
 * The tasks a crew host holds, in the home's own task folders
 * (docs/helper/fork_crew-host.md): `PlacedTasks` over `crewmates/<task>/`, with
 * what a work computer keeps beside its conversation in that folder's `host/`,
 * so it goes with the task to its next host. The app makes the working copy,
 * the temporary folder and everything else of the task, and names the two the
 * conversation runs in as it opens it; a host makes none of them.
 */

/** A task's folder a host keeps its side of the conversation in. */
export const hostSideOf = (crewmatesDir: string, task: string): string =>
  join(crewmatesDir, task, "host");

const plainOutboxThread: OutboxTransportFactory = (news, lost) => outboxThread(news, lost, true);

/** What the app named as it opened the task's conversation here, and the open it asked for. */
export type OpenedHere = NamedToHost & { spec: PlacedSpec };

export class HostedTasks extends PlacedTasks {
  private readonly claimed = new Set<string>();
  private readonly names = new Map<string, OpenedHere>();
  /** A claim asked during the same task's release would find the file that release removes. */
  private readonly turns = new KeyedTurns();

  constructor(
    private readonly options: {
      dataDir: string;
      crewmatesDir: string;
      /** The host's own folder, where kept files and trash of its own would go; never the home's. */
      hostDir: string;
      me: TaskHolder;
      now: () => number;
    },
    outboxWriter: OutboxTransportFactory = plainOutboxThread,
  ) {
    super(options.hostDir, undefined, outboxWriter);
    // Its crewmate reads a long output back by its path, which outlives what this host keeps.
    this.jobRowStore.outputDir = (task) =>
      join(options.crewmatesDir, task, COMMAND_OUTPUT_DIR_NAME);
  }

  override folders(task: string) {
    if (!placedTaskIdSchema.safeParse(task).success) throw new Error(`No task is named ${task}.`);
    const root = hostSideOf(this.options.crewmatesDir, task);
    const home = join(this.options.crewmatesDir, task);
    const named = this.names.get(task);
    return {
      root,
      work: named?.cwd ?? join(root, "unnamed"),
      sessions: join(home, "sessions"),
      cards: join(home, "cards"),
      cardBodies: join(home, "card-bodies"),
      sourceCards: join(home, "source-cards"),
      evidence: join(home, "evidence"),
      temp: named?.scratch ?? join(home, "temp"),
    };
  }

  /** Made as the task is claimed (`claim`), which every open waits for. */
  override ensure(task: string) {
    return this.folders(task);
  }

  /** The tasks this host holds, never every task of the home. */
  override list(): string[] {
    return [...this.claimed].sort();
  }

  name(task: string, named: OpenedHere): void {
    this.names.set(task, named);
  }

  named(task: string): OpenedHere | undefined {
    return this.names.get(task);
  }

  /**
   * Takes a task for this host, or says which living host keeps it. A turn a
   * host that is gone left running ends as cut before anything reads it here.
   */
  claim(task: string): Promise<void> {
    return this.turns.run(task, () => this.claimNow(task));
  }

  private async claimNow(task: string): Promise<void> {
    if (this.claimed.has(task)) return;
    const { root, sessions } = this.folders(task);
    for (const dir of [root, sessions]) await mkdir(dir, { recursive: true, mode: 0o700 });
    const claim = await claimTask(root, this.options.me, (holder) => this.lives(holder));
    if (!claim.claimed)
      throw new Error(`The crew host ${claim.by.host} holds this task's conversation.`);
    this.claimed.add(task);
    await this.endCut(task);
  }

  /** Takes again each task an earlier process of this very host held when it crashed. */
  async reclaim(): Promise<void> {
    const { crewmatesDir, me } = this.options;
    for (const task of await readdir(crewmatesDir).catch(ifMissing<string[]>([])))
      if ((await readHolder(hostSideOf(crewmatesDir, task)))?.host === me.host)
        await this.claim(task);
  }

  release(task: string): Promise<void> {
    return this.turns.run(task, async () => {
      if (!this.claimed.delete(task)) return;
      this.names.delete(task);
      await unclaimTask(hostSideOf(this.options.crewmatesDir, task), this.options.me);
    });
  }

  private async lives(holder: TaskHolder): Promise<boolean> {
    return holderLives(holder, await seeHost(this.options.dataDir, holder.host));
  }

  private async endCut(task: string): Promise<void> {
    const { state } = this.recovered(task);
    const cut: PlacedEvent[] = [];
    if (state.running)
      cut.push({
        type: "turn_ended",
        turn: state.running.turn,
        outcome: "interrupted",
        unexpected: true,
        orderId: state.running.orderId,
        ...(state.running.failure ? { failure: state.running.failure } : {}),
        undelivered: [],
      });
    if (state.continuing && !state.closed)
      cut.push({ type: "continuation_ended", interrupted: true, unexpected: true });
    if (cut.length === 0) return;
    const at = this.options.now();
    this.keepEvents(
      task,
      cut.map((event, index) => ({ seq: state.seq + index + 1, at, event })),
    );
    this.saveState(task, {
      ...state,
      seq: state.seq + cut.length,
      running: undefined,
      continuing: undefined,
    });
    await this.outboxWritten(task);
  }
}

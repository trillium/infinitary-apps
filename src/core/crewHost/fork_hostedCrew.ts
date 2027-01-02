import type { AxiChannel } from "../axi/channel";
import type { ClaudeSessionDeps } from "../claude/claudeQueryCore";
import type { GitRouteHandle } from "../forge/gitEndpoint/openGitRoute";
import type { ForgeSignIns } from "../forge/signIns";
import type { HostTaskBrowser } from "../host";
import type { CrewSupervisor } from "../orchestrator/crewSupervisor";
import type { AnsweredWait, CrewMachines, PlacedHost } from "../placed/crewMachines";
import type { HomeBrowsers } from "../placed/placedBrowsers";
import type { ShellGroups } from "../placed/shellGroups";
import type { SessionFactories } from "../session/session";
import type { TaskService } from "../tasks/taskService";
import type { HostBrowsers } from "./fork_hostBrowsers";

/**
 * Where the rest of the app meets its crew hosts
 * (docs/helper/fork_crew-host.md). `hostedCrew()` is there only in a run that
 * asked for hosts (`src/main/fork_startCore.ts`); in every other run each
 * question below answers as if no host existed, so nothing of the app changes.
 *
 * A task held in a crew host is a task of this computer: its record names no
 * other one, and no word, account or folder of it is another computer's. What
 * differs is only that its conversation is outside this process, which is what
 * `heldBeside` answers and what code asks where it used to read `deviceId` for
 * that.
 */

/** The one computer every crew host stands for in the placed transport. */
export const CREW_HOST = "crew-host";

/** What the parts of the app lend its crew hosts, each where the app makes it. */
export type Lent = {
  tasks: TaskService;
  supervisor: CrewSupervisor;
  /** What the crew asks of the computers its tasks run on. */
  machines: CrewMachines;
  /** The crew's answers to work held outside this process, as a computer's are. */
  crew: PlacedHost;
  channel: AxiChannel | undefined;
  browsers: HomeBrowsers | undefined;
  /** What the app's own window does for a task's page: its file picker, and an app link opened outside. */
  pageHost: HostTaskBrowser;
  /** What the home's own Claude sessions tell it of their accounts. */
  claude: Pick<
    ClaudeSessionDeps,
    "onRateLimit" | "onLimitRefused" | "onServed" | "onLoginMissing" | "onBypassWithheld"
  >;
  forges: Pick<ForgeSignIns, "gitSignIn" | "rejected">;
  gitRoute: GitRouteHandle;
  /** What this computer's git endpoint reads of its tasks and projects. */
  gitReads: Parameters<GitRouteHandle["attach"]>[0];
  shellGroups: Pick<ShellGroups, "add" | "of">;
};

export interface HostedCrew {
  /** The session factories, with each Claude crewmate's conversation opened in a host. */
  factories(home: SessionFactories): SessionFactories;
  /** Whether the task's conversation is in a host, by what its folder says and what opened since. */
  holds(task: string): boolean;
  /** Every task `holds` answers true for. */
  held(): string[];
  /** Its host is in reach and every event it counted is taken here. */
  ready(task: string): boolean;
  /** Asks its host whether its turn still runs, and answers whether that ended the turn here. */
  confirm(task: string): Promise<boolean>;
  /** Ends the reads its conversation left open and answers which. */
  answerReads(task: string): Promise<AnsweredWait[]>;
  /**
   * Has its host let the conversation go, so nothing outside this process
   * writes its files, and removes what both sides kept of it beside them;
   * false while it works or has more to tell.
   */
  letGo(task: string): Promise<boolean>;
  /** Whether the next open must be a new conversation, never the one held (`PlacedLedger.refused`). */
  refused(task: string): boolean;
  refuse(task: string, refused: boolean): void;
  /** The browsers of the tasks held in a host (`besideHosts`). */
  readonly browsers: HostBrowsers;
  /** Something lent just now. */
  lent(name: keyof Lent): void;
}

const lent: Partial<Lent> = {};
let crew: HostedCrew | undefined;

/** Passes `value` on, and keeps it for the crew hosts. */
export function lend<K extends keyof Lent, V extends Lent[K]>(name: K, value: V): V {
  lent[name] = value;
  crew?.lent(name);
  return value;
}

/** What the home lends as its crew is made, before anything can start a turn. */
export function lendHome(
  tasks: TaskService,
  supervisor: CrewSupervisor,
  channel: AxiChannel | undefined,
  browsers: HomeBrowsers | undefined,
  forges: Lent["forges"],
  shellGroups: Lent["shellGroups"],
): void {
  lend("tasks", tasks);
  lend("supervisor", supervisor);
  lend("channel", channel);
  lend("browsers", browsers);
  lend("forges", forges);
  lend("shellGroups", shellGroups);
}

/** The session factories, with each Claude crewmate's conversation opened in a host in a run that asked for hosts. */
export const inHosts = (home: SessionFactories): SessionFactories => crew?.factories(home) ?? home;

export const borrowed = (): Readonly<Partial<Lent>> => lent;

export const hostedCrew = (): HostedCrew | undefined => crew;

/** Set once, before the core starts, by the run that asked for hosts; undefined sets it aside (tests). */
export function setHostedCrew(next: HostedCrew | undefined): void {
  crew = next;
}

/** Whether a crew host of this computer holds the task's conversation. */
export const heldBeside = (task: string): boolean => crew?.holds(task) === true;

/** Held in a host that is not in reach yet, or has more to tell than was taken here. */
export const awaitsHost = (task: string): boolean =>
  crew?.holds(task) === true && !crew.ready(task);

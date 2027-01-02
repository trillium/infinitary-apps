import type { BrowserFileRequest } from "@shared/browserFiles";
import type { AxiCallMessage, OpAnswer } from "../axi/protocol";
import type { GitSignIn } from "../forge/gitEndpoint/gitEndpoint";
import type { CreatedBranches, KeyOwner } from "../forge/gitEndpoint/keys";
import type { BoundTool } from "../session/tools";

/**
 * What a crew host asks the app beside what every computer that runs work asks
 * its home (`inf:work:`, src/shared/work.ts), since on one computer the app
 * keeps what another computer would have of its own
 * (docs/helper/fork_crew-host.md): the accounts, their allowances and plan
 * refusals, the load line, the panel tools, the sign-ins where projects live,
 * and the watch over this computer's programs.
 *
 * Each goes over the local link as every ask does: it waits while no app is
 * there, and goes again to the next one under the same call id.
 */
export type OwnAsks = {
  /** One of the crewmate's tools that runs in the app (`runsInApp`). */
  "host:tool": {
    asked: { task: string; stay?: number; callId: string; name: string; args: object };
    answer: Awaited<ReturnType<BoundTool["run"]>>;
  };
  /** One operation of a command whose state the app keeps (`ChannelRelay`). */
  "host:command": {
    asked: {
      task: string;
      stay?: number;
      callId: string;
      tool: string;
      cwd: string;
      message: AxiCallMessage;
    };
    answer: OpAnswer;
  };
  /** What a request of a task's git may reach and move, read from the record. */
  "host:git": {
    asked:
      | { read: "sign-in"; key: string }
      | { read: "branches"; of: string }
      | { read: "working"; host: string; repository: string }
      | { read: "account"; owner: KeyOwner; host: string; repository: string };
    answer: GitSignIn | readonly string[] | { account?: string | undefined } | null;
  };
  /** What the app's own window does for a task's page (`HostTaskBrowser`), since a host has none. */
  "host:choose-files": { asked: { multiple: boolean }; answer: string[] };
  "host:open-app": { asked: { url: string }; answer: { ok: true } };
  /** The next piece of a file the captain picks for a page, from the window they use on another computer. */
  "host:pick": { asked: { deviceId: string; request: BrowserFileRequest }; answer: unknown };
  /** Something the app alone keeps, said once. */
  "host:note": { asked: HostNews; answer: { ok: true } };
};
export type OwnAsk = keyof OwnAsks;

export type HostNews =
  /** What a Claude client told of its account, under the home's own name for each. */
  | { note: "account"; told: AccountNews; args: unknown[] }
  | { note: "edit"; task: string; path: string }
  | { note: "created"; task: string; branches: CreatedBranches }
  | { note: "rejected"; host: string }
  /** Every program it runs now, whole each time. */
  | { note: "programs"; host: string; programs: HostPrograms };

export const ACCOUNT_NEWS = [
  "onRateLimit",
  "onLimitRefused",
  "onServed",
  "onLoginMissing",
  "onBypassWithheld",
] as const;
export type AccountNews = (typeof ACCOUNT_NEWS)[number];

/** A host's programs as the app's watches read its own (`ProcessRoots`, `ShellGroups`). */
export type HostPrograms = {
  /** The host's process itself, which the disk brake never ends. */
  pid: number;
  roots: { pid: number; owner: string; kept: boolean; session: boolean }[];
  groups: { group: number; owner: string; started: string }[];
  shells: { group: number; owner: string; started?: string; ended?: true }[];
  ownBrowsers: number[];
  ownWork: number[];
};

export type AskApp = <K extends OwnAsk>(
  channel: K,
  asked: OwnAsks[K]["asked"],
  signal?: AbortSignal,
) => Promise<OwnAsks[K]["answer"]>;

/** The tools run in the app that would do twice what they are asked twice, and where a crewmate looks for what they did. */
export const LOOKED_FOR: Readonly<Record<string, string>> = {
  // i18n-exempt: read by the crewmate, a model
  place_panel: "Read the panel where you placed it before placing it again.",
  // i18n-exempt: read by the crewmate, a model
  generate_image: "Look for the picture at the path you named before asking for it again.",
  // i18n-exempt: read by the crewmate, a model
  generate_video: "Look for the video at the path you named before asking for it again.",
};

import { setTimeout as delay } from "node:timers/promises";
import type { BrowserFileRequest } from "@shared/browserFiles";
import { HERE } from "@shared/deviceNames";
import { PROTOCOL_VERSION } from "@shared/ipc";
import type { TaskBrowserHandle } from "@shared/taskBrowser";
import { askingView } from "../askedFromAView";
import type { ProjectPage } from "../browser/taskBrowserOptions";
import { DeviceOutOfReachError } from "../connection/connection";
import { CONTRACT_CHANGES } from "../connection/contractChanges";
import type { PlacedBrowsersOptions } from "../placed/placedBrowsers";
import type { PlacedLedger } from "../placed/placedLedger";
import type { HeldSessions } from "./fork_heldSessions";
import type { HostClient } from "./fork_hostClient";
import { borrowed, CREW_HOST, heldBeside, hostedCrew } from "./fork_hostedCrew";
import { messageOf } from "./fork_hostWire";

/**
 * The browsers of tasks a crew host holds, as the rest of the app reads and
 * drives them (docs/helper/fork_crew-host.md): `PlacedBrowsers` does for them
 * what it does for another computer's, with every host together as its one
 * computer `CREW_HOST`, which no list, name or word of the app's ever shows.
 */

/** What the captain's window says of itself with a page from the project. */
export type CaptainAt = { here: boolean; dialogs?: boolean };

/** The app's own order beside `browserOrders`: the page opens where the task's browser is. */
export const OPEN_PAGE = "host:open-page";
export type OpenPageAsk = CaptainAt & { task: string; page: ProjectPage; picker?: string };
export type OpenedPage = { ok: true; handle: TaskBrowserHandle } | { ok: false; text: string };

/** How long a press waits for a host the app is still greeting, or that is starting again. */
const REACH_MS = 5_000;
const REACH_LOOK_MS = 50;

// i18n-exempt: the answer `TaskBrowsers.openPage` gives of a browser in the app
const NOT_RUNNING = "This task's browser is not running.";

export class HostBrowsers {
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly sessions: () => HeldSessions,
    private readonly hosts: () => readonly HostClient[],
  ) {}

  /** A host was greeted or went, or a conversation opened in one: what its browsers say is read whole again. */
  changed(): void {
    for (const listener of [...this.listeners]) listener();
  }

  onChanged(listener: () => void): () => void {
    this.listeners.add(listener);
    // What was greeted before the app's browsers stood is read by this.
    queueMicrotask(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  async ask(channel: string, args: unknown): Promise<unknown> {
    const [fields] = args as [{ task?: string }?];
    if (fields?.task === undefined) return this.askAll(channel, args);
    const host = await this.holderOf(fields.task);
    // The window the captain uses is on another computer: a page's file is chosen there.
    const picker = borrowed().browsers?.filePicker && askingView();
    return host.order(channel, [{ ...fields, ...(picker ? { picker } : {}) }]);
  }

  private async askAll(channel: string, args: unknown): Promise<unknown> {
    const sessions = this.sessions();
    const inReach = this.hosts();
    // Facts read without one of the hosts would say its tasks have no browser.
    if (
      channel === "inf:task-browser:facts" &&
      !sessions
        .held()
        .every((task) => inReach.some((host) => host.id === sessions.holderName(task)))
    )
      throw new DeviceOutOfReachError("A crew host that holds a task is not in reach.");
    const answers = await Promise.all(inReach.map((host) => host.order(channel, args)));
    return channel === "inf:task-browser:facts"
      ? { facts: answers.flatMap((answer) => (answer as { facts: unknown[] }).facts) }
      : { ok: true };
  }

  private async holderOf(task: string): Promise<HostClient> {
    const until = performance.now() + REACH_MS;
    for (;;) {
      const holder = this.sessions().holderName(task);
      const host = this.hosts().find((each) => each.id === holder);
      if (host) return host;
      if (!holder || performance.now() > until) throw new Error(NOT_RUNNING);
      await delay(REACH_LOOK_MS);
    }
  }
}

/** Nothing of a browser's grant is kept for a task held here: that is for a computer not yet updated. */
const NO_GRANT: ReturnType<NonNullable<PlacedBrowsersOptions["legacyGrant"]>> = {
  browserRevocation: () => undefined,
  keepBrowserRevocation: () => {},
  browserlessGrant: () => undefined,
  keepBrowserlessGrant: () => {},
} satisfies Partial<PlacedLedger>;

/** The browsers on other computers, with those of this computer's crew hosts among them; `options` as they are with no host. */
export function besideHosts(options: PlacedBrowsersOptions): PlacedBrowsersOptions {
  const browsers = hostedCrew()?.browsers;
  if (!browsers) return options;
  const { devices } = options;
  const ours = (deviceId: string) => deviceId === CREW_HOST;
  const at = (task: string) => options.deviceOf(task) ?? (heldBeside(task) ? CREW_HOST : undefined);
  return {
    ...options,
    devices: {
      ask: (deviceId, channel, args) =>
        ours(deviceId) ? browsers.ask(channel, args) : devices.ask(deviceId, channel, args),
      version: (deviceId) =>
        ours(deviceId)
          ? { takesWork: true, contract: PROTOCOL_VERSION, changes: [...CONTRACT_CHANGES.names] }
          : devices.version(deviceId),
      onWorkDevice: (listener) => {
        const stops = [
          devices.onWorkDevice(listener),
          browsers.onChanged(() => listener({ deviceId: CREW_HOST, contact: "in-reach" })),
        ];
        return () => {
          for (const stop of stops) stop();
        };
      },
    },
    deviceOf: at,
    beside: ours,
    nameOf: (deviceId) => (ours(deviceId) ? HERE.this : options.nameOf(deviceId)),
    computers: () => [...(options.computers?.() ?? []), CREW_HOST],
    // This computer's own policy is the home's, which every host is told (`inf:task-browser:policy`).
    computerDisabled: (deviceId) => (ours(deviceId) ? false : options.computerDisabled?.(deviceId)),
    ...(options.browserPolicyReported
      ? {
          browserPolicyReported: (deviceId) =>
            ours(deviceId) || options.browserPolicyReported?.(deviceId) === true,
        }
      : {}),
    browserCapability: (deviceId) =>
      ours(deviceId) ? true : options.browserCapability?.(deviceId),
    ...(options.legacyGrant
      ? {
          legacyGrant: (task) =>
            ours(at(task) ?? "") ? NO_GRANT : (options.legacyGrant?.(task) ?? NO_GRANT),
        }
      : {}),
    openPage: (task, page, captain) =>
      ours(at(task) ?? "")
        ? browsers
            .ask(OPEN_PAGE, [{ task, page, ...captain } satisfies OpenPageAsk])
            .then((opened) => opened as OpenedPage)
            .catch((error: unknown): OpenedPage => ({ ok: false, text: messageOf(error) }))
        : undefined,
  };
}

/** The file the captain chose in the window of the computer a host's page asks for (`captainFiles.ts`). */
export const pickFor = async (deviceId: string, request: BrowserFileRequest): Promise<unknown> =>
  (await borrowed().browsers?.filePicker?.(deviceId, request)) ?? null;

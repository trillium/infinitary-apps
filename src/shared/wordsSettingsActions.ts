import { z } from "zod";
import type { ActionLine } from "./actions";
import type { AddedPanelView, AddedUpdateAnswer } from "./addedItems";
import type { BrowsersView } from "./browsers";
import { HERE } from "./deviceNames";
import { type DeviceView, deviceWords } from "./devices";
import type { HooksChange, HooksView } from "./hooks";
import { type CoreInvokeChannel, invokeContract } from "./ipc";
import type { ListedAddAnswer } from "./listings";
import { RUNS_ON_THIS_MAC } from "./repos";
import type { RunbookView } from "./runbooks";
import type { SetAsidePlace, SetAsideRemove } from "./setAside";
import { type DeviceSignIns, signInPlace } from "./signIns";
import type { VideoGenerationChoice, VideoGenerationView, VideoModel } from "./videoGeneration";

/**
 * The Settings buttons that were the captain's click alone (consents and acts
 * that cannot be undone), as lines their typed words run once the host has
 * checked the words are theirs (primitives/app-actions.md, "Your words"). Each
 * is the button's own request: its value is that request's argument list, read
 * by the channel's own schema, so the line can never accept what the button
 * would not. The four acts that were offered as a card before (change address,
 * move the first mate, keep one of two, forget a kept job) carry the same
 * change on their own lines in `handoverActions.ts`.
 *
 * These stay outside, each with its ground in `actionCoverage.ts`: a device's
 * signed secret decision, the window's own update hold, the two resets whose
 * system confirmation only the person at the computer gives, a yes that person
 * gives another device, a shared card's link, which anyone who has it opens,
 * the live voice pick, kept only after its approval screen and test call, and
 * a paired browser's own push subscription, which only that browser's answer
 * to its own notification question gives.
 */

/** The request a line sends: the channel's own argument list. */
function argsOf(channel: CoreInvokeChannel) {
  return z.strictObject({ args: invokeContract[channel].request });
}

const scalars = (row: unknown): Record<string, unknown> => {
  const kept: Record<string, unknown> = {};
  if (typeof row !== "object" || row === null) return kept;
  for (const [key, value] of Object.entries(row)) {
    if (
      typeof value === "boolean" ||
      typeof value === "number" ||
      (typeof value === "string" && value.length <= 600)
    )
      kept[key] = value;
  }
  return kept;
};

/**
 * The plain fields of a channel's answer the first mate may be told: its yes
 * or no, one sentence, a count, what a check read and the models a server
 * lists. Never an address, a key or a nested view.
 */
export function plainAnswer(result: unknown): Record<string, unknown> {
  if (Array.isArray(result)) {
    // A server's model list: the ids it offers.
    const models = result
      .map((row) => (row as { id?: unknown } | null)?.id)
      .filter((id): id is string => typeof id === "string")
      .slice(0, 100);
    return models.length > 0 ? { models } : {};
  }
  if (typeof result === "boolean") return { answered: result };
  if (typeof result !== "object" || result === null) return {};
  const row = result as Record<string, unknown>;
  const answer: Record<string, unknown> = {};
  for (const key of ["ok", "text", "asked", "refused", "moving", "plan", "reason", "problem"]) {
    const value = row[key];
    if (
      typeof value === "boolean" ||
      typeof value === "number" ||
      (typeof value === "string" && value.length <= 600)
    )
      answer[key] = value;
  }
  if (Array.isArray(row.stayed))
    answer.stayed = row.stayed.filter((line) => typeof line === "string").slice(0, 20);
  if (Array.isArray(row.windows))
    answer.windows = row.windows.slice(0, 20).map((window) => scalars(window));
  return answer;
}

/**
 * Whether a channel answered that it did nothing: its own `ok: false`,
 * `asked: false` (an update nothing could be asked of), a bare `false`, a
 * refusal row and a refused token change.
 */
export function didNothing(result: unknown): boolean {
  if (result === false) return true;
  if (typeof result !== "object" || result === null) return false;
  const row = result as Record<string, unknown>;
  return row.ok === false || row.asked === false || row.refused === true || "lines" in row;
}

/** A computer as Settings names it; `this-mac` is the first mate's own. */
export function computerName(devices: unknown, id: unknown): string {
  if (id === undefined || id === RUNS_ON_THIS_MAC || id === "here") return HERE.this;
  const device = Array.isArray(devices)
    ? (devices as DeviceView[]).find((candidate) => candidate.id === id)
    : undefined;
  // i18n-exempt: an Activity line or a readback served to the first mate, written in the project's own language
  return device ? deviceWords.label(device) : "a computer I could not name";
}

/** The computers a line's value lists, by the id its request takes. */
export function computersValue(current: unknown): Record<string, unknown> {
  return {
    computers: Array.isArray(current)
      ? (current as DeviceView[]).map((device) => ({
          id: device.id,
          name: deviceWords.label(device),
        }))
      : [],
  };
}

type WordsLineSpec = {
  area: ActionLine["area"];
  /** The read the line's value comes from, so the first mate can name what it acts on. */
  current: CoreInvokeChannel | null;
  line: string;
  /** The Activity line from the request, the answer and the line's value read before; null when the act did not happen. */
  did: (args: readonly unknown[], result: unknown, before: unknown) => string | null;
  /** The readback for an act that cannot be undone, from the value as the first mate passed it and the line's current read. */
  says?: (value: Record<string, unknown>, current: unknown, also?: unknown) => string;
  value?: ActionLine["value"];
  offerReads?: CoreInvokeChannel;
  readValue?: ActionLine["readValue"];
  reverse?: ActionLine["reverse"];
  refuses?: ActionLine["refuses"];
  /** What the first mate is told of an answer whose fields `plainAnswer` does not name. */
  answers?: ActionLine["answers"];
};

function wordsLine(channel: CoreInvokeChannel, spec: WordsLineSpec): ActionLine {
  return {
    area: spec.area,
    tier: "yours",
    change: channel,
    current: spec.current,
    value: spec.value ?? argsOf(channel),
    line: spec.line,
    toRequest: (v) => v.args as unknown[],
    readValue: spec.readValue ?? (() => ({})),
    unqueued: true,
    trailOnWords: true,
    trailOf: (args, result, before) => {
      if (didNothing(result)) return null;
      const text = spec.did(args, result, before);
      return text ? { text } : null;
    },
    answers: spec.answers ?? plainAnswer,
    done: (v) => String(v.text),
    ...(spec.says ? { says: spec.says } : {}),
    ...(spec.offerReads ? { offerReads: spec.offerReads } : {}),
    ...(spec.reverse ? { reverse: spec.reverse } : {}),
    ...(spec.refuses ? { refuses: spec.refuses } : {}),
  };
}

const argAt = (value: Record<string, unknown>, index: number): unknown =>
  (value.args as unknown[] | undefined)?.[index];

/** The only acts on a client's answer page the first mate runs: ending it, since making or copying one puts its key in a message. */
function answerLinkRefusal(args: readonly unknown[]): string | null {
  if (args[1] === "remove") return null;
  // i18n-exempt: a refusal served to the first mate, a model, never shown
  return "A client's answer link carries its key in its address, which never passes through a message: make or copy it in Settings → Integrations. Only remove runs on words.";
}

const asName = (value: unknown) => String(value);

type SwitchRow = { id: string; allowed: boolean };

/** A list of services, each with its own switch, by the id its request takes. */
function switchRows(current: unknown): Record<string, unknown> {
  return {
    rows: ((current as { rows?: SwitchRow[] }).rows ?? []).map(({ id, allowed }) => ({
      id,
      allowed,
    })),
  };
}

function switchRowReverse(value: Record<string, unknown>, before: Record<string, unknown>) {
  const row = argAt(value, 0);
  const was = (before.rows as SwitchRow[] | undefined)?.find((entry) => entry.id === row);
  return was ? { args: [row, was.allowed] } : null;
}

/** Each saved sign-in a computer keeps, with the id its automatic switch takes. */
function signInsValue(current: unknown): Record<string, unknown> {
  const view = current as {
    signIns?: { site: string; id?: string; automatic?: boolean }[];
    computers?: {
      deviceId: string;
      name: string;
      signIns: { site: string; id?: string; automatic?: boolean }[];
    }[];
  };
  const row = ({ site, id, automatic }: { site: string; id?: string; automatic?: boolean }) => ({
    site,
    ...(id ? { id } : {}),
    automatic: automatic === true,
  });
  return {
    signIns: (view.signIns ?? []).map(row),
    computers: (view.computers ?? []).map((computer) => ({
      deviceId: computer.deviceId,
      name: computer.name,
      signIns: computer.signIns.map(row),
    })),
  };
}

/** What a connected program's row shows of it: never its key or address. */
function connectorsValue(current: unknown): Record<string, unknown> {
  const services = (
    current as {
      connectors?: {
        name: string;
        paused: boolean;
        abilities?: string[];
        grants?: string[];
        project?: string;
        asks?: false;
        everything?: true;
      }[];
    }
  ).connectors;
  return {
    services: (services ?? []).map((service) => ({
      name: service.name,
      paused: service.paused,
      abilities: service.abilities ?? [],
      grants: service.grants ?? [],
      ...(service.project ? { project: service.project } : {}),
      asks: service.asks !== false,
      everything: service.everything === true,
    })),
  };
}

type ServiceRow = {
  name: string;
  abilities: string[];
  grants: string[];
  project?: string;
  asks: boolean;
  everything: boolean;
};

type ConnectorRow = { name: string; paused?: boolean };
const connectorRow = (view: unknown, name: unknown): ConnectorRow | undefined =>
  (view as { connectors?: ConnectorRow[] } | null)?.connectors?.find(
    (service) => service.name === name,
  );

/** The tick that puts one program's setting back as it stood. */
function connectorTickReverse(value: Record<string, unknown>, before: Record<string, unknown>) {
  const name = argAt(value, 0);
  const was = (before.services as ServiceRow[] | undefined)?.find(
    (service) => service.name === name,
  );
  const tick = argAt(value, 1) as Record<string, unknown> | undefined;
  if (!was || !tick) return null;
  const has = (word: unknown) =>
    was.abilities.includes(String(word)) || was.grants.includes(String(word));
  // One {project} tick replaces the abilities and clears the grants, which no
  // single tick restores, and Allow everything is refused for a limited
  // program, so it keeps no undo. Any other tick that ends Allow everything is
  // put back by turning it on again.
  if ("project" in tick) return null;
  if (was.everything && !("everything" in tick) && !("asks" in tick))
    return { args: [name, { everything: true }] };
  let back: Record<string, unknown> | null = null;
  if ("ability" in tick)
    back = { ability: tick.ability, on: was.abilities.includes(String(tick.ability)) };
  else if ("grant" in tick)
    back = { grant: tick.grant, on: was.grants.includes(String(tick.grant)) };
  else if ("asks" in tick) back = { asks: was.asks };
  else if ("everything" in tick) back = { everything: was.everything };
  else if ("add" in tick || "remove" in tick) {
    const add = ((tick.add as string[] | undefined) ?? []).filter((word) => !has(word));
    const remove = ((tick.remove as string[] | undefined) ?? []).filter((word) => has(word));
    back = { add: remove, remove: add };
  }
  return back ? { args: [name, back] } : null;
}

const computersOf = (current: unknown) => computersValue(current);

/** A paired browser on Settings → Devices' list, by its id. */
function pairedBrowser(view: unknown, id: unknown): { name: string } | undefined {
  return (view as BrowsersView | null)?.browsers?.find((browser) => browser.id === id);
}

/** A folder a move set aside, by the two parts its Remove takes. */
function setAsideFolder(view: unknown, folder: unknown): SetAsidePlace | undefined {
  const named = folder as Partial<SetAsideRemove> | undefined;
  return Array.isArray(view)
    ? (view as SetAsidePlace[]).find(
        (row) => row.move === named?.move && row.deviceId === named?.deviceId,
      )
    : undefined;
}

// i18n-exempt: xAI's own names for its models, in an Activity line
const VIDEO_MODEL_NAMES: Record<VideoModel, string> = {
  full: "Grok Imagine Video 1.5",
  lite: "Grok Imagine Video 1.5 Lite",
};

/** Each panel added from elsewhere, by the id its Update, Remove and Turn back on take, with what the shared list last said of it. */
function addedPanelsValue(current: unknown): Record<string, unknown> {
  return {
    panels: (Array.isArray(current) ? (current as AddedPanelView[]) : []).map(
      ({ title, added }) => ({
        id: added.id,
        title,
        version: added.version,
        ...(added.update ? { update: added.update } : {}),
        ...(added.withdrawn ? { withdrawn: added.withdrawn } : {}),
        ...(added.stopped ? { stopped: true } : {}),
      }),
    ),
  };
}

function addedPanel(view: unknown, id: unknown): AddedPanelView | undefined {
  return Array.isArray(view)
    ? (view as AddedPanelView[]).find((row) => row.added.id === id)
    : undefined;
}

/** An added panel by its title, else an added runbook by its id, as an Activity line names it. */
function addedTitle(panels: unknown, id: unknown): string {
  const panel = addedPanel(panels, id);
  // i18n-exempt: an Activity line, written in the project's own language
  return panel ? `the panel ${panel.title}` : `the added item ${asName(id)}`;
}

/** The added panel or runbook a turn-on names, while the shared list's harmful withdrawal stops it. */
function stoppedItem(
  panels: unknown,
  runbooks: unknown,
  id: unknown,
): { kind: "panel" | "runbook"; title: string } | undefined {
  const panel = addedPanel(panels, id);
  if (panel) return panel.added.stopped ? { kind: "panel", title: panel.title } : undefined;
  const runbook = Array.isArray(runbooks)
    ? (runbooks as RunbookView[]).find((row) => row.added?.id === id || row.id === id)
    : undefined;
  return runbook?.added?.stopped ? { kind: "runbook", title: runbook.name } : undefined;
}

// i18n-exempt: served to the first mate, a model, never shown
export const wordsSettingsLines = {
  "update-install": wordsLine("inf:update:install", {
    area: "general",
    current: "inf:update:status",
    line: "Install the update now on this computer, as Settings' Install or Update and restart does. args is the install request's list: [] for the usual install, or [{…}] with its options. The app restarts; running work is saved first.",
    did: () => "started installing the update; the app restarts",
  }),
  "update-later": wordsLine("inf:update:later", {
    area: "general",
    current: "inf:update:status",
    line: "Put off the update, as Update later does: the update goes through while the crew's work is saved and carries on. args is [].",
    did: () => "put off the update",
  }),
  "home-update-install": wordsLine("inf:home-update:install", {
    area: "general",
    current: "inf:home-update:status",
    line: "Install the update on the computer that holds the first mate, from the app controlling it, as the Update button for that computer in Settings does. args is [] or [{…}] with the install options.",
    did: () => "asked the first mate's computer to install the update",
  }),
  "home-update-later": wordsLine("inf:home-update:later", {
    area: "general",
    current: "inf:home-update:status",
    line: "Put off the update on the computer that holds the first mate, as its Update later does. args is [].",
    did: () => "put off the update on the first mate's computer",
  }),
  "home-update-check": wordsLine("inf:home-update:check", {
    area: "general",
    current: "inf:home-update:status",
    line: "Check for updates of the computer that holds the first mate, from the app controlling it, as its Check for updates does. args is [].",
    did: () => "checked for updates of the first mate's computer",
  }),
  "home-update-channel": wordsLine("inf:home-update:channel", {
    area: "general",
    current: "inf:home-update:status",
    line: 'Choose which releases the computer that holds the first mate updates to, which every computer then follows, as its Update channel does. args is ["stable" | "alpha"].',
    readValue: (current) => ({ channel: (current as { channel?: string } | null)?.channel }),
    reverse: (_value, before) =>
      typeof before.channel === "string" ? { args: [before.channel] } : null,
    did: (args) => `updates of the first mate's computer follow the ${asName(args[0])} releases`,
  }),
  "update-password-free-off": wordsLine("inf:update:password-free-off", {
    area: "general",
    current: "inf:update:status",
    line: "Turn off updates with no password on this computer, as Turn off beside it does. args is []. Only the person at that computer can allow them again.",
    did: () => "turned off updates with no password",
    says: () =>
      "This turns off updates with no password on this computer. Each update asks for its password until someone at that computer allows them again.",
  }),
  "device-update-app": wordsLine("inf:devices:update-app", {
    area: "general",
    current: "inf:devices:list",
    line: "Update Infinitary on a computer that runs work, as its row's Update does. args is [deviceId], an id from this value's computers. Its running work stops for a moment and goes on after. It asks the computer to update; the answer says whether it was asked.",
    readValue: computersOf,
    did: (args, _result, before) => `asked ${computerName(before, args[0])} to update the app`,
  }),
  "device-update-later": wordsLine("inf:devices:update-later", {
    area: "general",
    current: "inf:devices:list",
    line: "Put off the update on a computer that runs work, as its row's Later does. args is [deviceId], an id from this value's computers.",
    readValue: computersOf,
    did: (args, _result, before) => `put off the update on ${computerName(before, args[0])}`,
  }),
  "device-carry-on": wordsLine("inf:devices:carry-on", {
    area: "general",
    current: "inf:devices:list",
    line: "Carry the tasks of a computer that is out of reach on another computer, as Settings → Devices' Carry on does: the act removes the computer it leaves, and work not yet saved from it stays behind. args is [fromDeviceId, toDeviceId], ids from this value's computers.",
    readValue: computersOf,
    did: (args, result, before) => {
      const moving = (result as { moving?: number }).moving ?? 0;
      // i18n-exempt: an Activity line or a readback served to the first mate, written in the project's own language
      return `began carrying ${moving} tasks of ${computerName(before, args[0])} on ${computerName(before, args[1])}`;
    },
    says: (value, current) =>
      `This removes ${computerName(current, argAt(value, 0))} and carries its started tasks on ${computerName(current, argAt(value, 1))}. Work not yet saved from the removed one stays behind.`,
  }),
  "device-home-at-cancel": wordsLine("inf:devices:home-at-cancel", {
    area: "general",
    current: null,
    line: "Stop a look at a computer's address that the captain started, as its Cancel does. args is [address].",
    did: () => "stopped looking at an address",
  }),
  "tailscale-logout": wordsLine("inf:devices:tailscale:logout", {
    area: "general",
    current: "inf:devices:list",
    line: "Sign a computer out of Tailscale, as its Sign out does, which ends the private-network access it gave. args is [] for this computer or [{deviceId}] for another, an id from this value's computers.",
    readValue: computersOf,
    did: (args, _result, before) =>
      `signed ${computerName(before, (args[0] as { deviceId?: string } | undefined)?.deviceId)} out of Tailscale`,
    says: (value, current) =>
      `This signs ${computerName(current, (argAt(value, 0) as { deviceId?: string } | undefined)?.deviceId)} out of Tailscale and ends the access it gave.`,
  }),
  "browser-remove": wordsLine("inf:browsers:remove", {
    area: "general",
    current: "inf:browsers:list",
    line: "Remove a paired web browser, as its Remove in Settings → Devices does: its open tabs close at once, and it needs a new link from Settings to come back. args is [browserId], an id from this value's browsers.",
    readValue: (current) => ({
      browsers: ((current as BrowsersView | null)?.browsers ?? []).map(
        ({ id, name, connected }) => ({ id, name, connected }),
      ),
    }),
    did: (args, _result, before) => {
      const browser = pairedBrowser(before, args[0]);
      // i18n-exempt: an Activity line, written in the project's own language
      return browser ? `removed the paired browser ${browser.name}` : null;
    },
    says: (value, current) => {
      const browser = pairedBrowser(current, argAt(value, 0));
      // i18n-exempt: a readback served to the first mate, written in the project's own language
      return browser
        ? `This cuts the paired browser ${browser.name} off at once and closes its open tabs. It needs a new link from Settings → Devices to come back.`
        : "This names no browser paired here, so nothing would be removed.";
    },
  }),
  "browser-tailscale-certificate": wordsLine("inf:browsers:tailscale-certificate", {
    area: "general",
    current: "inf:browsers:list",
    line: "Ask Tailscale for an HTTPS certificate for the computer that holds the first mate, so a paired browser on another device opens it at its Tailscale name, as Settings → Devices' Get the certificate, or its Try again after a refusal, does. args is []. There is one to ask for while this value's state is ask or failed.",
    // The state alone: the Tailscale name is an address.
    readValue: (current) => ({
      state: (current as BrowsersView | null)?.tailscale?.state ?? "none",
    }),
    did: (_args, _result, before) => {
      const state = (before as BrowsersView | null)?.tailscale?.state;
      // i18n-exempt: an Activity line, written in the project's own language
      return state === "ask" || state === "failed"
        ? "asked Tailscale for an HTTPS certificate for the first mate's computer"
        : null;
    },
    says: () =>
      "This asks Tailscale for an HTTPS certificate for the computer that holds the first mate, and Let's Encrypt writes that computer's Tailscale name into public certificate logs, which anyone can read and which cannot be undone.",
  }),
  "home-move-start-here": wordsLine("inf:home-move:start-here", {
    area: "general",
    current: "inf:devices:list",
    line: "Start the first mate here again once the computer it moves to stayed out of reach, as Start my first mate here again does. args is [].",
    did: () => "started the first mate here again",
    says: () => "This starts your first mate on this computer again, with the record kept here.",
  }),
  "home-move-look-for-space": wordsLine("inf:home-move:look-for-space", {
    area: "general",
    current: "inf:devices:list",
    line: 'Have a computer short of disk space looked into, read only, as the Ready list\'s Look for space to free does. args is [deviceId, "space" | "space-here"], an id from this value\'s computers.',
    readValue: computersOf,
    did: (args, _result, before) => `looked for space on ${computerName(before, args[0])}`,
  }),
  "web-search-set": wordsLine("inf:settings:web-search:set", {
    area: "general",
    current: "inf:settings:web-search:get",
    line: "Choose where web searches go: turn one service on or off, as Settings' Web search list does. args is [row, true | false] with a row id from this action's current value.",
    readValue: switchRows,
    reverse: switchRowReverse,
    did: (args) =>
      `${args[1] === true ? "allowed" : "turned off"} web search through ${asName(args[0])}`,
  }),
  "web-search-remove": wordsLine("inf:settings:web-search:remove", {
    area: "general",
    current: "inf:settings:web-search:get",
    line: "Remove a search service the captain added, with the key kept for it, as its Remove does. args is [service].",
    did: (args) => `removed the ${asName(args[0])} search service`,
    says: (value) =>
      `This removes the ${asName(argAt(value, 0))} search service and the key kept for it.`,
  }),
  "image-generation-set": wordsLine("inf:settings:image-generation:set", {
    area: "general",
    current: "inf:settings:image-generation:get",
    line: "Choose which plan the crew makes pictures on: turn one on or off, as Settings' Image generation list does. Each picture's words go to that plan's company. args is [row, true | false] with a row id from this action's current value.",
    readValue: switchRows,
    reverse: switchRowReverse,
    did: (args) =>
      `${args[1] === true ? "allowed" : "turned off"} pictures through ${asName(args[0])}`,
  }),
  "video-generation-set": wordsLine("inf:settings:video-generation:set", {
    area: "general",
    current: "inf:settings:video-generation:get",
    line: 'Choose whether the crew makes videos on the Grok subscription, and the model every video is made with, as Settings\' Video generation row does. Each video\'s words go to xAI and count on that subscription\'s allowance. args is [{grok: true | false}] for the switch, [{model: "full" | "lite"}] for Grok Imagine Video 1.5 or its cheaper Lite version, or both in one. shown says whether a Grok subscription is connected to make them.',
    readValue: (current) => {
      const view = current as VideoGenerationView | null;
      return { shown: view?.shown, allowed: view?.allowed, model: view?.model };
    },
    reverse: (value, before) => {
      const change = (argAt(value, 0) ?? {}) as VideoGenerationChoice;
      const back: VideoGenerationChoice = {
        ...(change.grok !== undefined && typeof before.allowed === "boolean"
          ? { grok: before.allowed }
          : {}),
        ...(change.model !== undefined && typeof before.model === "string"
          ? { model: before.model as VideoModel }
          : {}),
      };
      return Object.keys(back).length > 0 ? { args: [back] } : null;
    },
    // The handler answers the row whether or not it moved, so Activity says only what did.
    did: (args, _result, before) => {
      const change = (args[0] ?? {}) as VideoGenerationChoice;
      const was = before as VideoGenerationView | null;
      const did: string[] = [];
      if (change.grok !== undefined && change.grok !== was?.allowed)
        // i18n-exempt: an Activity line, written in the project's own language
        did.push(change.grok ? "allowed videos through Grok" : "turned off videos through Grok");
      if (change.model !== undefined && change.model !== was?.model)
        // i18n-exempt: an Activity line, written in the project's own language
        did.push(`chose ${VIDEO_MODEL_NAMES[change.model]} for videos`);
      // i18n-exempt: an Activity line, written in the project's own language
      return did.length > 0 ? did.join(" and ") : null;
    },
  }),
  "hooks-change": wordsLine("inf:settings:hooks:change", {
    area: "general",
    current: "inf:settings:hooks:get",
    line: 'Change the captain\'s own hooks, as Settings\' Hooks list does: args is [{kind: "enabled", enabled}] for the Hooks switch, [{kind: "on", id, fingerprint}] or [{kind: "off", id}] for one hook with its id and fingerprint from this value\'s hooks, [{kind: "write", hook: {event, matcher, command}}] to write one, which starts off, or [{kind: "unwrite", id}] to delete one from this value\'s written. A hook runs its command at every crewmate call it matches, so the captain\'s words must say which one, and give a written command whole.',
    readValue: hooksValue,
    reverse: (value, before) => {
      const change = argAt(value, 0) as HooksChange | undefined;
      return change?.kind === "enabled" && typeof before.enabled === "boolean"
        ? { args: [{ kind: "enabled", enabled: before.enabled }] }
        : null;
    },
    did: (args, _result, before) => hookDid(args[0] as HooksChange, before),
    says: (value, current) => hookSays(argAt(value, 0) as HooksChange | undefined, current),
  }),
  "usage-connection-remove": wordsLine("inf:settings:usage-connection:remove", {
    area: "general",
    current: "inf:settings:usage-connection:get",
    line: "Remove the usage connection, as its Remove does. args is [].",
    did: () => "removed the usage connection",
    says: () => "This removes the usage connection and the sign-in kept for it.",
  }),
  "claude-tokens-change": wordsLine("inf:settings:claude-tokens:change", {
    area: "general",
    current: "inf:settings:claude-tokens:get",
    line: 'Make a Claude token file private again, as Settings\' Claude token folder does. args is [{kind: "fix", name}] with a file name from this value. Which account the crew uses is not set here, and the token itself never passes through a message.',
    value: z.strictObject({
      args: z.tuple([z.strictObject({ kind: z.literal("fix"), name: z.string().min(1).max(256) })]),
    }),
    readValue: (current) => ({
      tokens: ((current as { tokens?: { name?: string }[] }).tokens ?? [])
        .map((row) => row.name)
        .filter((name): name is string => typeof name === "string"),
    }),
    did: (args) =>
      `made the Claude token file ${asName((args[0] as { name?: string }).name)} private`,
    says: (value) =>
      `This makes the Claude token file ${asName((argAt(value, 0) as { name?: string } | undefined)?.name)} private again.`,
  }),
  "kept-files-remove": wordsLine("inf:retention:kept-files:remove", {
    area: "general",
    current: "inf:retention:kept-files:get",
    line: "Remove every closed task's kept working files for good, as Remove kept files does. args is []. kept-files' goes says how many tasks' files that is.",
    did: () => "removed the kept working files",
    says: () =>
      "This removes every closed task's kept working files for good, and it cannot be undone.",
  }),
  "set-aside-remove": wordsLine("inf:retention:set-aside:remove", {
    area: "general",
    current: "inf:retention:set-aside:get",
    line: "Remove for good one folder that a move of the first mate, or a join of the work beside it, set aside, as Old copies from a move's Remove does. args is [{move, deviceId}], both from one of this value's folders, with no deviceId for one on the first mate's own computer. A folder something still needs (needed) is refused.",
    readValue: (current) => ({
      folders: (Array.isArray(current) ? (current as SetAsidePlace[]) : []).map(
        ({ move, deviceId, computer, at, bytes, record, needed }) => ({
          move,
          deviceId,
          computer,
          at,
          bytes,
          record,
          needed,
        }),
      ),
    }),
    // A refused removal leaves the folder on the list the handler answers.
    did: (args, result, before) => {
      const folder = setAsideFolder(before, args[0]);
      // i18n-exempt: an Activity line, written in the project's own language
      return folder && !setAsideFolder(result, args[0])
        ? `removed what a move set aside on ${folder.computer}`
        : null;
    },
    says: (value, current) => {
      const folder = setAsideFolder(current, argAt(value, 0));
      // i18n-exempt: a readback served to the first mate, written in the project's own language
      return folder
        ? `This removes for good what a move set aside on ${folder.computer}${folder.record ? ", a first mate's own record among it" : ""}. Work kept only there, such as a branch never pushed, goes with it, and it cannot be undone.`
        : "This names no folder a move set aside on a computer in reach, so nothing would be removed.";
    },
  }),
  "repo-offer-folder": wordsLine("inf:repos:offer-folder", {
    area: "projects",
    current: "inf:repos:list",
    line: "Offer a folder on this computer as a project, as the add-a-project folder pick does: it checks the folder and answers what it found, then the project setup card adds it. args is [path].",
    did: () => "offered a folder as a project",
  }),
  "task-interrupt": wordsLine("inf:task:interrupt", {
    area: "projects",
    current: "inf:repos:list",
    line: "Interrupt a crewmate's running turn, as the task record's Interrupt does. args is [task], the task's key or id from the tasks tool; a task whose turn is not running answers so.",
    did: (args) => `interrupted task ${asName(args[0])}`,
  }),
  "listing-add": wordsLine("inf:settings:listings:add", {
    area: "panels",
    current: null,
    line: "Add a shared panel or runbook by its listing id, as Community's Add does, the same listed add install_plugin starts: it puts up the item's consent card, and only that card's button adds it. args is [listingId], from the community.listings read. The answer's state is asking with the card's cardId, added, or refused with why.",
    answers: (result) => {
      const answer = result as ListedAddAnswer | null;
      if (!answer) return {};
      if (answer.state === "asking") return { state: answer.state, cardId: answer.cardId };
      return answer.state === "refused"
        ? { state: answer.state, why: answer.why }
        : { state: answer.state };
    },
    did: (args, result) => {
      const state = (result as ListedAddAnswer | null)?.state;
      // i18n-exempt: an Activity line, written in the project's own language
      if (state === "asking") return `asked to add the shared item ${asName(args[0])}`;
      // i18n-exempt: an Activity line, written in the project's own language
      return state === "added" ? `added the shared item ${asName(args[0])}` : null;
    },
  }),
  "added-update": wordsLine("inf:settings:added:update", {
    area: "panels",
    current: "inf:settings:added-panels:get",
    line: "Update a panel or runbook added from the shared list to the newer version it lists, as Update on its row does, the same listed add install_plugin starts: a runbook always asks on its card first, a panel only when what it reaches changes. args is [id], a panel's id from this value's panels or an added runbook's id from runbook's value, each with update naming the newer version. The answer's went is asking with the card's id, in, or refused.",
    readValue: addedPanelsValue,
    answers: (result) => {
      const answer = result as AddedUpdateAnswer | null;
      if (!answer) return {};
      return answer.went === "asking"
        ? { went: answer.went, card: answer.card }
        : { went: answer.went };
    },
    did: (args, result, before) => {
      const went = (result as AddedUpdateAnswer | null)?.went;
      const title = addedTitle(before, args[0]);
      // i18n-exempt: an Activity line, written in the project's own language
      if (went === "asking") return `asked to update ${title} to its newer listed version`;
      // i18n-exempt: an Activity line, written in the project's own language
      return went === "in" ? `updated ${title} to its newer listed version` : null;
    },
  }),
  "added-turn-on": wordsLine("inf:settings:added:turn-on", {
    area: "panels",
    current: "inf:settings:added-panels:get",
    offerReads: "inf:settings:runbooks:get",
    line: "Turn back on a panel or runbook added from the shared list that the list withdrew as harmful, as Turn back on on its row or its card does: it serves again, and stays on while the list still calls it harmful. args is [id], a panel's id from this value's panels with stopped, or an added runbook's id from runbook's value whose added says stopped.",
    readValue: addedPanelsValue,
    // The handler answers the same whether or not the item was stopped.
    did: (args, _result, before) => {
      const panel = addedPanel(before, args[0]);
      if (panel && !panel.added.stopped) return null;
      // i18n-exempt: an Activity line, written in the project's own language
      return `turned back on ${addedTitle(before, args[0])}, which the shared list withdrew as harmful`;
    },
    says: (value, current, also) => {
      const item = stoppedItem(current, also, argAt(value, 0));
      // i18n-exempt: a readback served to the first mate, written in the project's own language
      return item
        ? `This serves the ${item.kind} ${item.title} again, which the shared list withdrew as harmful, and it stays on while the list still says so.`
        : "This names nothing the shared list withdrew as harmful, so nothing would change.";
    },
  }),
  "browser-ask-answer": wordsLine("inf:browser:ask", {
    area: "integrations",
    current: "inf:browser:sign-ins",
    line: "Answer a task browser's question, as its Allow or Not now does. args is [taskId, handle, askNumber, answer]: the handle {session, generation} and the ask number (ask.id) are those the app_state read tasks.browser gives for that task's id, while the captain holds its browser and its page asks.",
    did: (args) => `answered a task browser's question on task ${asName(args[0])}`,
  }),
  "browser-sign-ins-automatic": wordsLine("inf:browser:sign-ins:automatic", {
    area: "integrations",
    current: "inf:browser:sign-ins",
    line: "Choose whether a site's kept sign-in is used automatically in task browsers, as its switch does. args is [site, id, automatic] (a computer's deviceId may follow), with site and id from this value's signIns or a computer's.",
    readValue: signInsValue,
    reverse: (value, before) => {
      const site = argAt(value, 0);
      const id = argAt(value, 1);
      const device = argAt(value, 3);
      const list = device
        ? (
            before.computers as
              | { deviceId: string; signIns: { site: string; id?: string; automatic: boolean }[] }[]
              | undefined
          )?.find((computer) => computer.deviceId === device)?.signIns
        : (before.signIns as { site: string; id?: string; automatic: boolean }[] | undefined);
      const was = list?.find((entry) => entry.site === site && entry.id === id);
      return was
        ? { args: device ? [site, id, was.automatic, device] : [site, id, was.automatic] }
        : null;
    },
    did: (args) =>
      `${args[2] === true ? "turned on" : "turned off"} automatic use of the kept sign-in for ${asName(args[0])}`,
  }),
  "recommendation-tool-set": wordsLine("inf:accounts:recommendation-tool", {
    area: "intelligence",
    current: "inf:accounts:use-when:read",
    line: 'Choose the tool that recommends which account to use, as Settings → Intelligence does. args is [{kind: "none"}], [{kind: "http", url, allowPlainHttp}] or [{kind: "command", path}]. A program it names runs as the captain, and an address receives each request, so the captain\'s words must give it whole.',
    readValue: (current) => ({
      tool: (current as { recommendationTool?: unknown }).recommendationTool ?? { kind: "none" },
    }),
    reverse: (_value, before) => (before.tool ? { args: [before.tool] } : null),
    did: (args) => `chose ${describeTool(args[0])} as the recommendation tool`,
    says: (value) =>
      `This makes ${describeTool(argAt(value, 0))} the recommendation tool, which receives each account recommendation request.`,
  }),
  "command-crew-set": wordsLine("inf:integrations:command-crew:set", {
    area: "integrations",
    current: "inf:integrations:command-crew:get",
    line: "Let crewmates use the Infinitary command, or stop them, as its switch does. args is [true | false].",
    readValue: (current) => ({ on: (current as { on?: boolean }).on === true }),
    reverse: (_value, before) => (typeof before.on === "boolean" ? { args: [before.on] } : null),
    did: (args) => `${args[0] === true ? "let" : "stopped"} crewmates use the Infinitary command`,
  }),
  "allowance-reader-set": wordsLine("inf:accounts:allowance-reader", {
    area: "intelligence",
    current: "inf:accounts:list",
    offerReads: "inf:devices:sign-ins",
    line: "Set the command Infinitary runs every five minutes to read an account's allowance, as its Save does, or clear it with null. args is [accountId, command | null], with accountId from this value's accounts; for another computer add its deviceId as a third argument and take the accountId from that computer's signedIn in device-sign-in's value. It runs a program on that computer, so the captain's words must give the command whole.",
    readValue: accountsValue,
    did: (args, _result, before) =>
      // i18n-exempt: an Activity line, written in the project's own language
      `${args[1] === null ? "cleared" : "set"} the allowance reader of ${accountLabel(before, args[0])}`,
    says: (value, current, also) => {
      const account = readerAccount(current, also, argAt(value, 2), argAt(value, 0));
      const computer = readerComputer(also, argAt(value, 2));
      // i18n-exempt: a readback served to the first mate, written in the project's own language
      return argAt(value, 1) === null
        ? `This stops the command that reads the allowance of ${account} on ${computer}.`
        : `This runs the command ${JSON.stringify(argAt(value, 1))} every five minutes on ${computer} to read the allowance of ${account}.`;
    },
  }),
  "allowance-reader-check": wordsLine("inf:accounts:allowance-reader-check", {
    area: "intelligence",
    current: "inf:devices:list",
    line: "Run an allowance reader's command once and say what it read, as Check now does; it saves nothing. args is [command] (a deviceId from device-update-app's computers may follow).",
    readValue: computersOf,
    did: (args, _result, before) =>
      `checked an allowance reader on ${computerName(before, args[1])}`,
    says: (value, current) =>
      `This runs the command ${JSON.stringify(argAt(value, 0))} once on ${computerName(current, argAt(value, 1))}.`,
  }),
  "connector-pause": wordsLine("inf:connector:pause", {
    area: "integrations",
    current: "inf:integrations:list",
    line: "Pause or resume a connected program, as its Pause does. args is [name, true | false]. Words that came through a connected program never run this.",
    readValue: connectorsValue,
    reverse: (value, before) => {
      const name = argAt(value, 0);
      const was = (before.services as { name: string; paused: boolean }[] | undefined)?.find(
        (service) => service.name === name,
      );
      return was ? { args: [name, was.paused] } : null;
    },
    // The handler answers the whole view whether or not the program was there
    // or already stood so, so Activity says it only for a program that changed.
    did: (args, _result, before) => {
      const row = connectorRow(before, args[0]);
      // i18n-exempt: an Activity line, written in the project's own language
      return row !== undefined && (row.paused === true) !== (args[1] === true)
        ? `${args[1] === true ? "paused" : "resumed"} the connected program ${asName(args[0])}`
        : null;
    },
  }),
  "connector-allowed": wordsLine("inf:connector:allowed", {
    area: "integrations",
    current: "inf:integrations:list",
    line: "Tick or clear one thing a connected program may do, as its ticks in Settings do: args is [name, tick] with tick {ability, on}, {grant, on}, {project}, {asks}, or {everything}. Words that came through a connected program never run this.",
    readValue: connectorsValue,
    reverse: connectorTickReverse,
    did: (args, result, before) => {
      const was = connectorRow(before, args[0]);
      const now = connectorRow(result, args[0]);
      // i18n-exempt: an Activity line, written in the project's own language
      return was && now && JSON.stringify(was) !== JSON.stringify(now)
        ? `changed what the connected program ${asName(args[0])} may do`
        : null;
    },
  }),
  "connector-remove": wordsLine("inf:connector:remove", {
    area: "integrations",
    current: "inf:integrations:list",
    line: "Remove a connected program, as its Remove does. args is [name]. Words that came through a connected program never run this.",
    readValue: connectorsValue,
    did: (args, _result, before) =>
      connectorRow(before, args[0]) ? `removed the connected program ${asName(args[0])}` : null,
    says: (value) =>
      `This removes the connected program ${asName(argAt(value, 0))} and what you ticked for it.`,
  }),
  "card-commands": wordsLine("inf:card-commands:set", {
    area: "general",
    current: "inf:card-commands:get",
    line: 'Turn Run card commands from any window on or off, or pick the terminal a computer opens a card\'s command in, as Settings, Devices, Card commands does. args is [{"on": true | false}] or [{"computer": <device id or this-mac>, "terminal": "herdr" | "wezterm" | "iterm" | "system"}]; a computer lists the terminals it has under installed. On, a step card that declares a command shows Run on a computer in every window and phone and the press runs it at once, with no Return.',
    readValue: (current) => {
      const view = current as { on?: boolean; computers?: { id: string; terminal?: string }[] };
      return {
        on: view.on !== false,
        terminals: Object.fromEntries((view.computers ?? []).map((c) => [c.id, c.terminal])),
      };
    },
    reverse: (value, before) => {
      const change = argAt(value, 0) as { on?: boolean; computer?: string } | undefined;
      if (typeof change?.on === "boolean")
        return typeof before.on === "boolean" ? { args: [{ on: before.on }] } : null;
      const terminal = change?.computer
        ? (before.terminals as Record<string, string | undefined> | undefined)?.[change.computer]
        : undefined;
      return change?.computer && terminal
        ? { args: [{ computer: change.computer, terminal }] }
        : null;
    },
    did: (args, _result, before) => {
      const change = args[0] as { on?: boolean; computer?: string; terminal?: string } | undefined;
      if (!change) return null;
      if (typeof change.on === "boolean")
        return (before as { on?: boolean } | null)?.on === change.on
          ? null
          : // i18n-exempt: an Activity line, written in the project's own language
            `turned ${change.on ? "on" : "off"} Run card commands from any window`;
      // i18n-exempt: an Activity line, written in the project's own language
      return `set the terminal for card commands on ${asName(change.computer)} to ${asName(change.terminal)}`;
    },
  }),
  "connector-zoom": wordsLine("inf:connector:zoom:set", {
    area: "integrations",
    current: "inf:connector:zoom:get",
    line: "Let connected programs zoom Infinitary's windows, or stop them, as Let programs zoom your windows does. args is [true | false]. Words that came through a connected program never run this.",
    readValue: (current) => ({ on: (current as { on?: boolean }).on !== false }),
    reverse: (_value, before) => (typeof before.on === "boolean" ? { args: [before.on] } : null),
    // The handler answers the switch whether or not it moved, so Activity says it only when it did.
    did: (args, _result, before) =>
      (before as { on?: boolean } | null)?.on === args[0]
        ? null
        : // i18n-exempt: an Activity line, written in the project's own language
          `${args[0] === true ? "let" : "stopped"} connected programs zoom Infinitary's windows`,
  }),
  "connector-moves": wordsLine("inf:connector:moves:set", {
    area: "integrations",
    current: "inf:connector:moves:get",
    line: "Let connected programs open, read and scroll what Infinitary's screens show, or stop them, as Let programs move what your screens show does. args is [true | false]. Words that came through a connected program never run this.",
    readValue: (current) => ({ on: (current as { on?: boolean }).on !== false }),
    reverse: (_value, before) => (typeof before.on === "boolean" ? { args: [before.on] } : null),
    did: (args, _result, before) =>
      (before as { on?: boolean } | null)?.on === args[0]
        ? null
        : // i18n-exempt: an Activity line, written in the project's own language
          `${args[0] === true ? "let" : "stopped"} connected programs move what Infinitary's screens show`,
  }),
  "connector-batch": wordsLine("inf:connector:batch:set", {
    area: "integrations",
    current: "inf:connector:batch:get",
    line: "Let connected programs read and finish many cards in one call, or stop them, as Let programs read and finish many cards at once does. args is [true | false]. Words that came through a connected program never run this.",
    readValue: (current) => ({ on: (current as { on?: boolean }).on !== false }),
    reverse: (_value, before) => (typeof before.on === "boolean" ? { args: [before.on] } : null),
    did: (args, _result, before) =>
      (before as { on?: boolean } | null)?.on === args[0]
        ? null
        : // i18n-exempt: an Activity line, written in the project's own language
          `${args[0] === true ? "let" : "stopped"} connected programs read and finish many cards in one call`,
  }),
  "connector-usage": wordsLine("inf:connector:usage:set", {
    area: "integrations",
    current: "inf:connector:usage:get",
    line: "Serve the crew and account use read (the usage tool, the usage command and usage.json), or stop it, as Crew and account use does. args is [true | false]. Words that came through a connected program never run this.",
    readValue: (current) => ({ on: (current as { on?: boolean }).on !== false }),
    reverse: (_value, before) => (typeof before.on === "boolean" ? { args: [before.on] } : null),
    did: (args, _result, before) =>
      (before as { on?: boolean } | null)?.on === args[0]
        ? null
        : // i18n-exempt: an Activity line, written in the project's own language
          `${args[0] === true ? "served" : "stopped serving"} the crew and account use read`,
  }),
  "connector-accounts": wordsLine("inf:connector:account-setup:set", {
    area: "integrations",
    current: "inf:connector:account-setup:get",
    line: "Let the infinitary-axi account command and connected programs set up accounts (add, edit, test and remove them, and a program's add_connection), or stop them, as Set up accounts does. args is [true | false]. Words that came through a connected program never run this.",
    readValue: (current) => ({ on: (current as { on?: boolean }).on !== false }),
    reverse: (_value, before) => (typeof before.on === "boolean" ? { args: [before.on] } : null),
    did: (args, _result, before) =>
      (before as { on?: boolean } | null)?.on === args[0]
        ? null
        : // i18n-exempt: an Activity line, written in the project's own language
          `${args[0] === true ? "let" : "stopped"} the command and connected programs set up accounts`,
  }),
  "connector-answer-link": wordsLine("inf:connector:answer-link", {
    area: "integrations",
    current: "inf:integrations:list",
    line: 'End a client\'s answer page key, as its Remove does. args is [name, "remove"]. Making or copying a key stays in Settings, since the key travels in its address.',
    readValue: connectorsValue,
    refuses: answerLinkRefusal,
    // i18n-exempt: an Activity line, written in the project's own language
    did: (args, _result, before) =>
      (connectorRow(before, args[0]) as { answerLink?: boolean } | undefined)?.answerLink === true
        ? `ended the answer page key of ${asName(args[0])}`
        : null,
  }),
  "integration-forget-place": wordsLine("inf:integrations:forget-place", {
    area: "integrations",
    current: "inf:integrations:places",
    line: "Forget a place an integration action was allowed to reach, as its Forget does. args is [integration, action, scope], each from this value's places.",
    readValue: placesValue,
    did: (args, _result, before) =>
      (
        before as { places?: { integration: string; action: string; scope: string }[] } | null
      )?.places?.some(
        (place) =>
          place.integration === args[0] && place.action === args[1] && place.scope === args[2],
      )
        ? `forgot a place for ${asName(args[0])}`
        : null,
  }),
  // The check, cancel and discover steps of a sign-in the captain started: each
  // carries a draft's or an account's id, never a key or a code.
  "sign-in-cancel": wordsLine("inf:auth:cancel", {
    area: "intelligence",
    current: null,
    line: "Cancel the account sign-in the captain started, as its Cancel does. args is [] or [signInId]. It starts nothing and takes no code.",
    did: () => "cancelled a sign-in",
  }),
  "custom-connection-check": wordsLine("inf:accounts:custom:check", {
    area: "intelligence",
    current: "inf:accounts:custom:list",
    line: "Check the draft custom connection the captain saved, as its Check does. args is [draftId, modelId] (a deviceId may follow), with the draftId from this value's connections. The key was typed in Settings; none passes here.",
    readValue: customConnectionsValue,
    did: (args, _result, before) => `checked the custom connection ${customLabel(before, args[0])}`,
  }),
  "custom-connection-recheck": wordsLine("inf:accounts:custom:recheck", {
    area: "intelligence",
    current: "inf:accounts:custom:list",
    line: "Check a saved custom connection again, as its Check again does. args is [accountId] (a deviceId may follow), with the accountId from this value's connections.",
    readValue: customConnectionsValue,
    did: (args, _result, before) =>
      `checked the custom connection ${customLabel(before, args[0])} again`,
  }),
  "custom-connection-discover": wordsLine("inf:accounts:custom:discover", {
    area: "intelligence",
    current: "inf:accounts:custom:list",
    line: "List the models a draft custom connection's server offers, as its Fetch does. args is [draftId] (a deviceId may follow), with the draftId from this value's connections. The answer's models are the ids it offers.",
    readValue: customConnectionsValue,
    did: (args, _result, before) =>
      `listed the models of the custom connection ${customLabel(before, args[0])}`,
  }),
  "custom-connection-cancel": wordsLine("inf:accounts:custom:cancel", {
    area: "intelligence",
    current: "inf:accounts:custom:list",
    line: "Cancel a draft custom connection, as its Cancel does. args is [draftId] (a deviceId may follow), with the draftId from this value's connections.",
    readValue: customConnectionsValue,
    did: (args, _result, before) =>
      `cancelled the custom connection ${customLabel(before, args[0])}`,
  }),
  "forge-sign-in-cancel": wordsLine("inf:forges:cancel", {
    area: "integrations",
    current: null,
    line: "Cancel a GitHub or GitLab sign-in the captain started on this computer, as its Cancel does. args is [] (a deviceId may follow).",
    did: () => "cancelled a code host sign-in",
  }),
  "integration-sign-in-cancel": wordsLine("inf:integrations:sign-in-cancel", {
    area: "integrations",
    current: null,
    line: "Cancel an integration sign-in the captain started, as its Cancel does. args is [] or [{attempt}].",
    did: () => "cancelled an integration sign-in",
  }),
  "device-sign-in-cancel": wordsLine("inf:devices:sign-in:cancel", {
    area: "intelligence",
    current: "inf:devices:sign-ins",
    line: "Cancel an account sign-in the captain started on a computer that runs work, as its Cancel does. args is [signInId], the signInId of a running sign-in in this value's signIns, which names its computer and provider.",
    readValue: runningSignIns,
    did: (args, _result, before) => {
      const flow = (before as DeviceSignIns[] | null)
        ?.flatMap((device) => (device.flows ?? []).map((flow) => ({ device, flow })))
        .find(({ flow }) => flow.signInId === args[0]);
      // i18n-exempt: an Activity line, written in the project's own language
      return flow
        ? `cancelled a sign-in on ${signInPlace(flow.device).label}`
        : "cancelled a sign-in on a computer";
    },
  }),
  "device-custom-connection-check": wordsLine("inf:devices:custom:check", {
    area: "intelligence",
    current: "inf:devices:list",
    line: "Check a draft custom connection on a computer that runs work. args is [deviceId, draftId, modelId], with the deviceId from this value's computers; the draftId is the one Settings shows for that computer's draft. No key passes here.",
    readValue: computersOf,
    did: (args, _result, before) =>
      `checked a custom connection on ${computerName(before, args[0])}`,
  }),
  "device-custom-connection-recheck": wordsLine("inf:devices:custom:recheck", {
    area: "intelligence",
    current: "inf:devices:list",
    line: "Check a saved custom connection again on a computer that runs work. args is [deviceId, accountId], with the deviceId from this value's computers.",
    readValue: computersOf,
    did: (args, _result, before) =>
      `checked a custom connection again on ${computerName(before, args[0])}`,
  }),
  "device-custom-connection-discover": wordsLine("inf:devices:custom:discover", {
    area: "intelligence",
    current: "inf:devices:list",
    line: "List a draft custom connection's models from a computer that runs work. args is [deviceId, draftId], with the deviceId from this value's computers. The answer's models are the ids it offers.",
    readValue: computersOf,
    did: (args, _result, before) =>
      `listed a custom connection's models on ${computerName(before, args[0])}`,
  }),
  "device-custom-connection-cancel": wordsLine("inf:devices:custom:cancel", {
    area: "intelligence",
    current: "inf:devices:list",
    line: "Cancel a draft custom connection on a computer that runs work. args is [deviceId, draftId], with the deviceId from this value's computers.",
    readValue: computersOf,
    did: (args, _result, before) =>
      `cancelled a custom connection on ${computerName(before, args[0])}`,
  }),
} as const satisfies Record<string, ActionLine>;

/** The accounts by the id a request takes. */
function accountsValue(current: unknown): Record<string, unknown> {
  return {
    accounts: (Array.isArray(current) ? (current as { id: string; label: string }[]) : []).map(
      ({ id, label }) => ({ id, label }),
    ),
  };
}

function accountLabel(current: unknown, id: unknown): string {
  const row = Array.isArray(current)
    ? (current as { id: string; label: string }[]).find((entry) => entry.id === id)
    : undefined;
  // i18n-exempt: a readback served to the first mate, written in the project's own language
  return row ? row.label : "an account I could not name";
}

/** Each sign-in running on a computer that runs work: its id, computer and provider, never its link or prompt. */
function runningSignIns(current: unknown): Record<string, unknown> {
  return {
    signIns: ((current as DeviceSignIns[] | null) ?? []).flatMap((device) =>
      (device.flows ?? [])
        .filter((flow) => flow.phase === "running")
        .map((flow) => ({
          signInId: flow.signInId,
          computer: signInPlace(device).label,
          provider: flow.providerId,
        })),
    ),
  };
}

/** The account an allowance reader line names, on this computer or on the one `deviceId` names. */
function readerAccount(
  current: unknown,
  computers: unknown,
  deviceId: unknown,
  accountId: unknown,
): string {
  if (deviceId === undefined || deviceId === RUNS_ON_THIS_MAC || deviceId === "here")
    return accountLabel(current, accountId);
  const device = (computers as DeviceSignIns[] | null)?.find(
    (entry) => entry.deviceId === deviceId,
  );
  return accountLabel(device?.signIns?.accounts, accountId);
}

/** The computer an allowance reader line names, as Settings words it. */
function readerComputer(computers: unknown, deviceId: unknown): string {
  if (deviceId === undefined || deviceId === RUNS_ON_THIS_MAC || deviceId === "here")
    return HERE.this;
  const device = (computers as DeviceSignIns[] | null)?.find(
    (entry) => entry.deviceId === deviceId,
  );
  // i18n-exempt: a readback served to the first mate, written in the project's own language
  return device ? signInPlace(device).label : "a computer I could not name";
}

/** Each saved place, by the three parts a Forget sends back. */
function placesValue(current: unknown): Record<string, unknown> {
  const places = (
    current as { places?: { integration: string; action: string; scope: string; words: string }[] }
  ).places;
  return {
    places: (places ?? []).map(({ integration, action, scope, words }) => ({
      integration,
      action,
      scope,
      words,
    })),
  };
}

/** The saved connections and drafts, by the id each request takes. */
function customConnectionsValue(current: unknown): Record<string, unknown> {
  return {
    connections: (Array.isArray(current)
      ? (current as { draftId?: string; accountId?: string; label: string }[])
      : []
    ).map((row) => ({
      id: row.draftId ?? row.accountId,
      draft: row.draftId !== undefined,
      label: row.label,
    })),
  };
}

function customLabel(current: unknown, id: unknown): string {
  const row = Array.isArray(current)
    ? (current as { draftId?: string; accountId?: string; label: string }[]).find(
        (entry) => (entry.draftId ?? entry.accountId) === id,
      )
    : undefined;
  // i18n-exempt: an Activity line or a readback served to the first mate, written in the project's own language
  return row ? row.label : "a connection I could not name";
}

/** A recommendation tool as a person says it: the whole command or address. */
function describeTool(tool: unknown): string {
  const row = (tool ?? {}) as {
    kind?: string;
    url?: string;
    path?: string;
    allowPlainHttp?: boolean;
  };
  // i18n-exempt: an Activity line or a readback served to the first mate, written in the project's own language
  if (row.kind === "command") return `the program ${JSON.stringify(row.path)}`;
  // i18n-exempt: an Activity line or a readback served to the first mate, written in the project's own language
  if (row.kind === "http")
    return `the address ${JSON.stringify(row.url)}${row.allowPlainHttp ? " (plain http allowed)" : ""}`;
  // i18n-exempt: an Activity line or a readback served to the first mate, written in the project's own language
  return "no tool";
}

/** Each hook by the id and fingerprint its request takes, with the command and files it runs. */
function hooksValue(current: unknown): Record<string, unknown> {
  const view = current as HooksView;
  return {
    enabled: view.enabled,
    hooks: view.rows.map(({ hook, state }) => ({
      id: hook.id,
      fingerprint: hook.fingerprint,
      event: hook.event,
      matcher: hook.matcher,
      command: hook.command,
      files: hook.files.map((file) => file.path),
      state: hook.notRun ? "not-run" : state,
    })),
    written: view.written.map(({ id, event, matcher, command }) => ({
      id,
      event,
      matcher,
      command,
    })),
  };
}

type HookShown = { event: string; matcher: string; command: string; files?: { path: string }[] };

// i18n-exempt: readbacks and Activity lines served to the first mate, written in the project's own language
const HOOK_WORDS = {
  /** The whole command, when it runs and the files it names. */
  runs: ({ event, matcher, command, files = [] }: HookShown) =>
    `the command ${JSON.stringify(command)} ${event === "PreToolUse" ? "before" : "after"} every crewmate call${
      matcher ? ` matching ${JSON.stringify(matcher)}` : ""
    }${files.length > 0 ? `, with the files ${files.map((file) => file.path).join(", ")}` : ""}`,
  none: "This names no change to your hooks.",
  gone: "This names a hook that is gone or changed since it was read, so nothing would run.",
  enable: "This turns Hooks on, so each hook you turned on runs at the crewmate calls it matches.",
  disable: "This turns Hooks off, so none of your hooks runs at a crewmate call.",
  write: (runs: string) => `This writes a hook, off until you turn it on, that runs ${runs}.`,
  on: (runs: string) => `This runs ${runs}.`,
  off: (runs: string) => `This stops running ${runs}.`,
  unwrite: (runs: string) => `This deletes the hook you wrote, which runs ${runs}.`,
  did: {
    enable: "turned Hooks on",
    disable: "turned Hooks off",
    write: "wrote a hook",
    on: "turned on a hook",
    off: "turned off a hook",
    unwrite: "deleted a hook",
  },
  that: (command: string) => ` that runs ${JSON.stringify(command)}`,
};

/** The row a change names. A hook to turn on is the one at that fingerprint, since the home refuses any other. */
function hookNamed(change: HooksChange, current: unknown): HookShown | undefined {
  const view = current as HooksView | null;
  if (change.kind === "unwrite") return view?.written.find((hook) => hook.id === change.id);
  if (change.kind === "write") return change.hook;
  if (change.kind === "enabled") return undefined;
  const row = view?.rows.find(({ hook }) => hook.id === change.id);
  if (change.kind === "on")
    return row?.hook.fingerprint === change.fingerprint ? row.hook : undefined;
  return row?.approved ?? row?.hook;
}

function hookSays(change: HooksChange | undefined, current: unknown): string {
  if (change === undefined) return HOOK_WORDS.none;
  if (change.kind === "enabled") return change.enabled ? HOOK_WORDS.enable : HOOK_WORDS.disable;
  const hook = hookNamed(change, current);
  return hook ? HOOK_WORDS[change.kind](HOOK_WORDS.runs(hook)) : HOOK_WORDS.gone;
}

function hookDid(change: HooksChange, before: unknown): string {
  if (change.kind === "enabled")
    return change.enabled ? HOOK_WORDS.did.enable : HOOK_WORDS.did.disable;
  const hook = hookNamed(change, before);
  return `${HOOK_WORDS.did[change.kind]}${hook ? HOOK_WORDS.that(hook.command) : ""}`;
}

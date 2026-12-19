import { z } from "zod";
import type { ActionLine } from "./actions";
import { HERE } from "./deviceNames";
import { type DeviceView, deviceWords } from "./devices";
import type { HooksView } from "./hooks";
import { type CoreInvokeChannel, invokeContract } from "./ipc";
import { RUNS_ON_THIS_MAC } from "./repos";
import { type DeviceSignIns, signInPlace } from "./signIns";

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
 * Four buttons stay outside, each with its ground in `actionCoverage.ts`: a
 * device's signed secret decision, the window's own update hold, and the two
 * resets whose system confirmation only the person at the computer gives.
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
    answers: plainAnswer,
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

type SwitchRow = { id: string; allowed: boolean };

/** A list of services with one switch each, as Web search and Image generation show it. */
function switchRowsValue(current: unknown): Record<string, unknown> {
  return {
    rows: ((current as { rows?: SwitchRow[] }).rows ?? []).map((row) => ({
      id: row.id,
      allowed: row.allowed,
    })),
  };
}

/** The switch that puts one row of such a list back as it stood. */
function switchRowReverse(value: Record<string, unknown>, before: Record<string, unknown>) {
  const row = argAt(value, 0);
  const was = (before.rows as SwitchRow[] | undefined)?.find((entry) => entry.id === row);
  return was ? { args: [row, was.allowed] } : null;
}

/**
 * What the Hooks row shows of each hook: its command whole and the paths of
 * the files it names, never their contents, with the id and fingerprint
 * Turn on names.
 */
function hooksValue(current: unknown): Record<string, unknown> {
  const view = (current ?? {}) as Partial<HooksView>;
  return {
    enabled: view.enabled === true,
    hooks: (view.rows ?? []).map(({ hook, state }) => ({
      id: hook.id,
      source: hook.source,
      ...(hook.project ? { project: hook.project.name } : {}),
      event: hook.event,
      matcher: hook.matcher,
      command: hook.command,
      files: hook.files.map((file) => file.path),
      fingerprint: hook.fingerprint,
      state: hook.notRun ? "not-run" : state,
    })),
    written: (view.written ?? []).map(({ id, event, matcher, command }) => ({
      id,
      event,
      matcher,
      command,
    })),
    ...(view.managedOnly ? { managedOnly: true } : {}),
  };
}

type HooksChangeAsked = {
  kind?: string;
  id?: string;
  enabled?: boolean;
  hook?: { event?: string; matcher?: string; command?: string };
};

// i18n-exempt: part of a readback served to the first mate, written in the project's own language
const hookWhen = (event: unknown, matcher: unknown) =>
  `${event === "PostToolUse" ? "after" : "before"} every crewmate call${
    typeof matcher === "string" && matcher !== "" ? ` matching ${JSON.stringify(matcher)}` : ""
  }`;

/** The readback for a change to the Hooks row: what will run, whole, or what stops. */
function hookSays(change: unknown, current: unknown): string {
  const asked = (change ?? {}) as HooksChangeAsked;
  const view = (current ?? {}) as Partial<HooksView>;
  const found = view.rows?.find((row) => row.hook.id === asked.id)?.hook;
  const written = view.written?.find((hook) => hook.id === asked.id);
  // i18n-exempt: a readback served to the first mate, written in the project's own language
  switch (asked.kind) {
    case "enabled":
      return asked.enabled === true
        ? "This turns Hooks on, so each hook you turned on runs again at the crewmate calls it matches."
        : "This turns Hooks off, so none of your hooks runs until Hooks is on again.";
    case "on":
      if (!found) return "This turns on a hook the list does not hold now, which the app refuses.";
      return `This turns on the hook that runs the command ${JSON.stringify(found.command)} ${hookWhen(found.event, found.matcher)}, as you${
        found.files.length > 0
          ? `, with the files ${found.files.map((file) => file.path).join(", ")}`
          : ""
      }. It keeps a copy of the command and those files as they read now.`;
    case "off":
      return found
        ? `This turns off the hook that runs ${JSON.stringify(found.command)}.`
        : `This turns off the hook ${String(asked.id)}.`;
    case "write":
      return `This adds a hook that runs the command ${JSON.stringify(asked.hook?.command)} ${hookWhen(asked.hook?.event, asked.hook?.matcher)}, as you, once you turn it on.`;
    default:
      return written
        ? `This removes the hook written in Settings that runs ${JSON.stringify(written.command)}.`
        : `This removes the hook written in Settings ${String(asked.id)}.`;
  }
}

/** The Activity line for a change to the Hooks row, naming the hook by its command. */
function hookDid(change: unknown, before: unknown): string {
  const asked = (change ?? {}) as HooksChangeAsked;
  const view = (before ?? {}) as Partial<HooksView>;
  const command =
    view.rows?.find((row) => row.hook.id === asked.id)?.hook.command ??
    view.written?.find((hook) => hook.id === asked.id)?.command;
  const named = command === undefined ? String(asked.id) : JSON.stringify(command);
  // i18n-exempt: an Activity line, written in the project's own language
  switch (asked.kind) {
    case "enabled":
      return `turned Hooks ${asked.enabled === true ? "on" : "off"}`;
    case "on":
      return `turned on the hook that runs ${named}`;
    case "off":
      return `turned off the hook that runs ${named}`;
    case "write":
      return `added a hook that runs ${JSON.stringify(asked.hook?.command)}`;
    default:
      return `removed the hook written in Settings that runs ${named}`;
  }
}

/**
 * The change that undoes one: the switch as it stood, or Turn off for a hook
 * just turned on. A hook turned off, written or removed keeps no undo:
 * turning one on again reads back what it runs as it reads then.
 */
function hooksReverse(value: Record<string, unknown>, before: Record<string, unknown>) {
  const asked = (argAt(value, 0) ?? {}) as HooksChangeAsked;
  if (asked.kind === "enabled" && typeof before.enabled === "boolean")
    return { args: [{ kind: "enabled", enabled: before.enabled }] };
  if (asked.kind === "on" && typeof asked.id === "string")
    return { args: [{ kind: "off", id: asked.id }] };
  return null;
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
    back = {
      ability: tick.ability,
      on: was.abilities.includes(String(tick.ability)),
    };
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

// i18n-exempt: served to the first mate, a model, never shown
export const wordsSettingsLines = {
  "update-install": wordsLine("inf:update:install", {
    area: "general",
    current: "inf:update:status",
    line: "Install the update now on this computer, as Settings' Update now does. args is the install request's list: [] for the usual install, or [{…}] with its options. The app restarts; running work is saved first.",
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
    line: "Install the update on the computer that holds the first mate, from the app controlling it, as its Update now does. args is [] or [{…}] with the install options.",
    did: () => "asked the first mate's computer to install the update",
  }),
  "home-update-later": wordsLine("inf:home-update:later", {
    area: "general",
    current: "inf:home-update:status",
    line: "Put off the update on the computer that holds the first mate, as its Update later does. args is [].",
    did: () => "put off the update on the first mate's computer",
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
    readValue: switchRowsValue,
    reverse: switchRowReverse,
    did: (args) =>
      `${args[1] === true ? "allowed" : "turned off"} web search through ${asName(args[0])}`,
  }),
  "image-generation-set": wordsLine("inf:settings:image-generation:set", {
    area: "intelligence",
    current: "inf:settings:image-generation:get",
    line: "Choose whether crewmates make pictures through a service, which sends each picture's request to that company on the captain's plan: turn one on or off, as Settings' Image generation list does. args is [row, true | false] with a row id from this action's current value.",
    readValue: switchRowsValue,
    reverse: switchRowReverse,
    did: (args) =>
      `${args[1] === true ? "allowed" : "turned off"} making pictures through ${asName(args[0])}`,
  }),
  "hooks-change": wordsLine("inf:settings:hooks:change", {
    area: "general",
    current: "inf:settings:hooks:get",
    line: 'Change the captain\'s hooks, as the Hooks row in Settings → General does. args is [change], one of: {kind: "enabled", enabled: true | false}, the row\'s switch; {kind: "on", id, fingerprint}, Turn on for a hook as this value lists it now, which keeps a copy of its command and files; {kind: "off", id}; {kind: "write", hook: {event: "PreToolUse" | "PostToolUse", matcher, command, timeout?}}, which adds a hook to the list, off until turned on; or {kind: "unwrite", id}, which removes one written in Settings. A hook runs its command as the captain before or after every crewmate call it matches, so the captain\'s words must name the hook or give its command whole.',
    readValue: hooksValue,
    reverse: hooksReverse,
    did: (args, _result, before) => hookDid(args[0], before),
    says: (value, current) => hookSays(argAt(value, 0), current),
  }),
  "web-search-remove": wordsLine("inf:settings:web-search:remove", {
    area: "general",
    current: "inf:settings:web-search:get",
    line: "Remove a search service the captain added, with the key kept for it, as its Remove does. args is [service].",
    did: (args) => `removed the ${asName(args[0])} search service`,
    says: (value) =>
      `This removes the ${asName(argAt(value, 0))} search service and the key kept for it.`,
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
      args: z.tuple([
        z.strictObject({
          kind: z.literal("fix"),
          name: z.string().min(1).max(256),
        }),
      ]),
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
  "task-switch-model": wordsLine("inf:task:switch-model", {
    area: "projects",
    current: null,
    line: 'Switch a started task to another model, as the task record\'s Switch model does. args is [taskId, choice], with the task\'s id from the tasks tool: {model} with the model\'s key or {level} with a Difficulty level ("premium", "high", "medium" or "low") waits for its running turn to end; "now", the record\'s Switch now, ends that turn and carries the work on; null, its Keep, ends a switch still waiting.',
    did: (args) =>
      args[1] === null
        ? `kept the model of task ${asName(args[0])}`
        : args[1] === "now"
          ? `switched task ${asName(args[0])} to its new model now`
          : `asked task ${asName(args[0])} to switch to ${asName(Object.values(args[1] as object)[0])}`,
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
              | {
                  deviceId: string;
                  signIns: { site: string; id?: string; automatic: boolean }[];
                }[]
              | undefined
          )?.find((computer) => computer.deviceId === device)?.signIns
        : (before.signIns as { site: string; id?: string; automatic: boolean }[] | undefined);
      const was = list?.find((entry) => entry.site === site && entry.id === id);
      return was
        ? {
            args: device ? [site, id, was.automatic, device] : [site, id, was.automatic],
          }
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
  "connector-zoom": wordsLine("inf:connector:zoom:set", {
    area: "integrations",
    current: "inf:connector:zoom:get",
    line: "Let connected programs zoom Infinitary's windows, or stop them, as Let programs zoom your windows does. args is [true | false]. Words that came through a connected program never run this.",
    readValue: (current) => ({
      on: (current as { on?: boolean }).on !== false,
    }),
    reverse: (_value, before) => (typeof before.on === "boolean" ? { args: [before.on] } : null),
    // The handler answers the switch whether or not it moved, so Activity says it only when it did.
    did: (args, _result, before) =>
      (before as { on?: boolean } | null)?.on === args[0]
        ? null
        : // i18n-exempt: an Activity line, written in the project's own language
          `${args[0] === true ? "let" : "stopped"} connected programs zoom Infinitary's windows`,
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
        before as {
          places?: { integration: string; action: string; scope: string }[];
        } | null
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
    current as {
      places?: {
        integration: string;
        action: string;
        scope: string;
        words: string;
      }[];
    }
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

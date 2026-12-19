import { z } from "zod";
import type { ActionLine } from "./actions";
import { type CoreInvokeChannel, invokeContract } from "./ipc";

/**
 * The Settings buttons that were the captain's click alone (consents and acts
 * that cannot be undone), as lines their typed words run once the host has
 * checked the words are theirs (primitives/app-actions.md, "Your words"). Each
 * is the button's own request: its value is that request's argument list, read
 * by the channel's own schema, so the line can never accept what the button
 * would not.
 *
 * Four buttons stay outside, each with its ground in `actionCoverage.ts`: a
 * device's signed secret decision, the window's own update hold, and the two
 * resets whose system confirmation only the person at the computer gives.
 */

/** The request a line sends: the channel's own argument list. */
function argsOf(channel: CoreInvokeChannel) {
  return z.strictObject({ args: invokeContract[channel].request });
}

/** The few plain fields of a channel's answer the first mate may be told; never an address, key or list. */
function plainAnswer(result: unknown): Record<string, unknown> {
  if (typeof result !== "object" || result === null) return {};
  const answer: Record<string, unknown> = {};
  for (const key of ["ok", "text", "asked", "refused"] as const) {
    const value = (result as Record<string, unknown>)[key];
    if (typeof value === "boolean" || (typeof value === "string" && value.length <= 600))
      answer[key] = value;
  }
  return answer;
}

/** A channel that answered it did nothing leaves no success line. */
function failed(result: unknown): boolean {
  return (result as { ok?: unknown } | null)?.ok === false;
}

type WordsLineSpec = {
  area: ActionLine["area"];
  /** The read the line's value comes from, so the first mate can name what it acts on. */
  current: CoreInvokeChannel;
  line: string;
  /** The Activity line, from the request. */
  did: (args: readonly unknown[]) => string;
  /** The readback for an act that cannot be undone, from the value as the first mate passed it. */
  says?: (value: Record<string, unknown>) => string;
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
    value: argsOf(channel),
    line: spec.line,
    toRequest: (v) => v.args as unknown[],
    readValue: spec.readValue ?? (() => ({})),
    trailOf: (args, result) => (failed(result) ? null : { text: spec.did(args) }),
    answers: plainAnswer,
    done: (v) => String(v.text),
    ...(spec.says ? { says: spec.says } : {}),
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

// i18n-exempt: served to the first mate, a model, never shown
export const wordsSettingsLines = {
  "update-install": wordsLine("inf:update:install", {
    area: "general",
    current: "inf:update:status",
    line: "Install the update now on this computer, as Settings' Update now does. args is the install request's list: [] for the usual install, or [{…}] with its options. The app restarts; running work is saved first.",
    did: () => "installed the update",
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
    did: () => "installed the update on the first mate's computer",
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
    line: "Update Infinitary on a computer that runs work, as its row's Update does. args is [deviceId], the id from the devices value (device-update's current value lists them). Its running work stops for a moment and goes on after.",
    did: (args) => `updated the app on computer ${String(args[0])}`,
  }),
  "device-update-later": wordsLine("inf:devices:update-later", {
    area: "general",
    current: "inf:devices:list",
    line: "Put off the update on a computer that runs work, as its row's Later does. args is [deviceId].",
    did: (args) => `put off the update on computer ${String(args[0])}`,
  }),
  "device-carry-on": wordsLine("inf:devices:carry-on", {
    area: "general",
    current: "inf:devices:list",
    line: "Carry a removed computer's tasks on another computer, as Settings → Devices' Carry on does. args is [fromDeviceId, toDeviceId].",
    did: (args) => `carried on the tasks of ${String(args[0])} on ${String(args[1])}`,
  }),
  "device-address-change": wordsLine("inf:devices:change-address", {
    area: "general",
    current: "inf:devices:list",
    line: "Change the address this computer reaches a computer added by its address at, as its Change address does: a look there first keeps the new address only if the same computer answers. args is [deviceId, address].",
    did: (args) => `changed the address of computer ${String(args[0])}`,
  }),
  "device-home-at-cancel": wordsLine("inf:devices:home-at-cancel", {
    area: "general",
    current: "inf:devices:list",
    line: "Stop a look at a computer's address that the captain started, as its Cancel does. args is [address].",
    did: () => "stopped looking at an address",
  }),
  "tailscale-logout": wordsLine("inf:devices:tailscale:logout", {
    area: "general",
    current: "inf:devices:list",
    line: "Sign a computer out of Tailscale, as its Sign out does, which ends the private-network access it gave. args is [] for this computer or [{deviceId}] for another.",
    did: () => "signed a computer out of Tailscale",
    says: () => "This signs the computer out of Tailscale and ends the access it gave.",
  }),
  "home-move-start": wordsLine("inf:home-move:start", {
    area: "general",
    current: "inf:devices:list",
    line: "Move the first mate with its whole record to a computer that runs work, as Move now does after Settings → Devices shows what differs. args is [deviceId] or [deviceId, leave] with what the computer left behind keeps (home-move-leave). It must be in reach and on this version.",
    did: (args) => `moved the first mate to computer ${String(args[0])}`,
    says: (value) =>
      `This moves your first mate and its whole record to computer ${String(argAt(value, 0))}.`,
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
    line: 'Have a computer short of disk space looked into, read only, as the Ready list\'s Look for space to free does. args is [deviceId, "space" | "space-here"].',
    did: (args) => `looked for space on computer ${String(args[0])}`,
  }),
  "keep-home-choose": wordsLine("inf:standby:keep-home", {
    area: "general",
    current: "inf:devices:list",
    line: 'Keep one of two first mates that answer with one number, as Settings → Devices\' Keep this one does. args is ["here"] or [otherHomeDeviceId]; the other stops running your first mate and keeps a copy.',
    did: (args) =>
      args[0] === "here"
        ? "kept this computer's first mate"
        : `kept the first mate on computer ${String(args[0])}`,
    says: (value) =>
      argAt(value, 0) === "here"
        ? "This keeps the first mate on this computer; the other stops running your first mate and keeps a copy."
        : `This keeps the first mate on computer ${String(argAt(value, 0))}; this one stops running your first mate and keeps a copy.`,
  }),
  "web-search-set": wordsLine("inf:settings:web-search:set", {
    area: "general",
    current: "inf:settings:web-search:get",
    line: "Choose where web searches go: turn one service on or off, as Settings' Web search list does. args is [row, true | false] with a row id from this action's current value.",
    readValue: (current) => ({
      rows: ((current as { rows?: { id: string; allowed: boolean }[] }).rows ?? []).map((row) => ({
        id: row.id,
        allowed: row.allowed,
      })),
    }),
    reverse: (value, before) => {
      const row = argAt(value, 0);
      const was = (before.rows as { id: string; allowed: boolean }[] | undefined)?.find(
        (entry) => entry.id === row,
      );
      return was ? { args: [row, was.allowed] } : null;
    },
    did: (args) =>
      `${args[1] === true ? "allowed" : "turned off"} web search through ${String(args[0])}`,
  }),
  "web-search-remove": wordsLine("inf:settings:web-search:remove", {
    area: "general",
    current: "inf:settings:web-search:get",
    line: "Remove a search service the captain added, with the key kept for it, as its Remove does. args is [service].",
    did: (args) => `removed the ${String(args[0])} search service`,
    says: (value) =>
      `This removes the ${String(argAt(value, 0))} search service and the key kept for it.`,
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
    line: 'Pin a Claude token file to an account, or fix a token file\'s name, as Settings\' Claude token folder does. args is [{kind: "pin", account: id | null}] or [{kind: "fix", name}]. The token itself never passes through a message.',
    did: () => "changed the Claude token folder",
    says: () => "This changes which account a Claude token file belongs to.",
  }),
  "kept-files-remove": wordsLine("inf:retention:kept-files:remove", {
    area: "general",
    current: "inf:retention:kept-files:get",
    line: "Remove every closed task's kept working files for good, as Remove kept files does. args is []. kept-files' goes says how many tasks' files that is.",
    did: () => "removed the kept working files",
    says: () =>
      "This removes every closed task's kept working files for good, and it cannot be undone.",
  }),
  "kept-job-forget-now": wordsLine("inf:automation:kept-forget", {
    area: "automation",
    current: "inf:automation:kept",
    line: "Forget a job kept running whose remove did not finish, as its Forget does: it runs nothing, so the job may still run on its computer. args is [id]; try kept-job-remove first.",
    did: () => "forgot a kept job",
    says: () =>
      "This takes the kept job off the list without removing it, so it may still run there.",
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
    line: "Interrupt a crewmate's running turn, as the task record's Interrupt does. args is [taskId].",
    did: (args) => `interrupted task ${String(args[0])}`,
  }),
  "browser-ask-answer": wordsLine("inf:browser:ask", {
    area: "integrations",
    current: "inf:browser:sign-ins",
    line: "Answer a task browser's question, as its Allow or Not now does. args is [taskId, handle, askNumber, answer].",
    did: (args) => `answered a task browser's question on task ${String(args[0])}`,
  }),
  "browser-sign-ins-automatic": wordsLine("inf:browser:sign-ins:automatic", {
    area: "integrations",
    current: "inf:browser:sign-ins",
    line: "Choose whether a site's kept sign-in is used automatically in task browsers, as its switch does. args is the channel's own list, [site, …].",
    did: () => "changed a kept browser sign-in's automatic use",
  }),
  "recommendation-tool-set": wordsLine("inf:accounts:recommendation-tool", {
    area: "intelligence",
    current: "inf:accounts:list",
    line: "Choose the tool that recommends which account to use, as Settings → Intelligence does. args is [tool].",
    did: () => "chose the recommendation tool",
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
    line: "Set the command Infinitary runs every five minutes to read an account's allowance, as its Save does, or clear it with null. args is [accountId, command | null] (a device id may follow). It runs a program on the computer, so the captain's words must give the command whole.",
    did: (args) => (args[1] === null ? "cleared an allowance reader" : "set an allowance reader"),
    says: (value) =>
      argAt(value, 1) === null
        ? "This stops the command that reads the account's allowance."
        : `This runs the command ${JSON.stringify(argAt(value, 1))} every five minutes on this computer.`,
  }),
  "allowance-reader-check": wordsLine("inf:accounts:allowance-reader-check", {
    area: "intelligence",
    current: "inf:accounts:list",
    line: "Run an allowance reader's command once and say what it read, as Check now does; it saves nothing. args is [command] (a device id may follow).",
    did: () => "checked an allowance reader",
    says: (value) =>
      `This runs the command ${JSON.stringify(argAt(value, 0))} once on this computer.`,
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
    did: (args) =>
      `${args[1] === true ? "paused" : "resumed"} the connected program ${String(args[0])}`,
  }),
  "connector-allowed": wordsLine("inf:connector:allowed", {
    area: "integrations",
    current: "inf:integrations:list",
    line: "Tick or clear one thing a connected program may do, as its ticks in Settings do: args is [name, tick] with tick {ability, on}, {grant, on}, {project}, {asks}, or {everything}. Words that came through a connected program never run this.",
    readValue: connectorsValue,
    did: (args) => `changed what the connected program ${String(args[0])} may do`,
  }),
  "connector-remove": wordsLine("inf:connector:remove", {
    area: "integrations",
    current: "inf:integrations:list",
    line: "Remove a connected program, as its Remove does. args is [name]. Words that came through a connected program never run this.",
    readValue: connectorsValue,
    did: (args) => `removed the connected program ${String(args[0])}`,
    says: (value) =>
      `This removes the connected program ${String(argAt(value, 0))} and what you ticked for it.`,
  }),
  "connector-answer-link": wordsLine("inf:connector:answer-link", {
    area: "integrations",
    current: "inf:integrations:list",
    line: 'End a client\'s answer page key, as its Remove does. args is [name, "remove"]. Making or copying a key stays in Settings, since the key travels in its address.',
    readValue: connectorsValue,
    refuses: answerLinkRefusal,
    did: (args) => `ended the answer page key of ${String(args[0])}`,
  }),
  "integration-forget-place": wordsLine("inf:integrations:forget-place", {
    area: "integrations",
    current: "inf:integrations:list",
    line: "Forget a place an integration action was allowed to reach, as its Forget does. args is [integration, action, scope].",
    did: (args) => `forgot a place for ${String(args[0])}`,
  }),
  // The check, cancel and discover steps of a sign-in the captain started: each
  // carries a draft's or an account's id, never a key or a code.
  "sign-in-cancel": wordsLine("inf:auth:cancel", {
    area: "intelligence",
    current: "inf:accounts:list",
    line: "Cancel the account sign-in the captain started, as its Cancel does. args is [] or [signInId]. It starts nothing and takes no code.",
    did: () => "cancelled a sign-in",
  }),
  "custom-connection-check": wordsLine("inf:accounts:custom:check", {
    area: "intelligence",
    current: "inf:accounts:list",
    line: "Check the draft custom connection the captain saved, as its Check does. args is [draftId, modelId] (a device id may follow). The key was typed in Settings; none passes here.",
    did: () => "checked a custom connection",
  }),
  "custom-connection-recheck": wordsLine("inf:accounts:custom:recheck", {
    area: "intelligence",
    current: "inf:accounts:list",
    line: "Check a saved custom connection again, as its Check again does. args is [accountId] (a device id may follow).",
    did: () => "checked a custom connection again",
  }),
  "custom-connection-discover": wordsLine("inf:accounts:custom:discover", {
    area: "intelligence",
    current: "inf:accounts:list",
    line: "List the models a draft custom connection's server offers, as its Fetch does. args is [draftId] (a device id may follow).",
    did: () => "listed a custom connection's models",
  }),
  "custom-connection-cancel": wordsLine("inf:accounts:custom:cancel", {
    area: "intelligence",
    current: "inf:accounts:list",
    line: "Cancel a draft custom connection, as its Cancel does. args is [draftId] (a device id may follow).",
    did: () => "cancelled a custom connection",
  }),
  "forge-sign-in-cancel": wordsLine("inf:forges:cancel", {
    area: "integrations",
    current: "inf:accounts:list",
    line: "Cancel a GitHub or GitLab sign-in the captain started on this computer, as its Cancel does. args is [] (a device id may follow).",
    did: () => "cancelled a code host sign-in",
  }),
  "integration-sign-in-cancel": wordsLine("inf:integrations:sign-in-cancel", {
    area: "integrations",
    current: "inf:integrations:list",
    line: "Cancel an integration sign-in the captain started, as its Cancel does. args is [] or [{attempt}].",
    did: () => "cancelled an integration sign-in",
  }),
  "device-sign-in-cancel": wordsLine("inf:devices:sign-in:cancel", {
    area: "intelligence",
    current: "inf:devices:list",
    line: "Cancel an account sign-in the captain started on a computer that runs work, as its Cancel does. args is [signInId].",
    did: () => "cancelled a sign-in on a computer",
  }),
  "device-custom-connection-check": wordsLine("inf:devices:custom:check", {
    area: "intelligence",
    current: "inf:devices:list",
    line: "Check a draft custom connection on a computer that runs work. args is [deviceId, draftId, modelId]. No key passes here.",
    did: () => "checked a custom connection on a computer",
  }),
  "device-custom-connection-recheck": wordsLine("inf:devices:custom:recheck", {
    area: "intelligence",
    current: "inf:devices:list",
    line: "Check a saved custom connection again on a computer that runs work. args is [deviceId, accountId].",
    did: () => "checked a custom connection again on a computer",
  }),
  "device-custom-connection-discover": wordsLine("inf:devices:custom:discover", {
    area: "intelligence",
    current: "inf:devices:list",
    line: "List a draft custom connection's models from a computer that runs work. args is [deviceId, draftId].",
    did: () => "listed a custom connection's models on a computer",
  }),
  "device-custom-connection-cancel": wordsLine("inf:devices:custom:cancel", {
    area: "intelligence",
    current: "inf:devices:list",
    line: "Cancel a draft custom connection on a computer that runs work. args is [deviceId, draftId].",
    did: () => "cancelled a custom connection on a computer",
  }),
} as const satisfies Record<string, ActionLine>;

/** What a connected program's row shows of it: never its key or address. */
function connectorsValue(current: unknown): Record<string, unknown> {
  const services = (current as { connectors?: { name: string; paused: boolean }[] }).connectors;
  return {
    services: (services ?? []).map(({ name, paused }) => ({ name, paused })),
  };
}

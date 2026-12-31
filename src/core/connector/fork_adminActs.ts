import { ACTIONS } from "@shared/actions";
import { savedCardOverlaySchema } from "@shared/cardOverlay";
import type { HostAct } from "@shared/fork_hostActs";
import { voiceServiceAddress } from "@shared/fork_voiceService";
import {
  forkAdminActAppQuit,
  forkAdminActCardLinkCreate,
  forkAdminActCardLinkEnd,
  forkAdminActCardLinkNoteRemove,
  forkAdminActCardLinkShowDecision,
  forkAdminActCardLinkUpdate,
  forkAdminActCommandRestart,
  forkAdminActCommandStop,
  forkAdminActDecisionEgress,
  forkAdminActDecisionUseOn,
  forkAdminActDeviceSignOut,
  forkAdminActFirstMateLeave,
  forkAdminActFirstMateShow,
  forkAdminActInstallClient,
  forkAdminActKeys,
  forkAdminActLiveVoiceModel,
  forkAdminActLiveVoiceOff,
  forkAdminActOverlayKey,
  forkAdminActPanelAllow,
  forkAdminActPanelRemove,
  forkAdminActPersistentReasoning,
  forkAdminActPrivateDetails,
  forkAdminActProjectPanelApply,
  forkAdminActProjectPanelSet,
  forkAdminActRunbookApply,
  forkAdminActSecretAlways,
  forkAdminActSecretCancelUse,
  forkAdminActSecretEndAllowance,
  forkAdminActSecretForget,
  forkAdminActSecretRuleRemove,
  forkAdminActVoiceService,
  forkAdminActWebsiteSignInRemove,
  forkAdminActWebsiteSignInsRemoveAll,
  forkAdminActWebView,
} from "@shared/i18n/messages.generated";
import { savedKeymapSchema } from "@shared/keymap";
import { LIVE_VOICE_APPROVAL_VERSION, liveVoiceSourceSchema } from "@shared/liveVoice";
import { slotSchema } from "@shared/modelSlots";
import { z } from "zod";

/**
 * Fork: the settings a program holding admin controls changes that the first
 * mate's action catalog leaves to the captain's own click
 * (docs/helper/fork_admin-controls.md, "The settings outside the catalog").
 * Each act sends the request the window's own control sends, so the
 * handler's own checks answer it, and none takes or answers a secret's
 * value: a key is named by its reference, and a link that holds a token is
 * left out of every answer. An act marked `consent` runs only on the
 * captain's own press of the card the app writes for it (`fork_adminAsks.ts`).
 */

export type AdminActContext = {
  /** One request of the published contract, asked as the captain's own. */
  dispatch: (channel: string, args: unknown[]) => Promise<unknown>;
  /** An act of a window's own program, by a computer's name or the first mate's own; throws in the window's words. */
  hostAct: (host: HostAct, computer?: string) => Promise<unknown>;
  /** The app's look, which a shared card is drawn in; empty where this home has none. */
  style: () => string;
};

export type AdminAct = {
  area: string;
  /** The setting's name on the card and in Activity. */
  label: () => string;
  /** What it does and the value it takes, for the program. */
  does: string;
  value: z.ZodType<Record<string, unknown>>;
  /** True when only the captain's own press on the app's card runs it. */
  consent: boolean;
  current?: (ctx: AdminActContext) => Promise<unknown>;
  run: (value: Record<string, unknown>, ctx: AdminActContext) => Promise<unknown>;
};

type Json = Record<string, unknown>;

const computer = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .optional()
  // i18n-exempt: served to the connected program, never shown to a person
  .describe("The computer whose Infinitary window, by its name; left out, the first mate's own");
const id = z.string().trim().min(1).max(256);

/** A value that names at least one thing to change. */
const some = <T extends z.ZodRawShape>(shape: T) =>
  z.strictObject(shape).refine((value) => Object.values(value).some((one) => one !== undefined), {
    // i18n-exempt: answered to the connected program, never shown to a person
    message: "Give at least one field to change.",
  });

/** What reads as words in a refusal: a handler's answer that says why nothing was done. */
function refusedAnswer(answer: unknown): string | undefined {
  const said = answer as { ok?: unknown; text?: unknown; refusal?: unknown } | null;
  if (said?.ok !== false) return undefined;
  return typeof said.text === "string"
    ? said.text
    : typeof said.refusal === "string"
      ? // i18n-exempt: answered to the connected program, never shown to a person
        `Refused: ${said.refusal}.`
      : // i18n-exempt: answered to the connected program, never shown to a person
        "Refused.";
}

/** An answer, or its refusal thrown in the handler's own words. */
function done<T>(answer: T): T {
  const refusal = refusedAnswer(answer);
  if (refusal) throw new Error(refusal);
  return answer;
}

/** The web view's state without the links that hold the run's token. */
function webViewValue(state: unknown): Json {
  const { links: _links, phoneLink: _phoneLink, ...rest } = state as Json;
  return rest;
}

/** A project folder's waiting change without its files' text. */
function waitingValue(waiting: unknown): unknown {
  if (!waiting || typeof waiting !== "object") return undefined;
  const { files, ...rest } = waiting as { files?: { path: string; change: string }[] } & Json;
  return {
    ...rest,
    files: (files ?? []).map(({ path, change }) => ({ path, change })),
  };
}

function runbooksValue(view: unknown): unknown {
  return (view as { id: string; name?: string; project?: { waiting?: unknown } }[])
    .filter((book) => book.project?.waiting)
    .map((book) => ({
      id: book.id,
      name: book.name,
      waiting: waitingValue(book.project?.waiting),
    }));
}

function projectPanelsValue(view: unknown): unknown {
  return (view as (Json & { waiting?: unknown })[]).map(({ waiting, ...panel }) => ({
    ...panel,
    ...(waiting ? { waiting: waitingValue(waiting) } : {}),
  }));
}

type DecisionsView = {
  settings: { egress: Record<string, { enabled: boolean; consentedVersion?: number }> } & Json;
  stateVersion: number;
  approvalVersion?: number;
  uses?: {
    id: string;
    name: string;
    on: boolean;
    needsApproval: boolean;
    disclosure?: { version: number };
  }[];
};

function decisionsValue(view: unknown): Json {
  const { settings, uses } = view as DecisionsView;
  return {
    answerer: settings.answerer,
    egress: settings.egress,
    uses: (uses ?? []).map((use) => ({
      id: use.id,
      name: use.name,
      on: use.on,
      needsApproval: use.needsApproval,
      needsAgreement: use.disclosure !== undefined,
    })),
  };
}

type SecretsView = {
  message?: string;
  question?: { about: { kind: string }; confirm: { pass: string } } | null;
  entries: { ref: string; label: string }[];
  uses: { request: string; state: string; reason: string }[];
  rules: ({ id: string } & Json)[];
  allowances?: Json[];
  alwaysAllowed?: string[];
};

/** Secrets as a program reads it: names and switches, never a pass or a value. */
function secretsValue(view: unknown): Json {
  const secrets = view as SecretsView;
  return {
    ...(secrets.message ? { message: secrets.message } : {}),
    secrets: secrets.entries.map(({ ref, label }) => ({
      ref,
      label,
      always: secrets.alwaysAllowed?.includes(ref) === true,
    })),
    uses: secrets.uses.map(({ request, state, reason }) => ({ request, state, reason })),
    rules: secrets.rules,
    allowances: secrets.allowances ?? [],
  };
}

const secretAction = (ctx: AdminActContext, input: Json) =>
  ctx.dispatch("inf:secrets:action", [input]) as Promise<SecretsView>;

/**
 * A Secrets change that asks on its row first: the ask, then the row's own
 * confirm with the one-time pass the view carried, which stays in the host.
 * A change that needs the person at the first mate's computer asks for its
 * system confirmation there, as the captain's own click does.
 */
async function secretAnswered(ctx: AdminActContext, input: Json, about: string): Promise<Json> {
  const asked = await secretAction(ctx, input);
  const question = asked.question;
  if (!question || question.about.kind !== about)
    throw new Error(
      // i18n-exempt: answered to the connected program, never shown to a person
      asked.message ?? "Secrets asked nothing for that, so nothing was changed.",
    );
  return secretsValue(await secretAction(ctx, { kind: "answer", pass: question.confirm.pass }));
}

const shareChoices = {
  show: z.array(z.string().max(256)).max(512).optional(),
  hide: z.array(z.string().max(256)).max(50).optional(),
  leaveOut: z.array(z.string().max(256)).max(256).optional(),
  name: z.string().trim().min(1).max(200).optional(),
};

/** A shared card's look, as the window's own Share sends it, at the card's version now. */
async function shareLook(ctx: AdminActContext, card: string, choices: Json): Promise<Json> {
  const style = ctx.style();
  if (!style)
    throw new Error(
      // i18n-exempt: answered to the connected program, never shown to a person
      "This first mate holds no card look to draw a shared card in, so nothing was shared. Share it from the card in the window.",
    );
  const look = await ctx.dispatch("inf:settings:appearance:get", []);
  const language = (look as { language?: string }).language ?? "en";
  const preview = (await ctx.dispatch("inf:card-links:preview", [
    card,
    choices,
    { style, language },
  ])) as { digest?: string };
  return { style, language, ...(preview.digest ? { seen: preview.digest } : {}) };
}

const choicesOf = (value: Json, days: number): Json => ({
  show: value.show ?? [],
  hide: value.hide ?? [],
  leaveOut: value.leaveOut ?? [],
  ...(value.name ? { name: value.name } : {}),
  days,
});

/** A request's words as its control sends them: a word left out at the end is not sent. */
function sentWords(...words: unknown[]): unknown[] {
  while (words.length > 0 && words.at(-1) === undefined) words.pop();
  return words;
}

const firstMates = (ctx: AdminActContext, on?: string) =>
  ctx.hostAct({ act: "first-mates.read", args: [] }, on);

// i18n-exempt: every `does` and `describe` here is served to the connected program, never shown to a person
export const ADMIN_ACTS = {
  "voice-service": {
    area: "voice",
    label: () => forkAdminActVoiceService(),
    consent: true,
    does: "Calls use my own voice service: turn it on or off, set its address (wss://, or ws:// on this computer) and what its calls do with the microphone filter. Give only what changes.",
    value: some({
      on: z.boolean().optional(),
      address: z
        .string()
        .trim()
        .min(1)
        .max(400)
        // Checked before the captain is asked, so their card never asks about an address a call would not open.
        .refine((typed) => voiceServiceAddress(typed) !== undefined, {
          // i18n-exempt: answered to the connected program, never shown to a person
          message: "must start with wss://, or ws:// on this computer",
        })
        .optional(),
      filter: z.enum(["service", "on", "off"]).optional(),
    }),
    current: (ctx) => ctx.dispatch("inf:voice-service:get", []),
    run: async (value, ctx) => {
      const now = (await ctx.dispatch("inf:voice-service:get", [])) as Json;
      return ctx.dispatch("inf:voice-service:set", [
        {
          on: value.on ?? now.on,
          address: value.address ?? now.address,
          filter: value.filter ?? now.filter,
        },
      ]);
    },
  },
  "live-voice-model": {
    area: "voice",
    label: () => forkAdminActLiveVoiceModel(),
    consent: true,
    does: "Pick the live voice model a call's speech goes to, by source and model from this act's current value. The captain's press approves that source, and the pick is kept only once its test call passes.",
    value: z.strictObject({ source: liveVoiceSourceSchema, model: z.string().min(1).max(160) }),
    current: async (ctx) => {
      const { pick, state, models } = (await ctx.dispatch("inf:settings:live-voice", [])) as Json;
      return { pick, state, models };
    },
    run: async (value, ctx) => {
      const view = (await ctx.dispatch("inf:settings:live-voice:set", [
        { pick: value, approve: LIVE_VOICE_APPROVAL_VERSION },
      ])) as { pick: Json | null; state: unknown; check?: { outcome?: string } };
      if (view.pick?.source !== value.source || view.pick?.model !== value.model)
        throw new Error(
          // i18n-exempt: answered to the connected program, never shown to a person
          `The test call did not pass (${view.check?.outcome ?? "no answer"}), so the pick was not kept and calls stay as they were.`,
        );
      return { pick: view.pick, state: view.state };
    },
  },
  "live-voice-off": {
    area: "voice",
    label: () => forkAdminActLiveVoiceOff(),
    consent: false,
    does: "Turn live calls' voice model off. Takes no value.",
    value: z.strictObject({}),
    run: async (_value, ctx) => {
      const view = (await ctx.dispatch("inf:settings:live-voice:set", [{ pick: null }])) as Json;
      return { pick: view.pick, state: view.state };
    },
  },
  "persistent-reasoning": {
    area: "intelligence",
    label: () => forkAdminActPersistentReasoning(),
    consent: false,
    does: "Set a model's reasoning in one crew slot to Persistent, as its picker in Settings does. key is provider/model and slot is premium, high, medium or low. Leave it with crew-reasoning.",
    value: z.strictObject({ key: id, slot: slotSchema }),
    current: async (ctx) =>
      ACTIONS["crew-reasoning"].readValue(await ctx.dispatch("inf:models:slots", [])),
    run: async (value, ctx) =>
      ACTIONS["crew-reasoning"].readValue(
        await ctx.dispatch("inf:models:reasoning:persistent:set", [value.key, value.slot]),
      ),
  },
  keys: {
    area: "keyboard",
    label: () => forkAdminActKeys(),
    consent: false,
    does: "Save a window's keyboard shortcuts whole, as Settings, Keyboard does: read this act's current value, change it and send it back as keymap. The window's own check refuses a clash or a key it does not allow.",
    value: z.strictObject({ keymap: savedKeymapSchema, computer }),
    current: async (ctx) => {
      const { saved, unreadable } = (await ctx.hostAct({ act: "keys.read", args: [] })) as Json;
      return { saved, unreadable };
    },
    run: async (value, ctx) => {
      const snapshot = (await ctx.hostAct(
        { act: "keys.save", args: [value.keymap as never] },
        value.computer as string | undefined,
      )) as Json;
      return { saved: snapshot.saved };
    },
  },
  "overlay-key": {
    area: "keyboard",
    label: () => forkAdminActOverlayKey(),
    consent: false,
    does: "Set a computer's card overlay: its switch, its system-wide key and its mute key, as Settings, Keyboard does.",
    value: savedCardOverlaySchema.extend({ computer }).strict(),
    current: (ctx) => ctx.hostAct({ act: "overlay.read", args: [] }),
    run: async (value, ctx) => {
      const { computer: on, ...overlay } = value;
      const answer = (await ctx.hostAct(
        { act: "overlay.set", args: [overlay as never] },
        on as string | undefined,
      )) as { overlay: unknown; refused: string | null };
      if (answer.refused)
        // i18n-exempt: answered to the connected program, never shown to a person
        throw new Error(`The key was refused (${answer.refused}), so nothing was saved.`);
      return answer.overlay;
    },
  },
  "private-details": {
    area: "appearance",
    label: () => forkAdminActPrivateDetails(),
    consent: true,
    does: "Show or hide private details (emails, network addresses and keys) in a window, as Settings, General does.",
    value: z.strictObject({ shown: z.boolean(), computer }),
    current: (ctx) => ctx.hostAct({ act: "private-details.read", args: [] }),
    run: async (value, ctx) => {
      const shown = value.shown as boolean;
      try {
        return await ctx.hostAct(
          { act: "private-details.set", args: [shown] },
          value.computer as string | undefined,
        );
      } catch (error) {
        if (value.computer !== undefined) throw error;
        // No window is open on the first mate's computer: its saved look takes the switch, which its next window reads.
        const look = (await ctx.dispatch("inf:settings:appearance:get", [])) as Json;
        await ctx.dispatch("inf:settings:appearance:set", [
          { ...look, privateDetailsShown: shown },
        ]);
        return { shown, saved: true };
      }
    },
  },
  "runbook-apply": {
    area: "projects",
    label: () => forkAdminActRunbookApply(),
    consent: true,
    does: "Apply a change to a project runbook the captain did not merge, at the commit this act's current value shows as waiting.",
    value: z.strictObject({ id, commit: id }),
    current: async (ctx) => runbooksValue(await ctx.dispatch("inf:settings:runbooks:get", [])),
    run: async (value, ctx) =>
      runbooksValue(await ctx.dispatch("inf:settings:runbooks:apply", [value.id, value.commit])),
  },
  "project-panel-apply": {
    area: "projects",
    label: () => forkAdminActProjectPanelApply(),
    consent: true,
    does: "Apply a change to a project panel the captain did not merge, at the commit this act's current value shows as waiting. A change that asks for more puts up the panel's add card instead.",
    value: z.strictObject({ id, commit: id }),
    current: async (ctx) =>
      projectPanelsValue(await ctx.dispatch("inf:settings:project-panels:get", [])),
    run: async (value, ctx) =>
      projectPanelsValue(
        await ctx.dispatch("inf:settings:project-panels:apply", [value.id, value.commit]),
      ),
  },
  "project-panel-set": {
    area: "projects",
    label: () => forkAdminActProjectPanelSet(),
    consent: true,
    does: "Turn a panel from a project's own folder on or off, by the id this act's current value lists. Turning on one not added yet puts up its add card, which choose presses.",
    value: z.strictObject({ id, on: z.boolean() }),
    current: async (ctx) =>
      projectPanelsValue(await ctx.dispatch("inf:settings:project-panels:get", [])),
    run: async (value, ctx) =>
      projectPanelsValue(
        await ctx.dispatch("inf:settings:project-panels:set", [value.id, value.on]),
      ),
  },
  "panel-allow": {
    area: "projects",
    label: () => forkAdminActPanelAllow(),
    consent: true,
    does: "Put up the add card of a project panel whose newer version asks for more, by the panel's id on the rails. The card's own button grants it; choose presses that.",
    value: z.strictObject({ id }),
    run: async (value, ctx) => ({ asked: await ctx.dispatch("inf:plugins:allow", [value.id]) }),
  },
  "decision-egress": {
    area: "intelligence",
    label: () => forkAdminActDecisionEgress(),
    consent: true,
    does: "Say whether a provider's decision models may receive what a decision question sends, by the provider's name in this act's current value.",
    value: z.strictObject({ provider: id, enabled: z.boolean() }),
    current: async (ctx) => decisionsValue(await ctx.dispatch("inf:settings:decisions", [])),
    run: async (value, ctx) => {
      const view = (await ctx.dispatch("inf:settings:decisions", [])) as DecisionsView;
      const provider = value.provider as string;
      const egress = {
        ...view.settings.egress,
        [provider]: value.enabled
          ? { enabled: true, consentedVersion: view.approvalVersion ?? view.stateVersion }
          : { ...view.settings.egress[provider], enabled: false },
      };
      return decisionsValue(
        await ctx.dispatch("inf:settings:decisions:set", [{ ...view.settings, egress }]),
      );
    },
  },
  "decision-use-on": {
    area: "intelligence",
    label: () => forkAdminActDecisionUseOn(),
    consent: true,
    does: "Turn one use of decision models on, by its id in this act's current value. The captain's press agrees to that use's disclosure and the answering model's approval. decision-use-off turns one off.",
    value: z.strictObject({ use: id }),
    current: async (ctx) => decisionsValue(await ctx.dispatch("inf:settings:decisions", [])),
    run: async (value, ctx) => {
      const view = (await ctx.dispatch("inf:settings:decisions", [])) as DecisionsView;
      const use = view.uses?.find((one) => one.id === value.use);
      // i18n-exempt: answered to the connected program, never shown to a person
      if (!use) throw new Error(`No decision model use is named ${String(value.use)}.`);
      return decisionsValue(
        await ctx.dispatch("inf:decisions:use:set", [
          {
            id: use.id,
            on: true,
            ...(use.needsApproval && view.approvalVersion !== undefined
              ? { approve: view.approvalVersion }
              : {}),
            ...(use.disclosure ? { agreed: use.disclosure.version } : {}),
          },
        ]),
      );
    },
  },
  "secret-cancel-use": {
    area: "secrets",
    label: () => forkAdminActSecretCancelUse(),
    consent: true,
    does: "Withdraw a waiting use of a secret, by its request in this act's current value.",
    value: z.strictObject({ request: id }),
    current: async (ctx) => secretsValue(await ctx.dispatch("inf:secrets:view", [])),
    run: async (value, ctx) =>
      secretsValue(await secretAction(ctx, { kind: "cancel-use", request: value.request })),
  },
  "secret-end-allowance": {
    area: "secrets",
    label: () => forkAdminActSecretEndAllowance(),
    consent: true,
    does: "End a task's allowance to use a secret, by its id in this act's current value.",
    value: z.strictObject({ id }),
    current: async (ctx) => secretsValue(await ctx.dispatch("inf:secrets:view", [])),
    run: async (value, ctx) =>
      secretsValue(await secretAction(ctx, { kind: "end-allowance", id: value.id })),
  },
  "secret-rule-remove": {
    area: "secrets",
    label: () => forkAdminActSecretRuleRemove(),
    consent: true,
    does: "Remove one saved decision about which tasks may use a secret, by the rule's id in this act's current value. Secrets then asks for its confirmation on the first mate's computer.",
    value: z.strictObject({ rule: id }),
    current: async (ctx) => secretsValue(await ctx.dispatch("inf:secrets:view", [])),
    run: async (value, ctx) => {
      const { rules } = (await ctx.dispatch("inf:secrets:view", [])) as SecretsView;
      const kept = rules.filter((rule) => rule.id !== value.rule);
      if (kept.length === rules.length)
        // i18n-exempt: answered to the connected program, never shown to a person
        throw new Error(`No saved decision has the id ${String(value.rule)}.`);
      return secretAnswered(ctx, { kind: "save-rules", rules: kept }, "rule");
    },
  },
  "secret-always": {
    area: "secrets",
    label: () => forkAdminActSecretAlways(),
    consent: true,
    does: "Let the crew use one secret with no card (on true), or ask again before each use (on false), by the secret's reference. Secrets then asks for its confirmation on the first mate's computer.",
    value: z.strictObject({ ref: id, on: z.boolean() }),
    current: async (ctx) => secretsValue(await ctx.dispatch("inf:secrets:view", [])),
    run: (value, ctx) =>
      secretAnswered(
        ctx,
        { kind: value.on ? "always-on" : "always-off", ref: value.ref },
        "always",
      ),
  },
  "secret-forget": {
    area: "secrets",
    label: () => forkAdminActSecretForget(),
    consent: true,
    does: "Forget one kept secret for good, by its reference. It cannot be undone.",
    value: z.strictObject({ ref: id }),
    current: async (ctx) => secretsValue(await ctx.dispatch("inf:secrets:view", [])),
    run: (value, ctx) => secretAnswered(ctx, { kind: "forget", ref: value.ref }, "forget"),
  },
  "card-link-create": {
    area: "sharing",
    label: () => forkAdminActCardLinkCreate(),
    consent: true,
    does: "Share one open card as a link anyone holding it opens, for days (1 to 30, 7 when left out). show, hide and leaveOut name parts of the card as the window's Share does; left out, the whole card is shared. The answer carries the link.",
    value: z.strictObject({
      card: id,
      days: z.number().int().min(1).max(30).optional(),
      ...shareChoices,
    }),
    current: (ctx) => ctx.dispatch("inf:card-links:get", []),
    run: async (value, ctx) => {
      const choices = choicesOf(value, (value.days as number | undefined) ?? 7);
      const look = await shareLook(ctx, value.card as string, choices);
      return done(await ctx.dispatch("inf:card-links:create", [value.card, choices, look]));
    },
  },
  "card-link-update": {
    area: "sharing",
    label: () => forkAdminActCardLinkUpdate(),
    consent: true,
    does: "Publish a shared card's newest version to its link, by the link's id and its card's id from this act's current value.",
    value: z.strictObject({ link: id, card: id, ...shareChoices }),
    current: (ctx) => ctx.dispatch("inf:card-links:get", []),
    run: async (value, ctx) => {
      const choices = choicesOf(value, 7);
      const look = await shareLook(ctx, value.card as string, choices);
      return done(await ctx.dispatch("inf:card-links:update", [value.link, choices, look]));
    },
  },
  "card-link-end": {
    area: "sharing",
    label: () => forkAdminActCardLinkEnd(),
    consent: true,
    does: "End a shared card's link, by its id: the service deletes its copy and the link stops opening.",
    value: z.strictObject({ link: id }),
    current: (ctx) => ctx.dispatch("inf:card-links:get", []),
    run: async (value, ctx) => done(await ctx.dispatch("inf:card-links:end", [value.link])),
  },
  "card-link-show-decision": {
    area: "sharing",
    label: () => forkAdminActCardLinkShowDecision(),
    consent: true,
    does: "Tell a shared card's viewers what the captain decided (on true), or stop telling them, by the link's id. Once told, a decision cannot be taken back.",
    value: z.strictObject({ link: id, on: z.boolean() }),
    current: (ctx) => ctx.dispatch("inf:card-links:get", []),
    run: async (value, ctx) =>
      done(await ctx.dispatch("inf:card-links:show-decision", [value.link, value.on])),
  },
  "card-link-note-remove": {
    area: "sharing",
    label: () => forkAdminActCardLinkNoteRemove(),
    consent: true,
    does: "Remove a viewer's note and its replies from a shared card's page and from the app, by the card's id and the note's id.",
    value: z.strictObject({ card: id, note: id }),
    run: async (value, ctx) =>
      done(await ctx.dispatch("inf:card-link-input:remove", [value.card, value.note])),
  },
  "website-sign-in-remove": {
    area: "browser",
    label: () => forkAdminActWebsiteSignInRemove(),
    consent: true,
    does: "Remove one saved website sign-in, by its site from this act's current value, on the first mate's computer or the computer deviceId names.",
    value: z.strictObject({ site: z.string().min(1).max(260), deviceId: id.max(64).optional() }),
    current: (ctx) => ctx.dispatch("inf:browser:sign-ins", []),
    run: async (value, ctx) =>
      done(
        await ctx.dispatch("inf:browser:sign-ins:remove", sentWords(value.site, value.deviceId)),
      ),
  },
  "website-sign-ins-remove-all": {
    area: "browser",
    label: () => forkAdminActWebsiteSignInsRemoveAll(),
    consent: true,
    does: "Remove every saved website sign-in on the first mate's computer or the computer deviceId names.",
    value: z.strictObject({ deviceId: id.max(64).optional() }),
    current: (ctx) => ctx.dispatch("inf:browser:sign-ins", []),
    run: async (value, ctx) =>
      done(await ctx.dispatch("inf:browser:sign-ins:remove-all", sentWords(value.deviceId))),
  },
  "web-view": {
    area: "web-view",
    label: () => forkAdminActWebView(),
    consent: true,
    does: "The first mate's web view: its switch (on), what a page may do (reach: watch or full) and whether the captain's own tailnet devices open it with no link (keyless). Give only what changes. No answer carries a link, since a link holds the run's token; the links show in Settings.",
    value: some({
      on: z.boolean().optional(),
      reach: z.enum(["watch", "full"]).optional(),
      keyless: z.boolean().optional(),
    }),
    current: async (ctx) => webViewValue(await ctx.dispatch("inf:run-web-view:state", [])),
    run: async (value, ctx) => {
      let state: unknown;
      if (value.reach !== undefined)
        state = await ctx.dispatch("inf:run-web-view:reach", [value.reach]);
      if (value.keyless !== undefined)
        state = await ctx.dispatch("inf:run-web-view:keyless", [value.keyless]);
      if (value.on !== undefined) state = await ctx.dispatch("inf:run-web-view:set", [value.on]);
      return webViewValue(state);
    },
  },
  "install-client": {
    area: "accounts",
    label: () => forkAdminActInstallClient(),
    consent: true,
    does: "Install a provider's own tool (claude or codex) on the first mate's computer or the computer deviceId names, with the vendor's installer, when it is missing.",
    value: z.strictObject({ client: z.enum(["claude", "codex"]), deviceId: id.max(64).optional() }),
    current: (ctx) => ctx.dispatch("inf:auth:missing-clients", []),
    run: async (value, ctx) => ({
      ready: await ctx.dispatch("inf:auth:install-client", sentWords(value.client, value.deviceId)),
    }),
  },
  "device-sign-out": {
    area: "accounts",
    label: () => forkAdminActDeviceSignOut(),
    consent: true,
    does: "Sign a computer that runs work out of one of its own accounts, by the computer's id and the account's id.",
    value: z.strictObject({ deviceId: id.max(64), accountId: id }),
    run: (value, ctx) => ctx.dispatch("inf:devices:sign-out", [value.deviceId, value.accountId]),
  },
  "app-quit": {
    area: "app",
    label: () => forkAdminActAppQuit(),
    consent: true,
    does: "Quit Infinitary's window program on a computer. Where the first mate runs in that program, it ends with it, and every crewmate's work stops.",
    value: z.strictObject({ computer }),
    run: (value, ctx) =>
      ctx.hostAct({ act: "app.quit", args: [] }, value.computer as string | undefined),
  },
  "command-stop": {
    area: "app",
    label: () => forkAdminActCommandStop(),
    consent: true,
    does: "Stop the first mate and crew a command started, from the window beside it, as Settings, General does. Every crewmate stops mid-work.",
    value: z.strictObject({ computer }),
    run: (value, ctx) =>
      ctx.hostAct({ act: "app.stop-command", args: [] }, value.computer as string | undefined),
  },
  "command-restart": {
    area: "app",
    label: () => forkAdminActCommandRestart(),
    consent: true,
    does: "End by force and start again the command whose first mate does not answer, from the window that shows the notice. It answers restarted false while no such notice shows.",
    value: z.strictObject({ computer }),
    run: (value, ctx) =>
      ctx.hostAct({ act: "app.restart-command", args: [] }, value.computer as string | undefined),
  },
  "first-mate-leave": {
    area: "app",
    label: () => forkAdminActFirstMateLeave(),
    consent: true,
    does: "Have a computer's window stop controlling one kept first mate: the one it shows, or the one id names from this act's current value.",
    value: z.strictObject({ id: id.max(64).optional(), computer }),
    current: (ctx) => firstMates(ctx),
    run: (value, ctx) =>
      ctx.hostAct(
        { act: "first-mate.leave", args: value.id ? [value.id as string] : [] },
        value.computer as string | undefined,
      ),
  },
  "first-mate-show": {
    area: "app",
    label: () => forkAdminActFirstMateShow(),
    consent: true,
    does: "Switch which kept first mate a computer's window shows, by the id from this act's current value.",
    value: z.strictObject({ id: id.max(64), computer }),
    current: (ctx) => firstMates(ctx),
    run: async (value, ctx) => {
      const answer = (await ctx.hostAct(
        { act: "first-mate.show", args: [value.id as string] },
        value.computer as string | undefined,
      )) as { shown?: boolean; refused?: string };
      if (answer.refused)
        // i18n-exempt: answered to the connected program, never shown to a person
        throw new Error(`The window did not switch (${answer.refused}).`);
      return answer;
    },
  },
  "remove-panel": {
    area: "panels",
    label: () => forkAdminActPanelRemove(),
    consent: true,
    does: "Remove a panel the captain made (kind panel, by its id and optional source), an added runbook (kind runbook) or a panel added from the shared list (kind added-panel).",
    value: z.strictObject({
      kind: z.enum(["panel", "runbook", "added-panel"]),
      id,
      source: z.string().min(1).max(256).optional(),
    }),
    run: (value, ctx) =>
      value.kind === "runbook"
        ? ctx.dispatch("inf:settings:runbooks:remove", [value.id])
        : value.kind === "added-panel"
          ? ctx.dispatch("inf:settings:added-panels:remove", [value.id])
          : ctx.dispatch(
              "inf:plugins:remove",
              value.source ? [value.id, value.source] : [value.id],
            ),
  },
} as const satisfies Record<string, AdminAct>;

export type AdminActName = keyof typeof ADMIN_ACTS;
export const ADMIN_ACT_NAMES = Object.keys(ADMIN_ACTS) as AdminActName[];

export function adminAct(name: string): AdminAct | undefined {
  return Object.hasOwn(ADMIN_ACTS, name) ? ADMIN_ACTS[name as AdminActName] : undefined;
}

/** A value as the card and Activity say it: each field the program named, in its own words. */
export function saysOf(value: Record<string, unknown>): string[] {
  const lines = Object.entries(value)
    .filter(([, one]) => one !== undefined)
    .map(([name, one]) => {
      const said = typeof one === "string" ? one : JSON.stringify(one);
      return `${name}: ${said.length > 300 ? `${said.slice(0, 300)}…` : said}`;
    });
  return lines.length > 0 ? lines : ["-"];
}

import { randomUUID } from "node:crypto";
import type { ShellEffect } from "@shared/cards";
import { isPhoneSystem } from "@shared/deviceNames";
import { type DeviceView, deviceNamed, isControllingComputer } from "@shared/devices";
import type { HostAct } from "@shared/fork_hostActs";
import { MOVE_WORDS } from "@shared/fork_screenMoves";
import { forkAdminActPrograms } from "@shared/i18n/messages.generated";
import { type Said, said } from "@shared/i18n/said";
import { z } from "zod";
import {
  ACTION_NAMES,
  ACTIONS,
  type ActionActor,
  type ActionLine,
  type ActionName,
  isProjectChange,
} from "../../shared/actions";
import {
  needsReadback,
  WORDS_ABOUT_PROGRAMS,
  WORDS_ARRIVAL_ONLY,
  WORDS_STAY_YOURS,
  WORDS_SWITCH_ACTIONS,
  wordsConsentKinds,
} from "../../shared/wordsAuthority";
import type { MoveSignIn } from "../accounts/fork_moveSignIn";
import type { CoreDispatch } from "../dispatcher";
import { actionRequest, actionValue, handoverOffer, windowOf } from "../pi/appTools";
import type { SecretGiveAnswer, SecretGiveRequest } from "../secrets/give";
import type { OpenedWindow } from "../windowRunChannels";
import {
  ADMIN_ACT_NAMES,
  ADMIN_ACTS,
  type AdminAct,
  type AdminActContext,
  adminAct,
  saysOf,
} from "./fork_adminActs";
import type { AdminAsk, AdminAsks } from "./fork_adminAsks";
import { ToolRefused } from "./toolRefusals";

/**
 * Fork: the first mate's app actions, offered to a connected program the
 * captain gave admin controls (docs/helper/fork_admin-controls.md). A change
 * runs as the captain's words through that program, so the catalog's own
 * rules apply and the record names the program. The settings the catalog
 * leaves to the captain's own click are acts beside it (`fork_adminActs.ts`),
 * and the ones that need the captain's consent wait for their own press on
 * a card (`fork_adminAsks.ts`).
 */

export type AdminControlsDeps = {
  dispatch: (
    channel: string,
    args: unknown[],
    window?: undefined,
    actor?: ActionActor,
  ) => Promise<unknown>;
  holds: (service: string, kind: string) => boolean;
  now: () => number;
  moveSignIn?: MoveSignIn;
  record?: (line: Record<string, unknown>) => Promise<void>;
  /** The changes that wait for the captain's own press; absent, a consent act is refused. */
  asks?: AdminAsks;
  activity?: (line: Said) => void;
  /** Hands a place to the window on the first mate's computer (`openHere`). */
  opens?: (effect: ShellEffect | null) => Promise<OpenedWindow>;
  /** An act of a window's own program, on this computer's window or a named device's (`hostActOn`). */
  hostAct?: (host: HostAct, device?: { deviceId: string; name: string }) => Promise<OpenedWindow>;
  style?: () => string;
  home?: () => { name: string; ownName?: string };
  /** A project change on the captain's words, or the app's exact-change card (`ProjectChanges.request`). */
  changeProject?: (
    action: ActionName,
    value: unknown,
    actor: ActionActor,
  ) => Promise<{ text: string; cardId?: string }>;
  /** A kept secret handed to a place by its reference (`SecretsSettings.firstMateAsks`). */
  give?: SecretGives & {
    /** Whether a request names a kept secret and a place (`validSecretGive`), asked of the app's own Secrets. */
    valid: (request: SecretGiveRequest) => boolean;
  };
};

/** Secrets' own asks a hand-over goes through (`SecretsSettings.firstMateAsks`). */
export type SecretGives = {
  give: (input: SecretGiveRequest) => Promise<SecretGiveAnswer>;
  cancelGive: (id: string) => Promise<boolean>;
};

/** What the connector hands the admin tools beyond a request. */
export type AdminReach = Pick<
  AdminControlsDeps,
  "asks" | "activity" | "hostAct" | "style" | "changeProject" | "give"
>;

/** The lines that run only on the captain's own press of the app's card: what programs may do. */
function consentLine(name: ActionName): boolean {
  return WORDS_SWITCH_ACTIONS.has(name) || WORDS_ABOUT_PROGRAMS.has(name);
}

/** The lines whose act is a place the window opens, where the captain finishes it. */
function opensLine(name: ActionName, line: ActionLine): boolean {
  return (WORDS_ARRIVAL_ONLY.has(name) || !line.change) && line.handover !== undefined;
}

/** Why a program is never offered an action through this tool, or null when it is. */
export function adminRefusal(name: ActionName): string | null {
  const line: ActionLine = ACTIONS[name];
  // i18n-exempt: answered to the connected program, never shown to a person
  if (name === "card-press") return "Press a card's button with choose.";
  if (name in WORDS_STAY_YOURS)
    return name === "recovery"
      ? (WORDS_STAY_YOURS[name] as string)
      : // i18n-exempt: answered to the connected program, never shown to a person
        "That is a card's own button: press it with choose.";
  // A program moves a screen with show and scroll, which check what it may see and who pinned; these two are the first mate's own.
  if (name === "screen-show" || name === "screen-scroll") return MOVE_WORDS.useTools;
  if (consentLine(name) || opensLine(name, line) || isProjectChange(name)) return null;
  if (!line.change)
    // i18n-exempt: answered to the connected program, never shown to a person
    return "This line only tells the first mate which tool does it and changes nothing itself; app_state lists the act that does.";
  return null;
}

const actionName = z.enum([...ACTION_NAMES, ...ADMIN_ACT_NAMES] as [string, ...string[]]);

export function adminControlTools(deps: AdminControlsDeps) {
  const reads = ((channel: string, args: unknown[]) =>
    deps.dispatch(channel, args)) as CoreDispatch;
  /** A read-back waits here for the same program's second call with the same value. */
  const readbacks = new Map<string, string>();

  /** The window an act of its own program is asked of: the first mate's own, or a computer that controls it. */
  const deviceOf = async (name: string | undefined) => {
    const home = deps.home?.();
    if (name === undefined || (home && deviceNamed(home, name))) return undefined;
    const devices = (await deps.dispatch("inf:devices:list", [])) as DeviceView[];
    const [device, ...others] = devices.filter((one) => deviceNamed(one, name));
    // i18n-exempt: answered to the connected program, never shown to a person
    if (others.length > 0) throw new Error(`More than one computer is named ${name}.`);
    // i18n-exempt: answered to the connected program, never shown to a person
    if (!device) throw new Error(`No computer is named ${name}.`);
    if (isPhoneSystem(device.system) || !isControllingComputer(device))
      // i18n-exempt: answered to the connected program, never shown to a person
      throw new Error(`${device.name} shows no Infinitary window of this first mate.`);
    return { deviceId: device.id, name: device.name };
  };

  const context: AdminActContext = {
    dispatch: (channel, args) => deps.dispatch(channel, args),
    hostAct: async (host, computer) => {
      // i18n-exempt: answered to the connected program, never shown to a person
      if (!deps.hostAct) throw new Error("No window is asked here.");
      const answer = await deps.hostAct(host, await deviceOf(computer));
      if (!answer.ran) throw new Error(answer.message);
      return answer.value ?? null;
    },
    style: () => deps.style?.() ?? "",
  };

  /** The request a catalog line's own control sends for this value, checked by the line. */
  const requestOf = async (name: ActionName, value: unknown, words: string) => {
    const line: ActionLine = ACTIONS[name];
    const args = await actionRequest(reads, name, value, words);
    const refusal = line.refuses?.(args);
    // i18n-exempt: answered to the connected program, never shown to a person
    if (refusal) throw new ToolRefused(`Nothing was changed. ${refusal}`);
    return args;
  };

  /** An ask's change, run as the captain's own once they pressed Allow. */
  const runAsk = async (ask: AdminAsk): Promise<unknown> => {
    const act = adminAct(ask.action);
    if (act) return act.run(act.value.parse(ask.value), context);
    const name = ask.action as ActionName;
    const line: ActionLine = ACTIONS[name];
    const args = await requestOf(name, ask.value, ask.words);
    await deps.dispatch(line.change as string, args);
    return line.current ? actionValue(name, await deps.dispatch(line.current, [])) : null;
  };
  deps.asks?.runsThrough(runAsk);

  const asked = async (
    service: string,
    action: string,
    title: string,
    says: string[],
    input: { value: Record<string, unknown>; words: string },
  ) => {
    // i18n-exempt: answered to the connected program, never shown to a person
    if (!deps.asks) throw new ToolRefused("Nothing was changed. No card can ask the captain here.");
    const ask = await deps.asks.ask({ service, action, title, says, ...input });
    return {
      action,
      asked: true,
      ask: ask.id,
      state: ask.state,
      // i18n-exempt: answered to the connected program, never shown to a person
      next: "Nothing was changed yet. The captain was asked on a card that only their own press answers; no program presses it. Read app_state with this ask to see their answer and what the change came to.",
    };
  };

  const stateOfAct = async (name: string, act: AdminAct) => ({
    action: name,
    does: act.does,
    consent: act.consent,
    value: z.toJSONSchema(act.value, { io: "input" }),
    current: act.current ? await act.current(context).catch(() => null) : null,
  });

  return [
    {
      name: "app_state",
      ability: "run" as const,
      admin: true as const,
      description:
        // i18n-exempt: answered to the connected program, never shown to a person
        "Infinitary's own settings and actions. Bare: every action app_change can run, by area, and this program's changes that wait for the captain. With action: what it does, the value it takes and the current value. With ask: how a change the captain was asked about ended.",
      input: z.strictObject({ action: actionName.optional(), ask: z.string().max(32).optional() }),
      run: async (input: { action?: string; ask?: string }, caller: { service: string }) => {
        if (input.ask !== undefined) {
          const ask = await deps.asks?.answer(caller.service, input.ask);
          // i18n-exempt: answered to the connected program, never shown to a person
          if (!ask) throw new ToolRefused(`${caller.service} has no ask ${input.ask}.`);
          return ask;
        }
        if (!input.action) {
          const areas: Record<string, string[]> = {};
          for (const name of ACTION_NAMES) {
            if (adminRefusal(name)) continue;
            const line: ActionLine = ACTIONS[name];
            areas[line.area] = [...(areas[line.area] ?? []), name];
          }
          for (const name of ADMIN_ACT_NAMES) {
            const { area } = ADMIN_ACTS[name];
            areas[area] = [...(areas[area] ?? []), name];
          }
          const asks = (await deps.asks?.answers(caller.service)) ?? [];
          return { areas, ...(asks.length > 0 ? { asks } : {}) };
        }
        const act = adminAct(input.action);
        if (act) return stateOfAct(input.action, act);
        const name = input.action as ActionName;
        const line: ActionLine = ACTIONS[name];
        const refused = adminRefusal(name);
        return {
          action: name,
          does: line.line,
          ...(refused ? { refused } : {}),
          ...(consentLine(name) ? { consent: true } : {}),
          ...(opensLine(name, line) ? { opens: true } : {}),
          value: line.value.toJSONSchema(),
          current:
            !refused && line.current
              ? actionValue(name, await deps.dispatch(line.current, []))
              : null,
        };
      },
    },
    {
      name: "app_change",
      ability: "run" as const,
      admin: true as const,
      description:
        // i18n-exempt: answered to the connected program, never shown to a person
        "Run one of Infinitary's settings actions on the captain's words, without the first mate: every setting app_state lists. Use it only for what the captain asked. A change that needs the captain's consent answers asked: the app puts a card in front of them, only their own press on it runs the change, and app_state with that ask says how it ended. A destructive catalog act answers confirm first; call again with the same value and that confirm only after the captain says yes. A sign-in, key or joining link answers opened: its place opens in Infinitary's window, where the captain finishes it.",
      input: z.strictObject({
        action: actionName,
        value: z.record(z.string(), z.unknown()).default({}),
        words: z
          .string()
          .trim()
          .min(1)
          .max(20_000)
          .describe("The captain's own words that asked for this, verbatim"),
        confirm: z.string().optional(),
      }),
      run: async (
        input: {
          action: string;
          value: Record<string, unknown>;
          words: string;
          confirm?: string;
        },
        caller: { service: string },
      ) => {
        const holdsAll = (kinds: readonly string[]) => {
          const lacks = kinds.filter((kind) => !deps.holds(caller.service, kind));
          if (lacks.length > 0)
            throw new ToolRefused(
              // i18n-exempt: answered to the connected program, never shown to a person
              `Nothing was changed. ${caller.service} lacks the ${lacks.join(" and ")} consent this needs.`,
            );
        };
        const act = adminAct(input.action);
        if (act) {
          holdsAll(["app"]);
          const parsed = act.value.safeParse(input.value);
          if (!parsed.success)
            throw new ToolRefused(
              // i18n-exempt: answered to the connected program, never shown to a person
              `Nothing was changed. value: ${parsed.error.issues.map((issue) => `${issue.path.join(".") || "value"} ${issue.message}`).join("; ")}`,
            );
          const says = saysOf(parsed.data);
          if (act.consent)
            return asked(caller.service, input.action, act.label(), says, {
              value: parsed.data,
              words: input.words,
            });
          let answer: unknown;
          try {
            answer = await act.run(parsed.data, context);
          } catch (error) {
            throw new ToolRefused(
              // i18n-exempt: answered to the connected program, never shown to a person
              `Nothing was changed. ${error instanceof Error ? error.message : String(error)}`,
            );
          }
          deps.activity?.(
            said("forkAdminChanged", {
              service: caller.service,
              change: `${act.label()} (${says.join(", ")})`.slice(0, 600),
            }),
          );
          await deps.record?.({
            did: "admin_act",
            program: caller.service,
            action: input.action,
            value: parsed.data,
            words: input.words,
          });
          return { action: input.action, changed: true, answer: answer ?? null };
        }
        const name = input.action as ActionName;
        const line: ActionLine = ACTIONS[name];
        const refused = adminRefusal(name);
        // i18n-exempt: answered to the connected program, never shown to a person
        if (refused) throw new ToolRefused(`Nothing was changed. ${refused}`);
        holdsAll(wordsConsentKinds(name));
        if (consentLine(name)) {
          // Checked before the captain is asked, so the card never asks about a value the line refuses.
          await requestOf(name, input.value, input.words).catch((error: unknown) => {
            if (error instanceof ToolRefused) throw error;
            throw new ToolRefused(
              // i18n-exempt: answered to the connected program, never shown to a person
              `Nothing was changed. ${error instanceof Error ? error.message : String(error)}`,
            );
          });
          return asked(
            caller.service,
            name,
            forkAdminActPrograms(),
            [name, ...saysOf(input.value)],
            { value: input.value, words: input.words },
          );
        }
        if (opensLine(name, line)) {
          // i18n-exempt: answered to the connected program, never shown to a person
          if (!deps.opens) throw new ToolRefused("Nothing was opened. No window is asked here.");
          const offer = await handoverOffer(reads, name, input.value);
          const opened = await deps.opens({
            kind: "open",
            target: line.handover,
            ...offer.arrival,
          } as ShellEffect);
          // i18n-exempt: answered to the connected program, never shown to a person
          if (!opened.ran) throw new ToolRefused(`Nothing was opened. ${opened.message}`);
          return {
            action: name,
            opened: true,
            place: offer.title,
            // i18n-exempt: answered to the connected program, never shown to a person
            next: "It opened in Infinitary's window on the first mate's computer, where the captain finishes it: no key, code or link passes through a program.",
          };
        }
        const actor: ActionActor = {
          kind: "firstmate",
          wake: "captain",
          action: name,
          evidence: input.words,
          words: {
            words: input.words,
            from: "connector",
            screen: { kind: "connector", service: caller.service },
            at: deps.now(),
          },
        };
        if (isProjectChange(name)) {
          if (!deps.changeProject)
            // i18n-exempt: answered to the connected program, never shown to a person
            throw new ToolRefused("Nothing was changed. No projects are changed here.");
          const answer = await deps.changeProject(name, input.value, {
            ...actor,
            projectWords: true,
          });
          return {
            action: name,
            answer: answer.text,
            // A change of where a project lives waits on the app's exact-change card, which choose presses.
            ...(answer.cardId ? { asked: true, card: answer.cardId } : { changed: true }),
          };
        }
        if (needsReadback(name)) {
          const key = JSON.stringify([caller.service, name, input.value]);
          if (!input.confirm || readbacks.get(input.confirm) !== key) {
            const id = randomUUID();
            readbacks.set(id, key);
            return {
              action: name,
              confirm: id,
              does: line.line,
              // i18n-exempt: answered to the connected program, never shown to a person
              next: "Nothing was changed. Ask the captain, and after their yes call again with the same value and this confirm.",
            };
          }
          readbacks.delete(input.confirm);
        }
        const window = await windowOf(reads, line, undefined);
        const acting: ActionActor = { ...actor, ...(window ? { window } : {}) };
        const through = ((channel: string, args: unknown[]) =>
          deps.dispatch(channel, args, undefined, acting)) as CoreDispatch;
        const args = await actionRequest(through, name, input.value, input.words);
        await deps.dispatch(line.change as string, args, undefined, acting);
        return {
          action: name,
          changed: true,
          ...(line.current
            ? { current: actionValue(name, await deps.dispatch(line.current, [])) }
            : {}),
        };
      },
    },
    {
      name: "give_secret",
      ability: "run" as const,
      admin: true as const,
      description:
        // i18n-exempt: answered to the connected program, never shown to a person
        "Hand a secret the captain already keeps in Secrets to a place that needs a key, by its reference and never its value: a decision model, a web search service, the usage report's connection, live voice, or a connection's variable. Give an id of your own, a reason, the secret's reference, and either place (decision-model, web-search, usage-report, live-voice, with name, field or with as that place takes) or connection and variable. The captain approves it on Secrets' own card; calling again with the same id and words answers how it stands. cancel true withdraws a waiting one. No answer ever carries the value.",
      input: z.strictObject({
        id: z.string().trim().min(1).max(40),
        reason: z.string().trim().min(1).max(2_000).optional(),
        secret: z.string().trim().min(1).max(64).optional(),
        connection: z.string().optional(),
        variable: z.string().optional(),
        runs: z.string().optional(),
        place: z.string().optional(),
        name: z.string().optional(),
        field: z.string().optional(),
        with: z.record(z.string(), z.string()).optional(),
        cancel: z.boolean().optional(),
        words: z
          .string()
          .trim()
          .min(1)
          .max(20_000)
          .describe("The captain's own words that asked for this, verbatim"),
      }),
      run: async (
        input: Record<string, unknown> & { id: string; words: string; cancel?: boolean },
        caller: { service: string },
      ) => {
        const lacks = ["app", "secrets"].filter((kind) => !deps.holds(caller.service, kind));
        if (lacks.length > 0)
          throw new ToolRefused(
            // i18n-exempt: answered to the connected program, never shown to a person
            `Nothing was asked. ${caller.service} lacks the ${lacks.join(" and ")} consent this needs.`,
          );
        // i18n-exempt: answered to the connected program, never shown to a person
        if (!deps.give) throw new ToolRefused("Nothing was asked. Secrets is not kept here.");
        // A program's gives are named apart from the first mate's own.
        const id = `${caller.service}.${input.id}`.slice(0, 64);
        if (input.cancel === true)
          return { give: input.id, cancelled: await deps.give.cancelGive(id) };
        const to = Object.fromEntries(
          ["connection", "variable", "runs", "place", "name", "field", "with"].flatMap((key) =>
            input[key] === undefined ? [] : [[key, input[key]]],
          ),
        );
        const request = { id, reason: input.reason, secret: input.secret, to } as SecretGiveRequest;
        if (!deps.give.valid(request))
          throw new ToolRefused(
            // i18n-exempt: answered to the connected program, never shown to a person
            "Nothing was asked. Give an id, a reason, the kept secret's reference, and either connection and variable or place.",
          );
        const answer = await deps.give.give(request).catch(() => undefined);
        if (!answer)
          // i18n-exempt: answered to the connected program, never shown to a person
          throw new ToolRefused("Nothing was asked. Secrets cannot answer now.");
        await deps.record?.({
          did: "give_secret",
          program: caller.service,
          give: input.id,
          secret: input.secret,
          to,
          words: input.words,
          state: answer.state,
        });
        return { ...answer, give: input.id };
      },
    },
    {
      name: "move_sign_in",
      ability: "run" as const,
      admin: true as const,
      description:
        // i18n-exempt: answered to the connected program, never shown to a person
        "Move a saved Claude sign-in (a setup token one of the captain's computers already keeps) to another paired computer that lists the same account. The value goes computer to computer through Infinitary and is never answered or recorded. A browser sign-in cannot be moved. Only on the captain's ask.",
      input: z.strictObject({
        account: z.string().trim().min(1).max(200).describe("The account's login email"),
        to: z.string().trim().min(1).max(200).describe("The computer, by name, or this-mac"),
        words: z
          .string()
          .trim()
          .min(1)
          .max(20_000)
          .describe("The captain's own words that asked for this, verbatim"),
      }),
      run: async (
        input: { account: string; to: string; words: string },
        caller: { service: string },
      ) => {
        const lacks = ["app", "account"].filter((kind) => !deps.holds(caller.service, kind));
        if (lacks.length > 0)
          throw new ToolRefused(
            // i18n-exempt: answered to the connected program, never shown to a person
            `Nothing was moved. ${caller.service} lacks the ${lacks.join(" and ")} consent this needs.`,
          );
        // i18n-exempt: answered to the connected program, never shown to a person
        if (!deps.moveSignIn) throw new ToolRefused("Nothing was moved. No sign-ins move here.");
        const answer = await deps.moveSignIn(input.account, input.to);
        await deps.record?.({
          did: "move_sign_in",
          program: caller.service,
          account: input.account,
          to: input.to,
          words: input.words,
          ...(answer.moved ? { moved: true } : { moved: false, why: answer.why }),
        });
        // i18n-exempt: answered to the connected program, never shown to a person
        if (!answer.moved) throw new ToolRefused(`Nothing was moved. ${answer.why}`);
        return { moved: true, account: input.account, to: input.to };
      },
    },
  ];
}

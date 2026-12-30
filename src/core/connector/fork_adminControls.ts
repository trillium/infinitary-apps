import { randomUUID } from "node:crypto";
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
import { actionRequest, actionValue, windowOf } from "../pi/appTools";
import { ToolRefused } from "./toolRefusals";

/**
 * Fork: the first mate's app actions, offered to a connected program the
 * captain gave admin controls (docs/helper/fork_admin-controls.md). A change
 * runs as the captain's words through that program, so the catalog's own
 * rules apply and the record names the program.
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
};

/** Why a program is never offered an action, or null when it is. */
export function adminRefusal(name: ActionName): string | null {
  const line: ActionLine = ACTIONS[name];
  // i18n-exempt: answered to the connected program, never shown to a person
  if (name === "card-press") return "Press a card's button with choose.";
  if (name in WORDS_STAY_YOURS) return WORDS_STAY_YOURS[name] as string;
  if (WORDS_SWITCH_ACTIONS.has(name) || WORDS_ABOUT_PROGRAMS.has(name))
    // i18n-exempt: answered to the connected program, never shown to a person
    return "No program changes what programs may do through this tool.";
  if (WORDS_ARRIVAL_ONLY.has(name) || !line.change)
    // i18n-exempt: answered to the connected program, never shown to a person
    return "This opens a page or a field in Infinitary's window, where the captain finishes it.";
  // i18n-exempt: answered to the connected program, never shown to a person
  if (isProjectChange(name)) return "A project change goes through the first mate.";
  return null;
}

const actionName = z.enum(ACTION_NAMES as [ActionName, ...ActionName[]]);

export function adminControlTools(deps: AdminControlsDeps) {
  const reads = ((channel: string, args: unknown[]) =>
    deps.dispatch(channel, args)) as CoreDispatch;
  /** A read-back waits here for the same program's second call with the same value. */
  const readbacks = new Map<string, string>();

  return [
    {
      name: "app_state",
      ability: "run" as const,
      admin: true as const,
      description:
        // i18n-exempt: answered to the connected program, never shown to a person
        "Infinitary's own settings and actions. Bare: every action app_change can run, by area. With action: what it does, the value it takes and the current value.",
      input: z.strictObject({ action: actionName.optional() }),
      run: async (input: { action?: ActionName }) => {
        if (!input.action) {
          const areas: Record<string, string[]> = {};
          for (const name of ACTION_NAMES) {
            if (adminRefusal(name)) continue;
            const line: ActionLine = ACTIONS[name];
            areas[line.area] = [...(areas[line.area] ?? []), name];
          }
          return { areas };
        }
        const name = input.action;
        const line: ActionLine = ACTIONS[name];
        const refused = adminRefusal(name);
        return {
          action: name,
          does: line.line,
          ...(refused ? { refused } : {}),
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
        "Run one of Infinitary's settings actions on the captain's words, without the first mate: account pause, prefer, Use when, Use on and the rest app_state lists. Use it only for what the captain asked. A destructive act answers confirm first; call again with the same value and that confirm only after the captain says yes.",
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
          action: ActionName;
          value: Record<string, unknown>;
          words: string;
          confirm?: string;
        },
        caller: { service: string },
      ) => {
        const name = input.action;
        const line: ActionLine = ACTIONS[name];
        const refused = adminRefusal(name);
        // i18n-exempt: answered to the connected program, never shown to a person
        if (refused) throw new ToolRefused(`Nothing was changed. ${refused}`);
        const lacks = wordsConsentKinds(name).filter((kind) => !deps.holds(caller.service, kind));
        if (lacks.length > 0)
          throw new ToolRefused(
            // i18n-exempt: answered to the connected program, never shown to a person
            `Nothing was changed. ${caller.service} lacks the ${lacks.join(" and ")} consent this needs.`,
          );
        if (needsReadback(name)) {
          const asked = JSON.stringify([caller.service, name, input.value]);
          if (!input.confirm || readbacks.get(input.confirm) !== asked) {
            const id = randomUUID();
            readbacks.set(id, asked);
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
          ...(window ? { window } : {}),
        };
        const asked = ((channel: string, args: unknown[]) =>
          deps.dispatch(channel, args, undefined, actor)) as CoreDispatch;
        const args = await actionRequest(asked, name, input.value, input.words);
        await deps.dispatch(line.change as string, args, undefined, actor);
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

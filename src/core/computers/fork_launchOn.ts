import { type AccountView, standingCutOff } from "@shared/accounts";
import { type ModelRuleVerdict, patternId } from "@shared/fork_accountModels";
import { namesOffering, offeringKey } from "@shared/modelSlots";
import { accountKeyOn } from "../placed/accountKeys";
import type { AccountSelector } from "../routing/accountRouter";
import type { AccountFacts } from "./accountFacts";
import { type Lane, laneModelOf, laneReading, laneWait } from "./fork_laneAsk";

/**
 * Launching a task on a named account of a named computer (fork;
 * docs/helper/fork_task-own-account.md): the check made before the ask is
 * written. It reads the same account facts and the same selector every pick
 * reads (`AccountSelectors`), so a pause, a lost sign-in, a withheld client,
 * Use on and Use when refuse it here exactly as they would skip the account
 * at a pick. A refusal says what passes and changes nothing; it never
 * names or chooses another account or computer for the task.
 */

/** What the caller named: the task, the account and the computer the ask is for. */
export type AccountAskInput = {
  /** The account as the caller named it: its login email, its name in Settings, or its id. */
  name: string;
  /** The task, as a refusal names it. */
  handle: string;
  taskId: string;
  /** The computer the task is asked to run on: null is the first mate's own. */
  deviceId: string | null;
  /** That computer in words. */
  computer: string;
  /** The model named for the task (`override_model_id`), if one is. */
  model?: string;
  /**
   * The one model the task is pinned to beside the account, as the caller
   * named it: its key, its id or plain words such as "Fable week"
   * (docs/helper/fork_usage-lanes.md). Unlike `model`, the account has to
   * list it, and the answer says which allowance the two draw on.
   */
  lane?: string;
  /**
   * Admin force (docs/helper/fork_admin-force.md): go past the account's
   * pause, Use on and Use when. Sign-in and withholding checks still hold.
   */
  force?: boolean;
};

export type AccountAskAnswer =
  | { ok: true; key: string; label: string; note?: string; lane?: Lane; force?: true }
  | {
      ok: false;
      refused: string;
      /** The reason alone, as a list of lanes shows it (`fork_lanes.ts`). */
      why?: string;
    };

export type AccountAskDeps = {
  facts(deviceId: string | null): AccountFacts | null | undefined;
  at(
    deviceId: string | null,
  ): Pick<AccountSelector, "allows" | "ruleAllows" | "projectOf" | "activeAccount">;
  /** Why an account row serves nothing now (`withheldReasonOf`). */
  withheld(account: AccountView, now: number): string | undefined;
  now(): number;
  /** The models a paused account of this Mac would list, which `facts().served` leaves out. */
  listed?(account: AccountView): readonly { provider: string; id: string; name?: string }[];
  /**
   * Why the account model rules keep an account, by its key at the home, from
   * a model (docs/fork_account-models.md). No admin force passes them.
   */
  modelRule?(accountKey: string, model: { provider: string; id: string }): ModelRuleVerdict;
};

/** An account as a refusal names it: its name, its login where one is known, and its id. */
function named(account: AccountView): string {
  const login = account.identity ?? account.tokenLogin?.login;
  return `${account.label}${login && login !== account.label ? ` <${login}>` : ""} [id ${account.id}]`;
}

function namesOf(account: AccountView): string[] {
  return [account.identity, account.tokenLogin?.login, account.label]
    .filter((word): word is string => Boolean(word))
    .map((word) => word.trim().toLowerCase());
}

export function resolveAccountAsk(deps: AccountAskDeps, input: AccountAskInput): AccountAskAnswer {
  const { handle, taskId, deviceId, computer } = input;
  // i18n-exempt: a tool answer served only to the first mate, in English
  const refuse = (why: string, passes: string): AccountAskAnswer => ({
    ok: false,
    refused: `${handle} was not put on that account: ${why} Nothing changed, and no other account or computer was chosen for it. ${passes}`,
    why,
  });
  const facts = deps.facts(deviceId);
  // i18n-exempt: a tool answer served only to the first mate, in English
  if (!facts)
    return refuse(
      `${computer} has not said which accounts it has, so it is out of reach or still connecting.`,
      `It passes once ${computer} is connected and lists the account.`,
    );
  const now = deps.now();
  const asked = input.name.trim();
  const byId = facts.accounts.filter((account) => account.id === asked);
  const matches =
    byId.length > 0
      ? byId
      : facts.accounts.filter((account) => namesOf(account).includes(asked.toLowerCase()));
  const listed = (rows: readonly AccountView[]) => rows.map(named).join("; ") || "none";
  // i18n-exempt: a tool answer served only to the first mate, in English
  if (matches.length === 0)
    return refuse(
      `no account on ${computer} is named "${asked}".`,
      `Name one of its accounts by login email, name or id: ${listed(facts.accounts)}.`,
    );
  // i18n-exempt: a tool answer served only to the first mate, in English
  if (matches.length > 1)
    return refuse(
      `"${asked}" names ${matches.length} accounts on ${computer}.`,
      `Pass the id of one: ${listed(matches)}.`,
    );
  const account = matches[0] as AccountView;
  const force = input.force === true;
  // i18n-exempt: a tool answer served only to a connected program, in English
  if (force && deviceId !== null)
    return refuse(
      `admin_force works only on this computer's own accounts, not on ${computer}.`,
      "It passes without admin_force there, or with computer this-mac.",
    );
  const selector = deps.at(deviceId);
  const who = `${named(account)} on ${computer}`;
  const serving = facts.accounts.filter(
    (row) =>
      row.id !== account.id &&
      row.providerId === account.providerId &&
      row.enabled &&
      row.connected &&
      row.needsReauth !== true &&
      deps.withheld(row, now) === undefined,
  );
  // i18n-exempt: a tool answer served only to the first mate, in English
  const others =
    serving.length > 0 ? ` Or name an account there that serves now: ${listed(serving)}.` : "";
  // i18n-exempt: a tool answer served only to the first mate, in English
  if (!account.enabled && !force)
    return refuse(
      `${who} is paused.`,
      `It passes once that account is resumed (app_change account-pause with paused false).${others}`,
    );
  // i18n-exempt: a tool answer served only to the first mate, in English
  if (account.needsReauth === true || !account.connected)
    return refuse(
      `${who} is signed out.`,
      `It passes once that account is signed in again on ${computer}.${others}`,
    );
  const withheld = deps.withheld(account, now);
  // i18n-exempt: a tool answer served only to the first mate, in English
  if (withheld)
    return refuse(
      `${who} is withheld (${withheld}${account.detail ? `: ${account.detail}` : ""}).`,
      `It passes once that clears.${others}`,
    );
  const active = selector.activeAccount(account.providerId);
  // i18n-exempt: a tool answer served only to the first mate, in English
  if (active !== undefined && active !== account.id)
    return refuse(
      `${who} is not its provider's active account, and that provider serves on one account at a time.`,
      "It passes once that account is the active one (app_change account-prefer).",
    );
  // i18n-exempt: a tool answer served only to the first mate, in English
  if (!force && !selector.allows(account.id, selector.projectOf(taskId)))
    return refuse(
      `${who} leaves this task's project out of its Use on.`,
      `It passes once its Use on includes the project (app_change account-use-on).${others}`,
    );
  // i18n-exempt: a tool answer served only to the first mate, in English
  if (!selector.ruleAllows(account.id, taskId, force))
    return refuse(
      `${who} is skipped by its own Use when rule for this task now.`,
      `It passes once that rule lets it serve (app_change account-use-when), or, for an account on Only when I say, while it is Prefer for crew work (app_change account-prefer).${others}`,
    );
  const model = input.model?.trim();
  // The account model rules are hard limits: they refuse a named model with or without admin_force.
  const key = accountKeyOn(deviceId, account.id);
  const ruled = (id: string): AccountAskAnswer | undefined => {
    const verdict = deps.modelRule?.(key, { provider: account.providerId, id });
    if (!verdict || verdict.ok) return undefined;
    // i18n-exempt: a tool answer served only to the first mate or a connected program, in English
    return refuse(
      verdict.by === "account"
        ? `${who} may run only ${verdict.models.map(patternId).join(", ")} by its models rule, and this task names ${id}.`
        : `${patternId(verdict.model)} is kept to ${verdict.on.length === 1 ? "another account" : "other accounts"} by its rule, so ${who} may not run ${id}.`,
      `No admin_force passes a models rule. It passes with a model that account may run, with an account the rule allows, or once the rule changes (app_change allowed-models or model-only-on).`,
    );
  };
  // A model the account lists is read against the rules by its id. One it does
  // not list, as a rule's own narrowing of that list leaves it, is read by the
  // id or key it was named with, so the refusal names the rule and not only a
  // missing model; plain words name no id and get the list's own refusal.
  const ruledWord = (word: string): AccountAskAnswer | undefined =>
    /\s/.test(word)
      ? undefined
      : ruled(
          word.startsWith(`${account.providerId}/`)
            ? word.slice(account.providerId.length + 1)
            : word,
        );
  const said = facts.served?.find((entry) => entry.accountId === account.id)?.models ?? [];
  const list = force && said.length === 0 ? [...(deps.listed?.(account) ?? [])] : said;
  const forced = force ? { force: true as const } : {};
  const listedModel = model ? list.find((entry) => namesOffering(model, entry)) : undefined;
  const unlisted = model !== undefined && listedModel === undefined;
  const refusedModel = listedModel ? ruled(listedModel.id) : model ? ruledWord(model) : undefined;
  if (refusedModel) return refusedModel;
  // i18n-exempt: a tool answer served only to the first mate, in English
  if (model && list.length > 0 && unlisted)
    return refuse(
      `${who} does not serve ${model}, the model named for this task.`,
      "It passes with a model that account lists, or with the task's model cleared (override_model_id empty).",
    );
  if (input.lane !== undefined) {
    const found = list.length > 0 ? laneModelOf(input.lane, list) : undefined;
    const refusedLane = found?.ok
      ? ruled(found.model.id)
      : !found?.matches.length
        ? ruledWord(input.lane.trim())
        : undefined;
    if (refusedLane) return refusedLane;
    // i18n-exempt: a tool answer served only to the first mate or a connected program, in English
    if (!found)
      return refuse(
        `${who} has not said which models it serves, so no one model there can be promised.`,
        `It passes once that account lists its models.${others}`,
      );
    // i18n-exempt: a tool answer served only to the first mate or a connected program, in English
    if (!found.ok)
      return refuse(
        found.matches.length > 0
          ? `"${input.lane}" names ${found.matches.length} models of ${who}.`
          : `${who} does not serve ${input.lane}.`,
        `It passes with one model that account lists: ${(found.matches.length > 0 ? found.matches : list).map((entry) => entry.id).join(", ")}.`,
      );
    const lane: Lane = {
      model: offeringKey(found.model),
      modelName: found.model.name ?? found.model.id,
      ...laneReading(account, found.model, facts.quota?.providers, now),
    };
    const waits = laneWait(lane);
    // i18n-exempt: a tool answer served only to the first mate or a connected program, in English
    return {
      ok: true,
      key: accountKeyOn(deviceId, account.id),
      label: named(account),
      lane,
      ...forced,
      ...(waits
        ? {
            note: `${waits.names} is spent${waits.until ? ` until ${waits.until}` : ""}: the task waits for it there and takes no other model, no other account and no credits.`,
          }
        : {}),
    };
  }
  const spent = standingCutOff(account, now);
  // i18n-exempt: a tool answer served only to the first mate, in English
  return {
    ok: true,
    key: accountKeyOn(deviceId, account.id),
    label: named(account),
    ...forced,
    ...(spent?.class === "no_headroom"
      ? {
          note: `Its allowance is spent${spent.resetsAt ? ` until ${new Date(spent.resetsAt).toISOString()}` : ""}: the task waits for it there and moves to no other account.`,
        }
      : {}),
  };
}

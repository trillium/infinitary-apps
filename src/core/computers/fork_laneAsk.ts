import { type AccountView, standingCutOff } from "@shared/accounts";
import { namesOffering, offeringKey } from "@shared/modelSlots";
import type { QuotaProviderView, QuotaWindowView } from "@shared/quota";
import { classifyProviderWindows } from "@shared/quotaSignals";
import type { ComputerServedModel } from "@shared/signIns";
import { seatTool } from "../axi/appToolWords";
import { allowanceRowProviderOf, routingRow, scopeAppliesToModel } from "../quota/catalog";

/**
 * A lane (fork; docs/helper/fork_usage-lanes.md): one account of one
 * computer and one exact model. The two together decide which allowance a
 * task draws on, so a task pinned to a lane (`WorkShape.account_ask` and
 * `WorkShape.model_ask`) draws on those buckets and no others. This file
 * reads which buckets those are, and what is not known of them.
 */

/** One allowance window a lane draws on. */
export type LaneBucket = {
  /** The window as Settings names it: "session", "weekly", "Fable weekly". */
  name: string;
  /** Whether every model of the account draws on it, or this model alone. */
  of: "every model" | "this model";
  percent_used?: number;
  /** When it resets, ISO 8601. */
  resets_at?: string;
  spent?: true;
};

export type LaneReading = {
  buckets: LaneBucket[];
  /** What the reading does not say, in words; never guessed at. */
  unknown: string[];
};

/** A lane's model as the launch resolved it, with the buckets it draws on now. */
export type Lane = LaneReading & {
  /** The exact model, `provider/id`. */
  model: string;
  modelName: string;
};

/** The weekly a refusal names when it names no model, as Fable's does (docs/quota.md). */
const UNNAMED_MODEL_WEEKLY = "seven_day_overage_included";

function bucketOf(window: QuotaWindowView, of: LaneBucket["of"], now: number): LaneBucket {
  const ahead = window.resetsAtMs === undefined || window.resetsAtMs > now;
  const left = ahead ? window.percentRemaining : undefined;
  return {
    name: window.label,
    of,
    ...(left !== undefined ? { percent_used: Math.round(100 - left) } : {}),
    ...(ahead && window.resetsAtMs !== undefined
      ? { resets_at: new Date(window.resetsAtMs).toISOString() }
      : {}),
    ...(left !== undefined && left <= 0 ? { spent: true as const } : {}),
  };
}

/**
 * The buckets a model on an account draws on, from that account's own
 * reading by the rule routing reads it with (`classifyProviderWindows`,
 * `scopeAppliesToModel`), and in words what the reading leaves open. A
 * Claude model may have a week of its own; a reading that lists no model's
 * week cannot say whether this one has, so that is said and never assumed.
 */
export function laneReading(
  account: AccountView,
  model: { provider: string; id: string },
  readings: readonly QuotaProviderView[] | undefined,
  now: number,
): LaneReading {
  const buckets: LaneBucket[] = [];
  const unknown: string[] = [];
  const provider = allowanceRowProviderOf(account.providerId);
  const row = routingRow(
    readings?.find((entry) => entry.accountId === account.id && entry.provider === provider),
    now,
  );
  const claude = account.providerId === "anthropic-claude";
  const hold = account.modelHolds?.find((held) => held.model === model.id && held.resetsAt > now);
  // i18n-exempt: read by a connected program or the first mate, never shown to a person
  if (!row || row.windows.length === 0)
    unknown.push("this account has no allowance reading now, so what is used is not known");
  else {
    const { bounding, scoped, excluded } = classifyProviderWindows(row.provider, row.windows);
    const own = [...scoped].filter(
      ([scope]) => scope.startsWith("model:") && scopeAppliesToModel(scope, model.id),
    );
    const noModelWeek = ![...scoped.keys()].some((key) => key.startsWith("model:"));
    // i18n-exempt: which models a bucket is for, as the tool answers name it
    for (const window of bounding) buckets.push(bucketOf(window, "every model", now));
    // i18n-exempt: which models a bucket is for, as the tool answers name it
    for (const [, windows] of own)
      for (const window of windows) buckets.push(bucketOf(window, "this model", now));
    // i18n-exempt: read by a connected program or the first mate, never shown to a person
    for (const bucket of buckets)
      if (bucket.percent_used === undefined)
        unknown.push(`the reading does not say how much of ${bucket.name} is used`);
    // i18n-exempt: read by a connected program or the first mate, never shown to a person
    if (claude && !row.windows.some((window) => window.id === "five_hour"))
      unknown.push("the reading leaves out the 5-hour session, which every model draws on too");
    // i18n-exempt: read by a connected program or the first mate, never shown to a person
    if (claude && noModelWeek)
      unknown.push(
        "the reading lists no model's own week, so whether this model has one, and what is left of it, is not known",
      );
    const refused = excluded.find(
      (window) =>
        window.id === UNNAMED_MODEL_WEEKLY &&
        (window.percentRemaining ?? 100) <= 0 &&
        (window.resetsAtMs ?? 0) > now,
    );
    // i18n-exempt: read by a connected program or the first mate, never shown to a person
    if (refused && noModelWeek)
      unknown.push(
        "a newer model's own week was refused on this account, and the refusal does not say which model's",
      );
  }
  // i18n-exempt: read by a connected program or the first mate, never shown to a person
  if (hold && !buckets.some((bucket) => bucket.of === "this model" && bucket.spent))
    buckets.push({
      name: "this model's own limit",
      of: "this model",
      percent_used: 100,
      resets_at: new Date(hold.resetsAt).toISOString(),
      spent: true,
    });
  const cutOff = standingCutOff(account, now);
  // i18n-exempt: read by a connected program or the first mate, never shown to a person
  if (cutOff?.class === "no_headroom" && !buckets.some((bucket) => bucket.spent))
    buckets.push({
      name: "the account's allowance",
      of: "every model",
      percent_used: 100,
      ...(cutOff.resetsAt ? { resets_at: new Date(cutOff.resetsAt).toISOString() } : {}),
      spent: true,
    });
  return { buckets, unknown };
}

/** What a spent lane waits for: its spent buckets and the last of their resets; undefined with room. */
export function laneWait(reading: LaneReading): { names: string; until?: string } | undefined {
  const spent = reading.buckets.filter((bucket) => bucket.spent);
  if (spent.length === 0) return undefined;
  const resets = spent.map((bucket) => bucket.resets_at);
  const until = resets.includes(undefined) ? undefined : (resets as string[]).sort().at(-1);
  return {
    names: spent.map((bucket) => bucket.name).join(" and "),
    ...(until ? { until } : {}),
  };
}

/** The buckets in one line, for the task's timeline and a launch's answer. */
export function laneWords(lane: Lane): string {
  // i18n-exempt: the task's timeline line and tool answers, in the English update_task writes
  const buckets = lane.buckets.map(
    (bucket) =>
      `${bucket.name} ${bucket.percent_used === undefined ? "use not known" : `${bucket.percent_used}% used`}${bucket.resets_at ? ` until ${bucket.resets_at}` : ""}`,
  );
  // i18n-exempt: the task's timeline line and tool answers, in the English update_task writes
  return `only ${lane.modelName} (${lane.model})${buckets.length > 0 ? `, drawing on ${buckets.join(", ")}` : ""}${lane.unknown.length > 0 ? `; ${lane.unknown.join("; ")}` : ""}`;
}

/** A name in words as one list of tokens: "Fable's 5.2" and "claude-fable-5-2" both hold fable, 5, 2. */
function tokensOf(words: string): string[] {
  return words
    .toLowerCase()
    .replace(/['’]s\b/g, "")
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

/** Words that say "the bucket of" a model rather than name it. */
const BUCKET_WORDS = new Set([
  "the",
  "week",
  "weekly",
  "bucket",
  "allowance",
  "limit",
  "lane",
  "usage",
  "own",
]);

/** The version a model's id ends in, as numbers; a dated snapshot's date is no version. */
function versionOf(id: string): number[] {
  return tokensOf(id)
    .filter((token) => /^\d{1,3}$/.test(token))
    .map(Number);
}

function newerFirst(a: ComputerServedModel, b: ComputerServedModel): number {
  const [x, y] = [versionOf(a.id), versionOf(b.id)];
  for (let at = 0; at < Math.max(x.length, y.length); at++)
    if ((x[at] ?? -1) !== (y[at] ?? -1)) return (y[at] ?? -1) - (x[at] ?? -1);
  return 0;
}

export type LaneModelAnswer =
  | { ok: true; model: ComputerServedModel }
  | { ok: false; matches: ComputerServedModel[] };

/**
 * The one model of an account's own list a launch names: its key, its id,
 * or plain words such as "Fable week" or "Fable 5.2". A family word stands
 * for the newest model of that family the account lists, and the answer
 * names it; words that fit two families, or two models of one version, name
 * none, so the caller is asked for the id.
 */
export function laneModelOf(
  asked: string,
  listed: readonly ComputerServedModel[],
): LaneModelAnswer {
  const name = asked.trim();
  const exact =
    listed.find((model) => offeringKey(model) === name) ??
    listed.find((model) => namesOffering(name, model));
  if (exact) return { ok: true, model: exact };
  const wanted = tokensOf(name).filter((token) => !BUCKET_WORDS.has(token));
  if (wanted.length === 0) return { ok: false, matches: [] };
  const holds = (words: string) => {
    const tokens = tokensOf(words);
    return tokens.some((_, start) => wanted.every((token, at) => tokens[start + at] === token));
  };
  const matches = listed
    .filter((model) => holds(model.id) || holds(model.name ?? ""))
    .sort(newerFirst);
  const [first, second] = matches;
  if (!first) return { ok: false, matches: [] };
  const family = (model: ComputerServedModel) =>
    tokensOf(model.id)
      .filter((token) => !/^\d+$/.test(token))
      .join("-");
  const oneFamily = matches.every((model) => family(model) === family(first));
  if (!oneFamily || (second && newerFirst(first, second) === 0)) return { ok: false, matches };
  return { ok: true, model: first };
}

type Asked = { shape?: { model_ask?: string } | null } | null | undefined;

/** A task's own model (`WorkShape.model_ask`) off its record, or undefined for one any model serves. */
export function modelAskOf(record: Asked): string | undefined {
  return record?.shape?.model_ask || undefined;
}

/** Reads a task's own model off its record, for a holder of the tasks that knows less of them. */
export function modelAskReader(tasks: {
  get(taskId: string): unknown;
}): (taskId: string) => string | undefined {
  return (taskId) => modelAskOf(tasks.get(taskId) as Asked);
}

/** Whether a start or a session on `model` keeps the task's own model: true for a task asked onto none. */
export function runsOnAskedModel(
  record: Asked,
  model: { provider: string; id: string } | undefined,
): boolean {
  const ask = modelAskOf(record);
  return !ask || (model !== undefined && offeringKey(model) === ask);
}

/** Why a start is refused when routing would put a pinned task on another model. */
// i18n-exempt: a could-not-start reason served to the first mate, as the other start refusals are.
export const ASKED_MODEL_NOT_SERVING = `This task is asked to run on one model of one account, which cannot serve it now, so it did not start and took no other model. It starts once that model serves again there, or once ${seatTool("update_task")} --account names another account and model or any.`;

/** Why a pinned task takes no other model, or undefined for a task asked onto none. */
export function modelMoveLeavesAsk(record: Asked, handle: string): string | undefined {
  const ask = modelAskOf(record);
  if (!ask) return undefined;
  // i18n-exempt: a tool answer served to the first mate, and the app's own words where a door shows it
  return `${handle} keeps its model: it is asked to run on one model (${ask}) of one account, so its allowance is never swapped for another. Nothing changed. While that allowance is spent the task waits for its reset. ${seatTool("update_task")} --account any lets another model and account take it.`;
}

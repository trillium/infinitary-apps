import { z } from "zod";

/**
 * The Fable account (docs/use-when.md, "The Fable account"): with two Claude
 * logins or more, one of them serves only Fable until its own Fable
 * allowance is spent, every other login serves every model but Fable, and
 * the Fable login passes to the next login once a week. A login is compared
 * across computers by `loginKey`, so the same Claude account signed in on
 * several computers is one login. Kept at the home in one settings row,
 * `fable-account`.
 */

export const FABLE_WEEK_MS = 7 * 24 * 60 * 60 * 1000;

export const fableAccountSettingSchema = z.strictObject({
  on: z.boolean(),
  /** The login that holds Fable (`loginKey`), absent until one is chosen. */
  login: z.string().min(1).max(320).optional(),
  /** When that login took Fable, in ms: the weekly swap counts from it. */
  since: z.number().int().nonnegative().optional(),
});
export type FableAccountSetting = z.infer<typeof fableAccountSettingSchema>;

/** A home with no row: on, as the fork's settings start, with no login chosen yet. */
export const FABLE_ACCOUNT_DEFAULT: FableAccountSetting = { on: true };

/** What Settings and the first mate read of the rule. */
export const fableAccountViewSchema = z.strictObject({
  ok: z.literal(true),
  on: z.boolean(),
  /** The login that serves Fable now; absent while the rule is off or needs a second login. */
  holder: z.string().optional(),
  /** When the weekly swap next moves it, in ms. */
  nextSwapAt: z.number().optional(),
  /** Every Claude login that is on, on every computer, by `loginKey`, sorted. */
  logins: z.array(z.string()),
});
export type FableAccountView = z.infer<typeof fableAccountViewSchema>;

/** One change from Settings or the first mate: the switch, a chosen login, or the swap now. */
export const fableAccountChangeSchema = z.union([
  z.strictObject({ on: z.boolean() }),
  z.strictObject({ login: z.string().min(1).max(320) }),
  z.strictObject({ swap: z.literal(true) }),
]);
export type FableAccountChange = z.infer<typeof fableAccountChangeSchema>;

/**
 * One login as every computer can compare it: the email its provider names
 * or the login its setup token signs in as, when known, else its label,
 * trimmed and lowercased.
 */
export function loginKey(account: {
  identity?: string | undefined;
  tokenLogin?: string | undefined;
  label?: string | undefined;
}): string | undefined {
  const key = (account.identity ?? account.tokenLogin ?? account.label)?.trim().toLowerCase();
  return key ? key : undefined;
}

/** Whether a model id names Fable: "fable" is one of its words, as in claude-fable-5-2. */
export function isFableModel(modelId: string): boolean {
  return modelId
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .includes("fable");
}

/**
 * Whether an allowance window is Fable's own: a model-scoped window
 * (`model:<slug>`) or a Claude per-model weekly (`seven_day_<slug>`) whose
 * model is Fable, as `classifyProviderWindows` scopes them.
 */
function fableWindow(windowId: string): boolean {
  const scoped =
    windowId.match(/^model:(.+?)(?::\d+[a-z]+)?$/) ?? windowId.match(/^seven_day_(.+)$/);
  return scoped?.[1] !== undefined && isFableModel(scoped[1]);
}

type Window = {
  id: string;
  percentRemaining?: number | undefined;
  resetsAtMs?: number | undefined;
};

/** Whether a reading's own Fable window is spent and its reset is still ahead. */
export function fableWindowSpent(windows: readonly Window[], now: number): boolean {
  return windows.some(
    (window) =>
      fableWindow(window.id) &&
      window.percentRemaining !== undefined &&
      window.percentRemaining <= 0 &&
      (window.resetsAtMs === undefined || window.resetsAtMs > now),
  );
}

/** The least percent left among a reading's own Fable windows, or undefined with none. */
export function fableLeftIn(windows: readonly Window[]): number | undefined {
  const left = windows
    .filter((window) => fableWindow(window.id) && window.percentRemaining !== undefined)
    .map((window) => window.percentRemaining as number);
  return left.length > 0 ? Math.min(...left) : undefined;
}

/** The logins once each, sorted, so every reader steps through them in one order. */
function sortedLogins(logins: readonly string[]): string[] {
  return [...new Set(logins)].sort();
}

/**
 * The login that serves Fable now, while the rule holds: it is on, a login
 * is chosen, that login is still among `logins`, and there are two or more.
 * Undefined otherwise, when every account serves as it would without it.
 */
export function fableHolder(
  setting: FableAccountSetting,
  logins: readonly string[],
): string | undefined {
  const all = sortedLogins(logins);
  if (!setting.on || !setting.login || all.length < 2) return undefined;
  return all.includes(setting.login) ? setting.login : undefined;
}

/**
 * Whether an account signed in as `login` may serve `modelId` while `holder`
 * holds Fable: Fable only on the holder; every other model only off it,
 * or on it too once its own Fable allowance is spent. An account whose
 * login is unknown is never the holder.
 */
export function fableAllows(
  holder: string,
  login: string | undefined,
  modelId: string,
  holderFableSpent: boolean,
): boolean {
  const holds = login === holder;
  if (isFableModel(modelId)) return holds;
  return !holds || holderFableSpent;
}

/** When the weekly swap next moves the Fable login, while the rule holds. */
export function nextSwapAt(setting: FableAccountSetting): number | undefined {
  return setting.since === undefined ? undefined : setting.since + FABLE_WEEK_MS;
}

/**
 * What the clock makes of the setting now, or undefined when nothing moves.
 * With the rule on and two logins or more: with no login chosen, the login
 * with the most Fable left takes it (`fableLeft`; unknown counts least,
 * sorted order breaks ties); a login held for a whole week passes to the
 * next login in sorted order, one step for each week passed, the week still
 * counted from when it began. A chosen login that no computer lists now
 * (one not heard from since a restart, say) keeps its week, while the rule
 * leaves every account serving as usual; at the week's end the login with
 * the most Fable left takes it from then.
 */
export function fableTick(
  setting: FableAccountSetting,
  logins: readonly string[],
  now: number,
  fableLeft: (login: string) => number | undefined,
): { next: FableAccountSetting; moved: "chosen" | "swapped" } | undefined {
  const all = sortedLogins(logins);
  if (!setting.on || all.length < 2) return undefined;
  const choose = () => {
    const ranked = all
      .map((login, index) => ({ login, index, left: fableLeft(login) ?? -1 }))
      .sort((a, b) => b.left - a.left || a.index - b.index);
    return {
      next: { on: true, login: ranked[0]?.login as string, since: now },
      moved: "chosen" as const,
    };
  };
  if (!setting.login) return choose();
  const listed = all.includes(setting.login);
  if (setting.since === undefined)
    return listed
      ? { next: { on: true, login: setting.login, since: now }, moved: "chosen" }
      : choose();
  const weeks = Math.floor((now - setting.since) / FABLE_WEEK_MS);
  if (weeks < 1) return undefined;
  if (!listed) return choose();
  const at = all.indexOf(setting.login);
  return {
    next: {
      on: true,
      login: all[(at + weeks) % all.length] as string,
      since: setting.since + weeks * FABLE_WEEK_MS,
    },
    moved: "swapped",
  };
}

/**
 * The setting after one change: the switch keeps the chosen login; a
 * chosen login, or Swap now's next login in sorted order, takes Fable from
 * now, so its week starts again.
 */
export function changeFableAccount(
  setting: FableAccountSetting,
  change: FableAccountChange,
  logins: readonly string[],
  now: number,
): FableAccountSetting {
  if ("on" in change) return { ...setting, on: change.on };
  if ("login" in change) return { on: setting.on, login: change.login, since: now };
  const all = sortedLogins(logins);
  if (all.length === 0) return setting;
  const at = setting.login ? all.indexOf(setting.login) : -1;
  return { on: setting.on, login: all[(at + 1) % all.length] as string, since: now };
}

/** The view Settings and the first mate read. */
export function fableAccountView(
  setting: FableAccountSetting,
  logins: readonly string[],
): FableAccountView {
  const holder = fableHolder(setting, logins);
  const next = holder ? nextSwapAt(setting) : undefined;
  return {
    ok: true,
    on: setting.on,
    ...(holder ? { holder } : {}),
    ...(next !== undefined ? { nextSwapAt: next } : {}),
    logins: sortedLogins(logins),
  };
}

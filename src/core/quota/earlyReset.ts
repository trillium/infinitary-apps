import type { CutOffClass } from "@shared/authFailure";
import { CLAUDE_PROVIDER_ID } from "@shared/providers";
import type { QuotaProviderView, QuotaWindowView } from "@shared/quota";
import {
  boundsNothing,
  CREW_NEAR_FLOOR_PERCENT,
  classifyProviderWindows,
} from "@shared/quotaSignals";
import { type KnownLogin, sameLogin } from "../claude/tokenLogin";
import { readingNow } from "../computers/accountFacts";
import type { AccountNow, Computer } from "../computers/computers";
import { contractChange } from "../connection/contractChanges";
import { accountKeyOn } from "../placed/accountKeys";
import { scopeAppliesToModel } from "./catalog";
import { SESSION_WINDOW_SECONDS } from "./pace";
import { lowestLeft, roomOf } from "./spentAllowance";

/**
 * A limit that reset earlier than its provider said (docs/quota.md, "A limit
 * that resets early"). A refused turn holds its account until the reset the
 * refusal named. An account whose only readings are its own turns, a
 * setup-token account, runs no turn while it is held, so nothing it says can
 * end the hold before then. Another account of the same login, on this
 * computer or any other, may still be read: when its reading shows the
 * window that was spent with room again, the hold ends and the work it
 * stopped goes on by the path every ended hold takes.
 */

/** A computer that takes the order to end such a hold (`early-limit-reset.md`). */
const ENDS_HOLD_EARLY = contractChange("early-limit-reset");

/**
 * How long after the stop a reading must have been taken. A provider's usage
 * numbers trail its refusals by minutes, a turn already running may still
 * spend, and two computers' clocks differ a little.
 */
const AFTER_STOP_MS = 10 * 60 * 1000;

/** Two times this close name one reset: a refusal's words round theirs, a reading does not. */
const SAME_RESET_MS = 60 * 1000;

/** The windows that bound every Claude plan, for a hold whose own window is not known. */
const PLAN_WINDOWS = ["five_hour", "seven_day"];
/**
 * The same for a hold that outlasts a session, which a session's limit never
 * does. Claude's usage answer can leave the session out, so asking about it
 * would keep such a hold until its named reset.
 */
const PLAN_WINDOWS_PAST_A_SESSION = ["seven_day"];

/**
 * How the client names a refusal by a newer model's weekly limit, such as
 * Fable's: never which model. The usage answer names it "model:" and the model.
 */
const UNNAMED_MODEL_WEEKLY = "seven_day_overage_included";

export type EarlyResets = {
  /**
   * Ends each hold a reading taken since shows has reset. Run at every new
   * reading; resolves once each order it sent was answered or failed.
   */
  read: () => Promise<void>;
};

/** An account's standing spent allowance as `AccountNow` says it; nothing for any other cut-off. */
export function spentHoldOf(
  cutOff: { class: CutOffClass; since: number; resetsAt?: number | undefined } | undefined,
): Pick<AccountNow, "spentHold"> {
  if (cutOff?.class !== "no_headroom" || cutOff.resetsAt === undefined) return {};
  return { spentHold: { since: cutOff.since, resetsAt: cutOff.resetsAt } };
}

type SpentHold = NonNullable<AccountNow["spentHold"]>;
type Reading = { computer: string | null; account: AccountNow; row: QuotaProviderView };
/** What one account's reading since a stop says of the limit that was spent. */
type Shown = { reader: string; measuredAt: number; left: "room" | "spent" };

export function earlyResets(options: {
  /** Every computer's own accounts, the home's under null (`ComputerPort.at`). */
  computers: {
    ids: () => readonly string[];
    at: (deviceId: string | null) => Pick<Computer, "id" | "reach" | "supports" | "signIns">;
  };
  /** The switch in Settings → Intelligence, read at each reading. */
  on: () => boolean;
  now: () => number;
  log?: (line: string) => void;
}): EarlyResets {
  /**
   * The last hold ended early on each account, and when each reader has read
   * the limit spent since. The same reset refused again means a reading was
   * wrong about this account, so room is believed again only from a reader
   * that itself read spent before it: two readers can disagree for good, as
   * two organizations behind one email do, and each reading would send the
   * stopped work into the same refusal.
   */
  const ended = new Map<string, { resetsAt: number; readSpent: Map<string, number> }>();
  const sending = new Set<string>();

  const readings = (at: number): Reading[] =>
    [null, ...options.computers.ids()].flatMap((deviceId) => {
      const said = options.computers.at(deviceId).signIns.now();
      const rows = readingNow(said?.allowance, at)?.providers ?? [];
      return (said?.accounts ?? []).flatMap((account) => {
        if (account.providerId !== CLAUDE_PROVIDER_ID) return [];
        const row = rows.find((entry) => entry.accountId === account.id);
        return row ? [{ computer: deviceId, account, row }] : [];
      });
    });

  /** What each reading of the hold's own login taken since it began shows of the limit it spent. */
  const readSince = (
    computer: string | null,
    account: AccountNow,
    hold: SpentHold,
    all: readonly Reading[],
  ): Shown[] => {
    const ownRow = all.find((at) => at.computer === computer && at.account.id === account.id)?.row;
    const scopes = spentScopes(ownRow, hold);
    return all.flatMap((at) => {
      // A held account's row says 0% until its named reset, whatever was
      // measured since (`withRejectedReadings`), so it is no reading of the login.
      if (at.account.spentHold || !onePlan(account, at.account)) return [];
      const { measuredAt } = at.row;
      if (measuredAt === undefined || measuredAt < hold.since + AFTER_STOP_MS) return [];
      const left = leftIn(at.row, scopes);
      return left ? [{ reader: accountKeyOn(at.computer, at.account.id), measuredAt, left }] : [];
    });
  };

  const endHold = async (
    computer: Pick<Computer, "id" | "signIns">,
    account: AccountNow,
    hold: SpentHold,
  ) => {
    const key = accountKeyOn(computer.id, account.id);
    if (sending.has(key)) return;
    sending.add(key);
    try {
      await computer.signIns.set({ kind: "limit-reset", accountId: account.id, since: hold.since });
      ended.set(key, { resetsAt: hold.resetsAt, readSpent: new Map() });
    } catch (error) {
      // i18n-exempt: an operator log, not a window string
      options.log?.(`an early reset could not be sent, so the next reading tries again: ${error}`);
    } finally {
      sending.delete(key);
    }
  };

  return {
    read: async () => {
      if (!options.on()) return;
      const at = options.now();
      let all: Reading[] | undefined;
      const orders: Promise<void>[] = [];
      for (const deviceId of [null, ...options.computers.ids()]) {
        const computer = options.computers.at(deviceId);
        for (const account of computer.signIns.now()?.accounts ?? []) {
          const hold = account.spentHold;
          if (!hold || account.providerId !== CLAUDE_PROVIDER_ID) continue;
          all ??= readings(at);
          const shown = readSince(deviceId, account, hold, all);
          const last = ended.get(accountKeyOn(deviceId, account.id));
          const again = last && sameReset(last.resetsAt, hold.resetsAt) ? last : undefined;
          for (const { reader, measuredAt, left } of shown)
            if (left === "spent") again?.readSpent.set(reader, measuredAt);
          const believed = shown.some(
            ({ reader, measuredAt, left }) =>
              left === "room" &&
              (!again || (again.readSpent.get(reader) ?? Number.POSITIVE_INFINITY) < measuredAt),
          );
          if (!believed) continue;
          const reach = computer.reach();
          if (reach !== "here" && reach !== "in-reach") continue;
          if (!computer.supports(ENDS_HOLD_EARLY)) continue;
          orders.push(endHold(computer, account, hold));
        }
      }
      await Promise.all(orders);
    },
  };
}

/**
 * Whether two Claude accounts spend one login's plan (`sameLogin`): by the
 * ids of their logins, else by their emails in one organization where both
 * name theirs. Where neither can say, an account matches only its own id,
 * which two computers share when they hold the same setup-token file.
 */
function onePlan(held: AccountNow, other: AccountNow): boolean {
  if (!held.loginIds || !other.loginIds) {
    const [ours, theirs] = [lower(held.organization), lower(other.organization)];
    if (ours && theirs && ours !== theirs) return false;
  }
  return sameLogin(knownLogin(held), knownLogin(other)) ?? held.id === other.id;
}

/** A token row whose login has no email says "Claude account" and digits, words two logins could share. */
function knownLogin(account: AccountNow): KnownLogin {
  const words = (account.tokenLogin ?? account.identity)?.trim();
  return { ...account.loginIds, ...(words?.includes("@") ? { email: words } : {}) };
}

const lower = (words: string | undefined) => words?.trim().toLowerCase() || undefined;
const sameReset = (a: number, b: number) => Math.abs(a - b) <= SAME_RESET_MS;

/**
 * What a window bounds: a model's weekly its model, and any other itself. A
 * refusal names a model's weekly "seven_day_opus" and the usage answer
 * "model:opus" or "model:" and the model's id, so two are one limit when
 * either names the other's model.
 */
const scopeOf = (window: QuotaWindowView): string =>
  [...classifyProviderWindows("claude", [window]).scoped.keys()][0] ?? window.id;
const sameScope = (spent: string, shown: string) =>
  spent === shown ||
  (spent === UNNAMED_MODEL_WEEKLY
    ? shown.startsWith("model:")
    : scopeAppliesToModel(spent, shown) || scopeAppliesToModel(shown, spent));

/**
 * The limits the held account's own row says are spent until the hold's reset,
 * else every plan's. A setup-token account's row names none once a computer
 * that runs work restarts: the hold is saved there, and what its turns said is
 * kept in memory. The home saves both.
 */
function spentScopes(own: QuotaProviderView | undefined, hold: SpentHold): readonly string[] {
  const named = (own?.windows ?? []).filter(
    (window) =>
      (window.id === UNNAMED_MODEL_WEEKLY || !boundsNothing(window.id)) &&
      (window.percentRemaining ?? 0) <= CREW_NEAR_FLOOR_PERCENT &&
      window.resetsAtMs !== undefined &&
      sameReset(window.resetsAtMs, hold.resetsAt),
  );
  if (named.length > 0) return named.map(scopeOf);
  const pastASession = hold.resetsAt - hold.since > SESSION_WINDOW_SECONDS * 1000 + SAME_RESET_MS;
  return pastASession ? PLAN_WINDOWS_PAST_A_SESSION : PLAN_WINDOWS;
}

/**
 * What a reading says of the limits that were spent, or undefined where it
 * says nothing: it leaves one of them out, or they have room and the plan has
 * none. Room is above the crew's near-floor line, in each of them and in every
 * window that bounds the whole plan; another model's weekly bounds neither.
 */
function leftIn(row: QuotaProviderView, spent: readonly string[]): Shown["left"] | undefined {
  if (row.status !== "ok" || row.stale) return undefined;
  const lefts = spent.map((scope) =>
    lowestLeft(row.windows.filter((window) => sameScope(scope, scopeOf(window)))),
  );
  if (lefts.includes(undefined)) return undefined;
  if (lefts.some((left) => (left ?? 0) <= CREW_NEAR_FLOOR_PERCENT)) return "spent";
  return (roomOf(row.windows).planLeft ?? 0) > CREW_NEAR_FLOOR_PERCENT ? "room" : undefined;
}

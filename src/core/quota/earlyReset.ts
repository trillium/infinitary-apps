import type { CutOffClass } from "@shared/authFailure";
import { CLAUDE_PROVIDER_ID } from "@shared/providers";
import type { QuotaProviderView } from "@shared/quota";
import { boundsNothing, CREW_NEAR_FLOOR_PERCENT } from "@shared/quotaSignals";
import { readingNow } from "../computers/accountFacts";
import type { AccountNow, Computer } from "../computers/computers";
import { contractChange } from "../connection/contractChanges";
import { accountKeyOn } from "../placed/accountKeys";
import { lowestLeft } from "./spentAllowance";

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
   * The last hold ended early on each account. The same reset refused again
   * means the reading was wrong about this account, so it is believed again
   * only after it has read spent since: otherwise every reading would send
   * the stopped work into the same refusal.
   */
  const ended = new Map<string, { resetsAt: number; readSpent: boolean }>();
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

  /** Whether the hold's own login was read since it began with its window spent, or with room. */
  const readSince = (
    computer: string | null,
    account: AccountNow,
    hold: SpentHold,
    all: readonly Reading[],
  ) => {
    const ownRow = all.find((at) => at.computer === computer && at.account.id === account.id)?.row;
    const windows = spentWindows(ownRow, hold);
    // A held account's row says 0% until its named reset, whatever was
    // measured since (`withRejectedReadings`), so it is no reading of the login.
    const shows = all
      .filter((at) => !at.account.spentHold && sameLogin(account, at.account))
      .map((at) => roomIn(at.row, windows, hold.since + AFTER_STOP_MS));
    return { spent: shows.includes("spent"), room: shows.includes("room") };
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
      ended.set(key, { resetsAt: hold.resetsAt, readSpent: false });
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
          const { spent, room } = readSince(deviceId, account, hold, all);
          const last = ended.get(accountKeyOn(deviceId, account.id));
          const again = last && sameReset(last.resetsAt, hold.resetsAt) ? last : undefined;
          if (again && spent) again.readSpent = true;
          if (!room || (again && !again.readSpent)) continue;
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
 * Whether two Claude accounts spend one login's plan: one login by the words
 * its provider says for it, in one organization where both name theirs. An
 * account whose login is not known yet matches only its own id, which two
 * computers share when they hold the same setup-token file.
 */
function sameLogin(held: AccountNow, other: AccountNow): boolean {
  const [ours, theirs] = [said(held.organization), said(other.organization)];
  if (ours && theirs && ours !== theirs) return false;
  const [mine, their] = [loginOf(held), loginOf(other)];
  return mine && their ? mine === their : held.id === other.id;
}

const said = (words: string | undefined) => words?.trim().toLowerCase() || undefined;
const loginOf = (account: AccountNow) => said(account.tokenLogin ?? account.identity);
const sameReset = (a: number, b: number) => Math.abs(a - b) <= SAME_RESET_MS;

/** The windows the held account's own row says reset when the hold does, else every plan's. */
function spentWindows(own: QuotaProviderView | undefined, hold: SpentHold): readonly string[] {
  const named = (own?.windows ?? []).filter(
    (window) =>
      !boundsNothing(window.id) &&
      window.resetsAtMs !== undefined &&
      sameReset(window.resetsAtMs, hold.resetsAt),
  );
  return named.length > 0 ? named.map((window) => window.id) : PLAN_WINDOWS;
}

/**
 * What a reading taken after `from` says of the windows that were spent, or
 * undefined where it says nothing: it was not measured then, or leaves one
 * of them out. A row made of an account's own turns has no measured time, so
 * it never counts. Room is above the crew's near-floor line in every window.
 */
function roomIn(
  row: QuotaProviderView,
  windows: readonly string[],
  from: number,
): "room" | "spent" | undefined {
  if (row.status !== "ok" || row.stale) return undefined;
  if (row.measuredAt === undefined || row.measuredAt < from) return undefined;
  const shown = new Set(
    row.windows.flatMap((window) => (window.percentRemaining === undefined ? [] : [window.id])),
  );
  if (!windows.every((id) => shown.has(id))) return undefined;
  return (lowestLeft(row.windows) ?? 0) > CREW_NEAR_FLOOR_PERCENT ? "room" : "spent";
}

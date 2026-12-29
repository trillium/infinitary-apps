import type { CrewCounts } from "@shared/events";
import { allowanceProviderOf } from "@shared/quota";
import type { UsageAccount, UsageNow } from "@shared/usageNow";
import { type KnownLogin, sameLogin } from "../claude/tokenLogin";
import { accountOnKey } from "../placed/accountKeys";
import type { AppDatabase } from "../storage/db";
import { taskReadTable } from "../storage/taskRecordFields";
import { FIRSTMATE_USAGE_TASK_ID } from "../storage/usageStore";

/**
 * The crew and account use read (docs/usage-now.md): how many crewmates work
 * now, and for every inference account its newest call, from the ledger
 * (`usage_events`) alone. Pure over what it is handed, so a test seeds a
 * ledger and hands the sign-ins it wants named; `usageNowHandlers.ts` hands
 * it the live ones.
 */

const DAY_MS = 86_400_000;
/** An account no sign-in holds is listed only while it called this recently. */
const RECENT_MS = 30 * DAY_MS;

/** An account some sign-in holds, named as Settings shows it. */
export type KnownAccount = {
  id: string;
  provider: string;
  /** The name Settings shows: what the person gave it, or a Claude account's email. */
  name: string;
  /** Who a Claude account signs in as, so one login's account ids become one row. */
  login?: KnownLogin;
};

/** One allowance reading of an account, from the newest quota snapshot that holds it. */
export type AllowanceReading = {
  accountId: string;
  measuredAt: number;
  windows: { label: string; percentRemaining?: number }[];
};

export type WorkingTask = {
  key: string;
  title: string;
  deviceId: string | null;
  accountId?: string;
  model?: string;
  startedAt?: number;
};

export type UsageNowInput = {
  db: Pick<AppDatabase, "prepare">;
  now: number;
  counts: CrewCounts;
  /** Whether the first mate's own turn is running now. */
  firstMateRunning?: boolean;
  working: readonly WorkingTask[];
  known: readonly KnownAccount[];
  /** The allowance as the newest readings say it; left out, no account shows percent used. */
  allowance?: readonly AllowanceReading[];
  /** What the computer with this device id is called; null is the home. */
  computerName: (deviceId: string | null) => string;
};

/** The newest ledger row matching a condition, with its task's key and computer. */
// i18n-exempt: SQL, never shown to a person
const newestCall = (where: string) =>
  `SELECT u.at, u.provider, u.model, u.task_id FROM usage_events u
   WHERE ${where}
   ORDER BY u.at DESC, u.id DESC LIMIT 1`;
/** A task's key and computer, by id; a join through the task view made the read walk every task for each account. */
// i18n-exempt: SQL, never shown to a person
const taskOf = (tasks: string) => `SELECT key, device_id FROM ${tasks} WHERE id = ?`;
// i18n-exempt: SQL, never shown to a person
const NO_ACCOUNT_WHERE = "u.account_id IS NULL AND u.provider = ?";
// i18n-exempt: SQL, never shown to a person
const LEDGER_IDS =
  "SELECT DISTINCT account_id AS id FROM usage_events WHERE account_id IS NOT NULL";
// i18n-exempt: SQL, never shown to a person
const UNNAMED_PROVIDERS =
  "SELECT DISTINCT provider FROM usage_events WHERE account_id IS NULL AND at >= ? AND provider IS NOT NULL";
// i18n-exempt: SQL, never shown to a person
const CALLS_OF = "SELECT COUNT(*) AS calls FROM usage_events WHERE account_id = ? AND at >= ?";
// i18n-exempt: SQL, never shown to a person
const CALLS_WITH_NO_ACCOUNT =
  "SELECT COUNT(*) AS calls FROM usage_events WHERE account_id IS NULL AND at >= ? AND provider = ?";
// i18n-exempt: SQL, never shown to a person
const FIRST_MATE_CALL = `SELECT at, provider, model, task_id, account_id FROM usage_events
  WHERE task_id = ? AND question IS NULL ORDER BY at DESC, id DESC LIMIT 1`;
// i18n-exempt: read by a program as a name, in the project's own language
const FIRST_MATE_NAME = "first mate";
// i18n-exempt: read by a program as a name, in the project's own language
const noAccountName = (provider: string) => `${provider}, no account`;

type LedgerRow = { at: number; provider: string | null; model: string | null; task_id: string };
type Last = LedgerRow & { key: string | null; device_id: string | null };

/** ISO 8601 with this process's own UTC offset, as the home reads its clock. */
function isoWithOffset(ms: number): string {
  const date = new Date(ms);
  const offset = -date.getTimezoneOffset();
  const sign = offset < 0 ? "-" : "+";
  const abs = Math.abs(offset);
  const pad = (value: number) => String(value).padStart(2, "0");
  const local = new Date(ms + offset * 60_000).toISOString().slice(0, 19);
  return `${local}${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
}

type Entry = {
  provider: string;
  ids: string[];
  login?: KnownLogin;
  name: string;
  last?: Last;
};

export function readUsageNow(input: UsageNowInput): UsageNow {
  const { db, now } = input;
  const tasks = taskReadTable(db as AppDatabase);
  const newestFor = db.prepare(newestCall("u.account_id = ?"));
  const taskRow = db.prepare(taskOf(tasks));
  const withTask = (row: LedgerRow | undefined): Last | undefined => {
    if (!row) return undefined;
    const task = taskRow.get(row.task_id) as { key: string; device_id: string | null } | undefined;
    return { ...row, key: task?.key ?? null, device_id: task?.device_id ?? null };
  };
  const lastOf = (id: string): Last | undefined =>
    withTask(newestFor.get(id) as LedgerRow | undefined);

  const entries: Entry[] = [];
  const entryOfId = new Map<string, Entry>();
  const add = (entry: Entry) => {
    entries.push(entry);
    for (const id of entry.ids) entryOfId.set(id, entry);
  };

  for (const account of input.known)
    add({
      provider: account.provider,
      ids: [account.id],
      ...(account.login ? { login: account.login } : {}),
      name: account.name,
    });

  // The index serves each account's newest call by its own lookup (`usage_events_account_at`).
  const ledgerIds = db.prepare(LEDGER_IDS).all() as { id: string }[];
  for (const { id } of ledgerIds) {
    const last = lastOf(id);
    if (!last) continue;
    // A turn placed on a computer may name its account by the home's key for it (`accountKeyOn`).
    const held = entryOfId.get(id) ?? entryOfId.get(accountOnKey(id).accountId);
    if (held) {
      if (!held.ids.includes(id)) held.ids.push(id);
      entryOfId.set(id, held);
      if (!held.last || last.at > held.last.at) held.last = last;
      continue;
    }
    if (last.at < now - RECENT_MS) continue;
    add({ provider: last.provider ?? "unknown", ids: [id], name: id, last });
  }
  const unnamed = db.prepare(UNNAMED_PROVIDERS).all(now - RECENT_MS) as { provider: string }[];
  for (const { provider } of unnamed) {
    const last = withTask(
      db.prepare(newestCall(NO_ACCOUNT_WHERE)).get(provider) as LedgerRow | undefined,
    );
    if (last) add({ provider, ids: [], name: noAccountName(provider), last });
  }

  const rows = mergeLogins(entries);
  entryOfId.clear();
  for (const entry of rows) for (const id of entry.ids) entryOfId.set(id, entry);

  // One index range per account (`usage_events_account_at`): a grouped count would walk the whole day.
  const callsOf = db.prepare(CALLS_OF);
  const callsWithNoAccount = db.prepare(CALLS_WITH_NO_ACCOUNT);

  const readings = new Map<string, AllowanceReading>();
  for (const reading of input.allowance ?? []) {
    const held = readings.get(reading.accountId);
    if (!held || held.measuredAt < reading.measuredAt) readings.set(reading.accountId, reading);
  }

  const nameOf = (id: string | null | undefined) => (id ? (entryOfId.get(id)?.name ?? id) : null);

  const accounts: (UsageAccount & { sort: number })[] = rows.map((entry) => {
    const ids = [...entry.ids].sort();
    const newest = entry.last;
    const calls =
      ids.length > 0
        ? ids.reduce(
            (sum, id) => sum + ((callsOf.get(id, now - DAY_MS) as { calls: number }).calls ?? 0),
            0,
          )
        : (callsWithNoAccount.get(now - DAY_MS, entry.provider) as { calls: number }).calls;
    const reading = ids
      .map((id) => readings.get(id))
      .filter((one): one is AllowanceReading => one !== undefined)
      .sort((a, b) => b.measuredAt - a.measuredAt)[0];
    const percent = Object.fromEntries(
      (reading?.windows ?? []).flatMap((window) =>
        window.percentRemaining === undefined
          ? []
          : [[window.label, Math.round((100 - window.percentRemaining) * 10) / 10]],
      ),
    );
    return {
      provider: allowanceProviderOf(entry.provider) ?? entry.provider,
      account: entry.name,
      account_ids: ids,
      last_call: newest ? isoWithOffset(newest.at) : null,
      age_min: newest ? Math.max(0, Math.floor((now - newest.at) / 60_000)) : null,
      model: newest?.model ?? null,
      task: newest ? taskNameOf(newest) : null,
      computer: newest ? input.computerName(newest.device_id) : null,
      calls_24h: calls,
      working_now: input.working.filter((task) => task.accountId && ids.includes(task.accountId))
        .length,
      ...(reading && Object.keys(percent).length > 0
        ? { percent_used: percent, percent_measured_at: isoWithOffset(reading.measuredAt) }
        : {}),
      sort: newest?.at ?? 0,
    };
  });
  accounts.sort((a, b) => b.sort - a.sort || a.account.localeCompare(b.account));

  const mate = db.prepare(FIRST_MATE_CALL).get(FIRSTMATE_USAGE_TASK_ID) as
    | (LedgerRow & { account_id: string | null })
    | undefined;

  return {
    at: isoWithOffset(now),
    crew: {
      working: input.counts.working,
      idle: input.counts.idle,
      queued: input.counts.queued,
      working_now: input.working.map((task) => ({
        task: task.key,
        title: task.title,
        computer: input.computerName(task.deviceId),
        account: nameOf(task.accountId),
        account_id: task.accountId ?? null,
        model: task.model ?? null,
        since: task.startedAt === undefined ? null : isoWithOffset(task.startedAt),
      })),
    },
    first_mate: {
      account: nameOf(mate?.account_id),
      running: input.firstMateRunning === true,
      last_call: mate ? isoWithOffset(mate.at) : null,
      age_min: mate ? Math.max(0, Math.floor((now - mate.at) / 60_000)) : null,
      model: mate?.model ?? null,
      task: null,
      computer: mate ? input.computerName(null) : null,
    },
    accounts: accounts.map(({ sort: _sort, ...account }) => account),
  };
}

function taskNameOf(last: Last): string | null {
  if (last.task_id === FIRSTMATE_USAGE_TASK_ID) return FIRST_MATE_NAME;
  return last.key ?? null;
}

/** One login and organization; two organizations of one email are two buckets, as `tokenElsewhere` keeps them. */
function sameAccount(left: KnownLogin, right: KnownLogin | undefined): boolean {
  if (!right) return false;
  const orgs = [left.organization, right.organization].map((one) => one?.trim().toLowerCase());
  if (orgs[0] && orgs[1] && orgs[0] !== orgs[1]) return false;
  return sameLogin(left, right) === true;
}

/**
 * One row per Claude login: accounts whose logins `sameLogin` calls one, the
 * newest call among them. Every other account is its own row.
 */
function mergeLogins(entries: Entry[]): Entry[] {
  const merged: Entry[] = [];
  for (const entry of entries) {
    const twin =
      entry.login === undefined
        ? undefined
        : merged.find(
            (other) => other.login !== undefined && sameAccount(other.login, entry.login),
          );
    if (!twin) {
      merged.push({ ...entry, ids: [...entry.ids] });
      continue;
    }
    twin.ids.push(...entry.ids);
    // A row that named no organization takes the one a joining row names, so a later row of another organization stays apart.
    if (twin.login && !twin.login.organization && entry.login?.organization)
      twin.login = { ...twin.login, organization: entry.login.organization };
    if (entry.last && (!twin.last || entry.last.at > twin.last.at)) twin.last = entry.last;
  }
  return merged;
}

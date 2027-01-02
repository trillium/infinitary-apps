import type { PassFor } from "@shared/accountUseWhen";
import {
  type AnywaySeatMove,
  anywayPassesSchema,
  anywaySeatMoveSchema,
  passHolds,
  type UseAnywayPasses,
} from "@shared/fork_useAnyway";
import type { SettingsStore } from "../storage/settingsStore";

/**
 * Use anyway as the home keeps it (docs/use-when.md, "Use anyway"): each
 * pass, by account key and whose work it is for, and the Settings switch that
 * offers it. Kept in the settings table under the fork's own
 * prefix, so `SettingsStore` stays its one writer and every computer's
 * accounts read the same record, as their rules do.
 */
const PREFIX = "fork-use-anyway:";
const PASSES = "passes";
const OFFER = "offer";
const SEAT = "seat";

export type UseAnywayStore = {
  /** When the account's pass for `work` ends, while it still holds at `now`; undefined otherwise. */
  passUntil(accountKey: string, work: PassFor, now: number): number | undefined;
  /** Every pass still holding at `now`. */
  passes(now: number): UseAnywayPasses;
  /** Sets the account's rule aside for `work` until `until`, forgetting passes that have ended. */
  setPass(accountKey: string, work: PassFor, until: number, now: number): void;
  /** Whether cards and task lines offer Use anyway: on unless the captain switched it off. */
  offerOn(): boolean;
  setOfferOn(on: boolean): void;
  /** The first mate's move onto an account on a pass, kept across a restart until the seat reads its end. */
  seatMove(): AnywaySeatMove | undefined;
  setSeatMove(move: AnywaySeatMove | undefined): void;
};

function sameWork(one: PassFor, other: PassFor): boolean {
  return one === "firstmate" || other === "firstmate" ? one === other : one.taskId === other.taskId;
}

export function anywayStore(settings: Pick<SettingsStore, "prefixed">): UseAnywayStore {
  const rows = settings.prefixed(PREFIX);
  const read = (): UseAnywayPasses => {
    const parsed = anywayPassesSchema.safeParse(rows.get(PASSES));
    return parsed.success ? parsed.data : [];
  };
  const holding = (now: number): UseAnywayPasses =>
    read().filter((pass) => passHolds(pass.until, now));
  const isOn = (pass: UseAnywayPasses[number], accountKey: string, work: PassFor) =>
    pass.account === accountKey && sameWork(pass.for, work);
  return {
    passUntil: (accountKey, work, now) =>
      holding(now).find((pass) => isOn(pass, accountKey, work))?.until,
    passes: holding,
    setPass: (accountKey, work, until, now) => {
      rows.set(PASSES, [
        ...holding(now).filter((pass) => !isOn(pass, accountKey, work)),
        { account: accountKey, for: work, until },
      ]);
    },
    offerOn: () => rows.get(OFFER) !== false,
    // On is the default, so switching it back on removes the row.
    setOfferOn: (on) => (on ? rows.remove(OFFER) : rows.set(OFFER, false)),
    seatMove: () => {
      const parsed = anywaySeatMoveSchema.safeParse(rows.get(SEAT));
      return parsed.success ? parsed.data : undefined;
    },
    setSeatMove: (move) => (move ? rows.set(SEAT, move) : rows.remove(SEAT)),
  };
}

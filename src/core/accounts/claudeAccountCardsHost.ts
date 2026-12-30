import { ANTIGRAVITY_PROVIDER_ID } from "@shared/antigravity";
import type { Said } from "@shared/i18n/said";
import { CLAUDE_PROVIDER_ID, isOneActiveProvider } from "@shared/providers";
import { wordedPlace } from "@shared/signIns";
import type { AccountSelectors } from "../computers/accountChoice";
import type { AccountNow, Computer, SignInsNow } from "../computers/computers";
import type { SwitchMove } from "../orchestrator/accountSwitch";
import { TICK_PERIOD_MS, type Ticker } from "../orchestrator/ticker";
import { accountKeyOn, accountOnKey } from "../placed/placedAccounts";
import type { TaskRecord } from "../storage/taskRecords";
import {
  ClaudeAccountCards,
  type ClaudeAccountCardsOptions,
  type WaitingTask,
} from "./claudeAccountCards";
import { ClaudeRunoutMoves } from "./claudeRunoutMoves";
import {
  SavedSetupTokenTries,
  type SavedTokenRef,
  savedSetupTokenRefs,
} from "./fork_savedSetupTokenFirst";

/** What the Claude account rules read of one computer through the port (`ComputerPort.at`). */
export type ClaudeComputer = Pick<Computer, "id" | "place"> & {
  signIns: Pick<Computer["signIns"], "now">;
};

/** The computer port as these rules read it: null is the home. */
export type ClaudeComputers = { at: (deviceId: string | null) => ClaudeComputer };

/** A computer's Claude, Antigravity, and one-active provider accounts now, each by `accountKeyOn`; null while it has said nothing. */
function cardAccountsAt(computers: ClaudeComputers, computer: string | null) {
  const now = computers.at(computer).signIns.now();
  if (!now) return null;
  return now.accounts
    .filter(
      (account) =>
        account.providerId === CLAUDE_PROVIDER_ID ||
        account.providerId === ANTIGRAVITY_PROVIDER_ID ||
        isOneActiveProvider(account.providerId),
    )
    .map((account) => ({ ...account, id: accountKeyOn(computer, account.id) }));
}

/**
 * A computer's Claude accounts as the run-out rules read them, each by
 * `accountKeyOn`; null while it has said nothing. It takes each field by
 * name: the home reads an account's `onTerminalLogin` from its folder record
 * on disk, and copying the whole row would open one per account on every
 * change to the task record.
 */
function claudeAccountsAt(computers: ClaudeComputers, computer: string | null) {
  const now = computers.at(computer).signIns.now();
  if (!now) return null;
  return now.accounts
    .filter((account) => account.providerId === CLAUDE_PROVIDER_ID)
    .map(({ id, label, enabled, spent, tokenLogin, organization }) => ({
      id: accountKeyOn(computer, id),
      label,
      enabled,
      spent,
      tokenLogin,
      organization,
    }));
}

/** Claude rows by their id on that computer, before `accountKeyOn` renames them. */
function rawClaudeAccounts(computers: ClaudeComputers, computer: string | null) {
  return (
    computers
      .at(computer)
      .signIns.now()
      ?.accounts.filter((account) => account.providerId === CLAUDE_PROVIDER_ID) ?? []
  );
}

/**
 * The Claude account a task moves to by itself, by `accountKeyOn`, or
 * undefined while it stays: only off a disconnected or spent account,
 * only for a task served a Claude model, and only to another Claude
 * account of the same computer that the one run-out rule picks there
 * (`AccountSelector.runOutTarget` on that computer's selector): one whose
 * Use on allows the task's project, with the most room, serving its model.
 * The run-out moves and the first mate's cut-off wake read this one rule,
 * so the wake never tells the first mate a task waits that is moving.
 */
export function claudeRunOutTarget(deps: {
  computers: () => ClaudeComputers;
  selectors: () => Pick<AccountSelectors, "at">;
  servedModel: (taskId: string) => { provider: string; id: string } | undefined;
}): (taskId: string, fromKey: string, cause?: "disconnect") => string | undefined {
  return (taskId, fromKey, cause) => {
    const { deviceId: computer, accountId } = accountOnKey(fromKey);
    const account = claudeAccountsAt(deps.computers(), computer)?.find((row) => row.id === fromKey);
    if (!account || (!account.spent && cause !== "disconnect")) return undefined;
    const model = deps.servedModel(taskId);
    if (model?.provider !== CLAUDE_PROVIDER_ID) return undefined;
    const selector = deps.selectors().at(computer);
    const to = selector.runOutTarget(
      CLAUDE_PROVIDER_ID,
      accountId,
      model.id,
      selector.projectOf(taskId),
      taskId,
    );
    return to ? accountKeyOn(computer, to) : undefined;
  };
}

/** One computer's Claude account cards and run-out moves. */
type ClaudeAccountsAt = {
  cards: ClaudeAccountCards;
  moves: ClaudeRunoutMoves;
  disconnect: (
    key: string,
    noteDisconnect: (taskId: string) => void,
  ) => Promise<ClaudeDisconnect | undefined>;
};

export type ClaudeDisconnect = { label: string; moving: string[]; remaining: string[] };

/**
 * The Claude accounts' own cards and moves on every computer
 * (docs/claude-client.md), one `ClaudeAccountCards` and one
 * `ClaudeRunoutMoves` for the home and for each computer that runs work,
 * each read through the computer port and synced each tick and when a
 * task changes: work on a spent Claude account moves by itself between
 * turns to another account of the same computer its project may use, and
 * only work that cannot is offered on the switch card. A computer that has said nothing
 * of its sign-ins yet keeps what it had; one the home let go takes its
 * cards with it. A failed sync is logged, never thrown, so a card that
 * cannot be raised never stops the tick or the sign-in that asked for it.
 */
export function startClaudeAccountCards(deps: {
  /** Every computer that runs work the home keeps, by its device id; the home is always there. */
  computerIds: () => readonly string[];
  computers: () => ClaudeComputers;
  selectors: () => Pick<AccountSelectors, "at">;
  tasks: { listActive: () => TaskRecord[] };
  /** The account a started task is bound to, by `accountKeyOn` on its own computer. */
  boundAccount: (record: TaskRecord) => string | undefined;
  /**
   * Whether a started task's lane holds a turn waiting to run
   * (`CrewFacts.servesTurn`): work a spent account stopped, as against
   * idle work that only moves along with the switch card's click.
   */
  waitsToRun: (taskId: string) => boolean;
  /** The model a started task is served on (`Router.servedChoice`). */
  servedModel: (taskId: string) => { provider: string; id: string } | undefined;
  /** `TaskMoves.switchAccount`, which takes an account by `accountKeyOn`. */
  switchAccount: (
    taskId: string,
    accountId: string,
    ranOut: NonNullable<SwitchMove[2]> & { fromLabel: string },
  ) => Promise<{ ok: boolean; said: Said }>;
  /** A move that threw, said on the task with the account it could not leave. */
  couldNotMove: (taskId: string, fromLabel: string, error: unknown) => void;
  cards: ClaudeAccountCardsOptions["cards"];
  /** Whether a computer (null for the home) adopts setup-token files, so its sign-in card offers them. */
  adoptsSetupTokens?: (computer: string | null) => boolean;
  /** Whether a computer (null for the home) can make a setup token itself, so its card offers to. */
  mintsSetupTokens?: (computer: string | null) => boolean;
  /**
   * Reads and places a saved setup token so the once-more card waits until
   * every one is refused. Absent, the card is raised as before.
   */
  savedSetupTokens?: {
    /** The switch in Settings; off, the card is raised as before. */
    on: () => boolean;
    /** Whether that computer can take a saved token, checked before one is read. */
    canTry: (computer: string | null) => boolean;
    read: (ref: SavedTokenRef) => Promise<string | undefined>;
    place: (accountKey: string, token: string) => Promise<"placed" | "refused">;
  };
  /** The home's own name in a card's words ("Mac studio"), for a token row it holds. */
  homeWho?: () => string | undefined;
  offerAnswers?: ClaudeAccountCardsOptions["offerAnswers"];
  ticker: Pick<Ticker, "register" | "now">;
  /**
   * Runs one sync inside one read projection of the task record and the
   * facts it composes, the computers' sign-ins among them
   * (`TaskService.readProjection`); absent, each read goes to its store.
   */
  readFacts?: <T>(read: () => T) => T;
}): {
  disconnect: ClaudeAccountsAt["disconnect"];
  sync: () => void;
  signInEnded: (accountKey: string) => void;
  mintFor: (accountKey: string) => { name: string; computer?: string } | undefined;
  mintEnded: (computer: string | null, name: string, outcome?: string) => void;
  /** Use a setup token was chosen on the account's card, by the account's key. */
  tokenChosen: (accountKey: string) => void;
  tasksChanged: () => void;
} {
  // One sync reads each computer's sign-ins once. The rules look an account
  // up again for each question they ask (is it spent, its organization, the
  // task's target), and the home's cards open every Claude account's folder
  // record from disk, so reading anew per lookup made a sync's folder reads
  // grow with the square of the accounts (INF-10903).
  let reading: Map<string | null, SignInsNow | null> | undefined;
  const computers = (): ClaudeComputers => {
    const port = deps.computers();
    const read = reading;
    if (!read) return port;
    return {
      at: (computer) => {
        const at = port.at(computer);
        return {
          ...at,
          signIns: {
            now: () => {
              if (!read.has(computer)) read.set(computer, at.signIns.now());
              return read.get(computer) ?? null;
            },
          },
        };
      },
    };
  };
  const target = claudeRunOutTarget({ ...deps, computers });
  /**
   * The name of another computer whose enabled setup-token row signs in as
   * the card's account: the login's email (the account's own identity, its
   * label when none), compared without case, and the organization when both
   * rows name one. Or undefined. A token row says its login in words, so an
   * unread one ("Claude account" and digits) matches nothing.
   */
  const tokenElsewhere = (computer: string | null, mine: AccountNow | undefined) => {
    const wanted = (mine?.identity ?? mine?.label)?.trim().toLowerCase();
    if (!wanted?.includes("@")) return undefined;
    const org = mine?.organization?.trim().toLowerCase();
    for (const other of [null, ...deps.computerIds()]) {
      if (other === computer) continue;
      const holds = claudeAccountsAt(computers(), other)?.some((row) => {
        if (!row.enabled || row.tokenLogin?.trim().toLowerCase() !== wanted) return false;
        const theirs = row.organization?.trim().toLowerCase();
        return !org || !theirs || org === theirs;
      });
      if (!holds) continue;
      const place = computers().at(other).place;
      const who = other === null ? deps.homeWho?.() : place ? wordedPlace(place).who : undefined;
      if (who) return who;
    }
    return undefined;
  };
  let sync = () => {};
  const tries = deps.savedSetupTokens
    ? new SavedSetupTokenTries({
        saved: (key) => {
          const { deviceId, accountId } = accountOnKey(key);
          const mine = rawClaudeAccounts(computers(), deviceId).find((row) => row.id === accountId);
          if (!mine) return [];
          return savedSetupTokenRefs(
            { identity: mine.identity, label: mine.label, organization: mine.organization },
            // A row on the account's own computer was already declined by that computer's adoption.
            [null, ...deps.computerIds()]
              .filter((id) => id !== deviceId)
              .map((id) => ({
                computer: id,
                accounts: rawClaudeAccounts(computers(), id),
              })),
          );
        },
        read: deps.savedSetupTokens.read,
        place: deps.savedSetupTokens.place,
        onDone: () => sync(),
      })
    : undefined;
  const kept = new Map<string | null, ClaudeAccountsAt>();
  const open = (computer: string | null): ClaudeAccountsAt => {
    const claudeAccounts = () => claudeAccountsAt(computers(), computer) ?? [];
    const cardAccounts = () => cardAccountsAt(computers(), computer) ?? [];
    const account = (key: string) => cardAccounts().find((row) => row.id === key);
    const startedOn = (key: string) =>
      deps.tasks
        .listActive()
        .filter(
          (record) => (record.deviceId ?? null) === computer && deps.boundAccount(record) === key,
        );
    const moves = new ClaudeRunoutMoves({
      accounts: claudeAccounts,
      tasksOn: startedOn,
      target,
      move: deps.switchAccount,
      failed: deps.couldNotMove,
    });
    const cards = new ClaudeAccountCards({
      accounts: cardAccounts,
      where: () => {
        const place = computers().at(computer).place;
        return place ? wordedPlace(place).where : undefined;
      },
      organization: (key) => account(key)?.organization,
      tokenElsewhere: (key) => tokenElsewhere(computer, account(key)),
      onTerminalLogin: (key) => account(key)?.onTerminalLogin === true,
      onAccess: (key) => account(key)?.onAccess === true,
      adoptsSetupTokens: () => deps.adoptsSetupTokens?.(computer) === true,
      mintsSetupTokens: () => deps.mintsSetupTokens?.(computer) === true,
      ...(tries
        ? {
            holdsSignInCardOff: (key: string) =>
              deps.savedSetupTokens?.on() === true &&
              deps.savedSetupTokens.canTry(computer) &&
              tries.holdsOff(key),
            nextSavedToken: (key: string) => tries.next(key),
            trySavedToken: (key: string, tokenId: string) => tries.tryNext(key, tokenId),
            savedTokenEpisodeEnded: (key: string) => tries.episodeEnded(key),
          }
        : {}),
      now: () => deps.ticker.now(),
      spent: (key) => account(key)?.spent === true,
      waitingOn: (key) =>
        startedOn(key)
          .filter((record) => !moves.movesByItself(record.id, key))
          .map((record) => ({
            id: record.id,
            title: record.title,
            project: record.projectId,
            stopped: deps.waitsToRun(record.id),
          })),
      roomElsewhere: (key, project, opts) => {
        const providerId = opts?.providerId ?? account(key)?.providerId ?? CLAUDE_PROVIDER_ID;
        const exclude = opts?.includeSelf ? undefined : accountOnKey(key).accountId;
        const to = deps.selectors().at(computer).roomElsewhere(providerId, exclude, project);
        return to ? accountKeyOn(computer, to) : undefined;
      },
      activeAccount: (providerId) => {
        const active = deps.selectors().at(computer).activeAccount(providerId);
        return active ? accountKeyOn(computer, active) : undefined;
      },
      providerCardKey: (providerId) => accountKeyOn(computer, providerId),
      removedWaiting: () => {
        const selector = deps.selectors().at(computer);
        const current = new Set(cardAccounts().map((row) => row.id));
        const byFrom = new Map<
          string,
          {
            from: string;
            providerId: string;
            reason: "removed" | "none_active";
            tasks: WaitingTask[];
          }
        >();
        for (const record of deps.tasks.listActive()) {
          if ((record.deviceId ?? null) !== computer) continue;
          const bound = deps.boundAccount(record);
          // Asked first: the model a task is served on is read from its decisions.
          if (bound && current.has(bound)) continue;
          const providerId = deps.servedModel(record.id)?.provider;
          if (!providerId || !isOneActiveProvider(providerId)) continue;
          if (!bound && selector.activeAccount(providerId) !== undefined) continue;
          const from = bound ?? accountKeyOn(computer, providerId);
          const reason: "removed" | "none_active" = bound ? "removed" : "none_active";
          const group = byFrom.get(from) ?? { from, providerId, reason, tasks: [] };
          group.tasks.push({
            id: record.id,
            title: record.title,
            project: record.projectId,
            stopped: deps.waitsToRun(record.id),
          });
          byFrom.set(from, group);
        }
        return [...byFrom.values()];
      },
      cards: deps.cards,
      offerAnswers: deps.offerAnswers,
      antigravityMoved: () => {
        const moved = computers().at(computer).signIns.now()?.antigravityMoved;
        return moved
          ? {
              label: moved.label,
              removed: moved.removed.map((id) => accountKeyOn(computer, id)),
              at: moved.at,
              computer,
            }
          : undefined;
      },
    });
    const disconnect: ClaudeAccountsAt["disconnect"] = async (key, noteDisconnect) => {
      const from = claudeAccounts().find((row) => row.id === key);
      if (!from) return;
      const tasks = startedOn(key);
      if (!tasks.length) return;
      // Mark every busy turn before yielding. Only idle moves wait for a reopen:
      // a running client must never hold up the disconnect.
      for (const task of tasks) noteDisconnect(task.id);
      const results = await Promise.all(
        tasks.map(async ({ id }) => {
          const to = target(id, key, "disconnect");
          if (!to) return false;
          try {
            return (
              await deps.switchAccount(id, to, {
                fromLabel: from.label,
                disconnect: true,
                queueIfBusy: true,
              })
            ).ok;
          } catch (error) {
            deps.couldNotMove(id, from.label, error);
            return false;
          }
        }),
      );
      const ids = tasks.map((task) => task.key || task.id);
      return {
        label: from.label,
        moving: ids.filter((_, i) => results[i]),
        remaining: ids.filter((_, i) => !results[i]),
      };
    };
    return { cards, moves, disconnect };
  };
  const at = (computer: string | null) => {
    let found = kept.get(computer);
    if (!found) {
      found = open(computer);
      kept.set(computer, found);
    }
    return found;
  };
  const listed = () => [null, ...deps.computerIds()];
  /** Each computer that has said its sign-ins, with its rules; a computer let go drops its cards. */
  const said = () => {
    const ids = listed();
    for (const [computer, gone] of kept)
      if (!ids.includes(computer)) {
        gone.cards.withdrawAll();
        kept.delete(computer);
      }
    return ids.filter((computer) => computers().at(computer).signIns.now() !== null).map(at);
  };
  const readFacts = deps.readFacts ?? (<T>(read: () => T): T => read());
  // A sync asks a computer's selector about each task on a spent account,
  // and each of its account lookups reads that computer's last report anew,
  // narrowing it against the kept models in settings: one projection over
  // the sync narrows each report at most once, and not at all while no
  // account there is spent (docs/claude-client.md, "On a computer that runs
  // work").
  const guarded = (run: () => void) => {
    const outer = reading === undefined;
    if (outer) reading = new Map();
    try {
      readFacts(run);
    } catch (error) {
      console.warn("[claude-cards] could not sync:", error);
    } finally {
      if (outer) reading = undefined;
    }
  };
  sync = () =>
    guarded(() => {
      for (const computer of said()) {
        computer.moves.sync();
        computer.cards.sync();
      }
    });
  deps.ticker.register("claude-account-cards", TICK_PERIOD_MS, sync);
  // A task's turn ending is the moment a task left on a spent account can
  // move, so a change to the task record looks again for moves only, once
  // per run of changes. It runs after the write that told it: a change
  // listener must not write tasks itself (`TaskService.onChange`).
  let looking = false;
  const tasksChanged = () => {
    if (looking) return;
    looking = true;
    queueMicrotask(() => {
      looking = false;
      guarded(() => {
        for (const computer of said()) computer.moves.sync();
      });
    });
  };
  const ended = (key: string, ask: (cards: ClaudeAccountCards) => void) =>
    guarded(() => {
      const computer = accountOnKey(key).deviceId;
      if (!listed().includes(computer)) return;
      // A computer that has said nothing keeps what it had, as on the tick.
      if (computers().at(computer).signIns.now() === null) return;
      ask(at(computer).cards);
    });
  return {
    sync,
    disconnect: (key, noteDisconnect) =>
      at(accountOnKey(key).deviceId).disconnect(key, noteDisconnect),
    /**
     * The name a token file for the card's account takes, and the computer
     * that makes it (absent for the home): the account's login email, or its label when none is known.
     */
    mintFor: (key: string) => {
      const { deviceId } = accountOnKey(key);
      const row = cardAccountsAt(computers(), deviceId)?.find((entry) => entry.id === key);
      if (!row) return undefined;
      return { name: row.identity ?? row.label, computer: deviceId ?? undefined };
    },
    /**
     * A setup-token mint for `name` on a computer ended with no token kept:
     * the account it was for, still on the Terminal's login, is asked again.
     */
    mintEnded: (computer: string | null, name: string, outcome = "failed") => {
      if (outcome !== "failed" && outcome !== "cancelled") return;
      const wanted = name.trim().toLowerCase();
      const row = cardAccountsAt(computers(), computer)?.find(
        (entry) =>
          entry.providerId === CLAUDE_PROVIDER_ID &&
          (entry.identity ?? entry.label).trim().toLowerCase() === wanted,
      );
      if (row) ended(row.id, (cards) => cards.tokenPathEnded(row.id));
    },
    signInEnded: (key) => ended(key, (cards) => cards.signInEnded(key)),
    tokenChosen: (key) => ended(key, (cards) => cards.tokenChosen(key)),
    tasksChanged,
  };
}

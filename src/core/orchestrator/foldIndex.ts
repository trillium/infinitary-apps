import type { Card } from "@shared/cards";
import { cutText } from "@shared/textCut";
import { seatWords } from "../axi/appToolWords";
import { TaskService } from "../tasks/taskService";
import type { AskEnding } from "./askEnding";
import type { FirstmateAgentOptions } from "./firstmateAgentOptions";
import { asksInTurn, IN_TURN } from "./openWork";

/**
 * The short reload (FORK-1158, fix 1): a complete context after a condense or
 * in a new conversation carries an index of the long sections instead of
 * their rows. The saved view still records every row as held
 * (`ContextDelivery.render` is untouched), so a later input sends a changed
 * row whole and only that row. Fork-owned: upstream's `forTurn` calls
 * `foldIndexPayload` once and nothing else of it lives there.
 */

/** `DELIVERY_COMPLETE` for a context whose long sections are indexes. */
export const DELIVERY_COMPLETE_INDEX =
  "complete: every saved section as it stands now, with the crew, open cards, repositories, project scopes and open messages as short indexes; a section not listed is empty. Index rows are short: read one whole by its key with tasks or by its id with open_work. A later context with delivery changes carries only what changed since the last context you read, and a changed row arrives whole: a section or row not listed there is unchanged; changed rows replace the earlier row with the same id; removed names ids no longer current; removed_sections names sections now empty.";

/** `FOLD_RECOVERY` for the same index: nothing needs a full open_work read. */
export const FOLD_RECOVERY_INDEX =
  // i18n-exempt: served only to the first mate's model
  "Your conversation was just folded into a summary, so this context is complete again, with the crew, open cards and the captain's open messages as short indexes. The unanswered and not-started messages are listed first with their words. Read a row whole by its key with tasks or open_work, only for the rows you act on; no full open_work read is needed. Carry on from these, not from the summary alone. Reading reopens nothing and grants no permission.";

/** A running task's title is cut here; the whole row is one read by key. */
export const FOLD_TITLE_CHARS = 60;
/** A captain message's words are cut here. */
export const FOLD_ASK_WORDS = 80;

/** The sections the index replaces; every other section stays whole. */
const REPLACED = [
  "crew",
  "open_cards",
  "repos",
  "project_scopes",
  "open_asks",
  "open_asks_note",
] as const;

export type FoldAsk = {
  id: string;
  /** Not answered on any card, or its work has not started. Listed first. */
  urgent: boolean;
  state: string;
  words: string;
};

type Row = Record<string, unknown>;

function rowsOf(value: unknown): Row[] {
  return Array.isArray(value) ? (value as Row[]) : [];
}

function oneLine(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function cut(text: string, chars: number): string {
  const line = oneLine(text);
  return line.length <= chars ? line : `${cutText(line, chars).trimEnd()}…`;
}

/**
 * Replaces the long sections of a complete context payload by their index.
 * `asks` is every open message of the captain, not only the few the full
 * section lists, so no unanswered message falls out of the reload.
 */
export function foldIndexPayload(
  payload: Record<string, unknown>,
  asks: readonly FoldAsk[],
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(payload)) {
    if (!(REPLACED as readonly string[]).includes(name)) out[name] = value;
  }
  const crew = rowsOf(payload.crew);
  if (crew.length > 0) {
    const running: Row[] = [];
    const others: Record<string, string[]> = {};
    for (const row of crew) {
      const key = String(row.key ?? row.task_id ?? "");
      const status = String(row.status ?? "");
      if (status === "running") {
        running.push({ key, status, title: cut(String(row.title ?? ""), FOLD_TITLE_CHARS) });
      } else {
        others[status] = [...(others[status] ?? []), key];
      }
    }
    out.crew_index = {
      note: "Started tasks as the app holds them now. Running tasks are rows; the others are keys by status. Each row is short: read one whole by key with tasks. Not repeated until a row changes; a changed row then arrives whole.",
      running,
      ...(Object.keys(others).length > 0
        ? {
            others: Object.fromEntries(
              Object.entries(others).map(([s, keys]) => [s, keys.join(" ")]),
            ),
          }
        : {}),
    };
  }
  const cards = rowsOf(payload.open_cards);
  if (cards.length > 0) {
    out.open_cards_index = {
      // i18n-exempt: served only to the first mate's model
      note: "Open cards, one short row each: card id, title, whose turn. Read one whole by id with open_work card. A changed row then arrives whole.",
      cards: cards.map((row) => ({
        card_id: row.card_id,
        title: cardTitle(String(row.line ?? "")),
        // i18n-exempt: served only to the first mate's model
        waits_on: row.waits_on ?? "no answer owed",
      })),
    };
  }
  const repos = rowsOf(payload.repos);
  if (repos.length > 0) {
    out.repos_index = {
      // i18n-exempt: served only to the first mate's model
      note: "Repositories, one name and project key each. Read a repository's setup, delivery and path with tasks or its repo_id when a message needs them.",
      repos: repos.map((row) => ({ name: row.name, repo_id: row.repo_id, project: row.project })),
    };
  }
  const scopes = (payload.project_scopes as { projects?: Row[] } | undefined)?.projects;
  if (scopes && scopes.length > 0) {
    out.project_scopes_index = {
      // i18n-exempt: served only to the first mate's model
      note: "Project scopes: one name and project key each, to choose where new work goes. A scope's words are read whole when a project changes.",
      projects: scopes.map((row) => ({
        name: row.name,
        project: row.project,
        repo_id: row.repo_id,
      })),
    };
  }
  if (asks.length > 0) {
    const first = asks.filter((ask) => ask.urgent);
    const rest = asks.length - first.length;
    out.open_asks_index = {
      // i18n-exempt: served only to the first mate's model
      note: "The captain's messages not yet ended. Unanswered and not-started ones come first, with 80 characters of their words; the rest are only a count. open_work with index reads every row, and open_work ask reads one whole.",
      first: first.map((ask) => ({ ask_id: ask.id, state: ask.state, words: ask.words })),
      ...(rest > 0 ? { others: rest } : {}),
    };
  }
  return out;
}

/** The title inside a card's context line (`openCardContextLine`), reader-data marks kept. */
function cardTitle(line: string): string {
  const quoted = /^open card \S+ \([^)]*\) "(.*?)"(?::|\s\[actions:|$)/s.exec(line);
  return cut(quoted?.[1] ?? line, FOLD_TITLE_CHARS * 2);
}

type AskHost = {
  ending: Pick<AskEnding, "openThreads" | "state" | "listedWork">;
  tasks: TaskService;
};

/**
 * Every open message of the captain, newest first, read beside the section
 * the first mate is served: the same threads, in-turn messages and notices
 * `open_asks` lists, without its cap.
 */
export function foldAsks(host: AskHost, stage: readonly Card[]): FoldAsk[] {
  const shown = new Set(stage.map((card) => card.id));
  const asks: { at: number; ask: FoldAsk }[] = [];
  const threads = host.ending.openThreads();
  for (const record of asksInTurn(host.tasks, threads)) {
    asks.push({
      at: record.at,
      ask: { id: record.id, urgent: true, state: IN_TURN, words: cut(record.text, FOLD_ASK_WORDS) },
    });
  }
  for (const thread of threads) {
    const state = host.ending.state(thread);
    const live = host.ending.listedWork(thread).filter((task) => !TaskService.isClosed(task));
    const notStarted =
      state.kind === "working" && live.length > 0 && live.every((task) => task.status === "open");
    const unanswered = state.kind === "missing" || state.kind === "unanswered";
    asks.push({
      at: thread.ask.at,
      ask: {
        id: thread.ask.id,
        urgent: unanswered || notStarted,
        state: notStarted
          ? // i18n-exempt: served only to the first mate's model
            "not started: its work has not started"
          : state.kind === "working"
            ? "working"
            : state.kind === "waiting"
              ? // i18n-exempt: served only to the first mate's model
                `waiting on the captain: card ${state.cardId}`
              : state.kind === "accepted"
                ? // i18n-exempt: served only to the first mate's model
                  "answer accepted"
                : // i18n-exempt: served only to the first mate's model
                  "no answer yet",
        words: cut(thread.ask.text, FOLD_ASK_WORDS),
      },
    });
  }
  for (const record of host.tasks.capture.listAsksByDelivery("unresolved")) {
    if (!record.followed || !record.noticeCardId || !shown.has(record.noticeCardId)) continue;
    asks.push({
      at: record.at,
      ask: {
        id: record.id,
        urgent: true,
        // i18n-exempt: served only to the first mate's model
        state: `unanswered: the app's notice ${record.noticeCardId} is up`,
        words: cut(record.text, FOLD_ASK_WORDS),
      },
    });
  }
  asks.sort((a, b) => b.at - a.at);
  const unique = new Map<string, FoldAsk>();
  for (const { ask } of asks) if (!unique.has(ask.id)) unique.set(ask.id, ask);
  return [...unique.values()];
}

/**
 * What `FirstmateContext.forTurn` calls for a complete context: the payload
 * unchanged while the switch is off, else its index. The asks are read in the
 * same projection as the sections they sit beside.
 */
export function shortReloadPayload(
  options: Pick<FirstmateAgentOptions, "settings" | "supervisor" | "tasks">,
  payload: Record<string, unknown>,
  recovering: boolean,
): Record<string, unknown> {
  if (options.settings.getShortReload?.().enabled === false) return payload;
  const asks = options.tasks.readProjection(() =>
    foldAsks(
      { ending: options.supervisor.askEnding, tasks: options.tasks },
      options.supervisor.cards.taskSnapshot(),
    ),
  );
  // `delivery` and `recovery` sit before the payload in the block, so these override them in place.
  return {
    delivery: DELIVERY_COMPLETE_INDEX,
    ...(recovering ? { recovery: seatWords(FOLD_RECOVERY_INDEX) } : {}),
    ...foldIndexPayload(payload, asks),
  };
}

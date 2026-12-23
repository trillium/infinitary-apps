import { englishOf, type Said, type SaidPart, said, saidMark, saidPart } from "./i18n/said.ts";

/**
 * The facts behind a card that can make it stale (docs/stale-cards.md): each
 * is typed, read from the record, and carries the time it happened. The
 * words a person reads are the app's (`staleFactSaid`), never a model's.
 */
export const STALE_FACT_KINDS = [
  "task-closed",
  "newer-card",
  "captain-chose",
  "captain-wrote",
  "named-closed",
  "named-started",
  "day-passed",
] as const;
export type StaleFactKind = (typeof STALE_FACT_KINDS)[number];

export type StaleFact = {
  kind: StaleFactKind;
  /** Epoch ms the fact happened: for `day-passed`, the card's last revision. */
  at: number;
  /** The task a `named-*` fact is about, as its key. */
  task?: string;
};

/** The one mark an app line at the top of a card's body carries. */
export const STALE_MARK = "data-inf-stale-card";

/** One fact in the app's words, with its time worded where it is shown. */
export function staleFactPart(fact: StaleFact): SaidPart {
  const time = { time: fact.at };
  switch (fact.kind) {
    case "task-closed":
      return saidPart("cardStaleFactTaskClosed", { time });
    case "newer-card":
      return saidPart("cardStaleFactNewerCard", { time });
    case "captain-chose":
      return saidPart("cardStaleFactChose", { time });
    case "captain-wrote":
      return saidPart("cardStaleFactWrote", { time });
    case "named-closed":
      return saidPart("cardStaleFactNamedClosed", { task: fact.task ?? "", time });
    case "named-started":
      return saidPart("cardStaleFactNamedStarted", { task: fact.task ?? "", time });
    case "day-passed":
      return saidPart("cardStaleFactDay", { time });
  }
}

/**
 * Of several moved facts, the one the line names: the newest, since it is
 * what the captain most needs to know happened; ties keep the order given.
 */
export function newestFact(facts: readonly StaleFact[]): StaleFact | undefined {
  return facts.reduce<StaleFact | undefined>(
    (best, fact) => (best === undefined || fact.at > best.at ? fact : best),
    undefined,
  );
}

/** The ended card's line: "No longer applies:" with the typed fact and its time. */
export function noLongerAppliesLine(fact: StaleFact): { line: string; said: Said } {
  const line = said("cardStaleEndedLine", { fact: staleFactPart(fact) });
  return { line: englishOf(line), said: line };
}

/** The words of the line at the top of a card the check could not judge. */
export function staleMarkSaid(fact: StaleFact): Said {
  return said("cardStaleMarkLine", { fact: staleFactPart(fact) });
}

/** The line as the card's body carries it: marked, so a later pass replaces it and a revision drops it. */
export function staleMarkLine(fact: StaleFact): string {
  return `<p class="inf-panel" ${STALE_MARK}="1">${saidMark(staleMarkSaid(fact), "strong")}</p>`;
}

const STALE_LINE = new RegExp(`<p class="inf-panel" ${STALE_MARK}="1">[\\s\\S]*?</p>`);

export function hasStaleMark(body: string): boolean {
  return STALE_LINE.test(body);
}

/** The body with the line at its top, replacing any line already there. */
export function withStaleMark(body: string, fact: StaleFact): string {
  return `${staleMarkLine(fact)}${body.replace(STALE_LINE, "")}`;
}

export function withoutStaleMark(body: string): string {
  return body.replace(STALE_LINE, "");
}

/** The fact in English, for the wake its author hears and the notes of a record. */
export function staleFactEnglish(fact: StaleFact): string {
  return englishOf(staleFactPart(fact) as Said);
}

import * as m from "@shared/i18n/messages.generated";

/**
 * What the captain said, as Infinitary Listen reads it (docs/listen.md,
 * "Answering by voice"): words arrive typed into Listen's field by whatever
 * dictation the captain uses, so this reads only the words, never sound. A
 * command word, a number, or the words of one offered label; anything else
 * is unheard, and nothing is guessed between two labels.
 */

export const COMMANDS = [
  "yes",
  "no",
  "repeat",
  "summary",
  "next",
  "back",
  "stop",
  "choices",
  "skip",
  "down",
  "up",
] as const;
export type Command = (typeof COMMANDS)[number];

/** The words each command answers to, and the words for numbers, in English: every language reads Listen's words in English (docs/i18n.md). */
export type SpokenWords = {
  commands: Readonly<Record<Command, readonly string[]>>;
  /** "one" to "ten", in order. */
  numbers: readonly string[];
  /** "first" to "tenth", in order. */
  ordinals: readonly string[];
  /** Words said around or between picks that name nothing, such as "option", "press" or "and". */
  filler: readonly string[];
};

export type Heard =
  | { kind: "command"; command: Command }
  /** Zero-based places among the offered labels, in the order they were said. */
  | { kind: "picks"; picks: number[] }
  | { kind: "unheard" };

/** The words Listen hears, from the catalog, which holds them in English only. */
export function catalogWords(): SpokenWords {
  return {
    commands: {
      yes: wordList(m.listenWordsYes()),
      no: wordList(m.listenWordsNo()),
      repeat: wordList(m.listenWordsRepeat()),
      summary: wordList(m.listenWordsSummary()),
      next: wordList(m.listenWordsNext()),
      back: wordList(m.listenWordsBack()),
      stop: wordList(m.listenWordsStop()),
      choices: wordList(m.listenWordsChoices()),
      skip: wordList(m.listenWordsSkip()),
      down: wordList(m.listenWordsDown()),
      up: wordList(m.listenWordsUp()),
    },
    numbers: wordList(m.listenWordsNumbers()),
    ordinals: wordList(m.listenWordsOrdinals()),
    filler: wordList(m.listenWordsFiller()),
  };
}

/** A catalog word list, its words separated by commas, as the keyboard commands' search words are. */
export function wordList(text: string): string[] {
  return text
    .split(/[,،、，]/u)
    .map(normalized)
    .filter((one) => one.length > 0);
}

/** Lower case, letters and digits only, single spaces: dictation adds capitals and full stops. */
export function normalized(text: string): string {
  return (
    text
      .normalize("NFKC")
      // Arabic-Indic and Persian digits read as the digits a pick is numbered with.
      .replace(/[\u0660-\u0669]/g, (digit) => String(digit.charCodeAt(0) - 0x0660))
      .replace(/[\u06f0-\u06f9]/g, (digit) => String(digit.charCodeAt(0) - 0x06f0))
      .toLocaleLowerCase()
      .replace(/[^\p{L}\p{N}\p{M}]+/gu, " ")
      .trim()
  );
}

function withoutFiller(said: string, filler: readonly string[]): string {
  const fillers = new Set(filler);
  return said
    .split(" ")
    .filter((word) => !fillers.has(word))
    .join(" ");
}

/** The places a run of words names by number: digits, number words or ordinals, one to ten. */
function numbersIn(said: string, words: SpokenWords, count: number): number[] | undefined {
  const filler = new Set(words.filler);
  // Digits stand apart from a counter written against them, as in 2番 or 2번.
  const tokens = said
    .replace(/(\d+)/g, " $1 ")
    .split(" ")
    .filter((one) => one !== "" && !filler.has(one));
  const picks: number[] = [];
  for (const token of tokens) {
    const digits = /^\d+$/.test(token) ? Number(token) : undefined;
    const spoken = words.numbers.indexOf(token);
    const ordinal = words.ordinals.indexOf(token);
    const place = digits ?? (spoken >= 0 ? spoken + 1 : ordinal >= 0 ? ordinal + 1 : undefined);
    if (place === undefined) return undefined;
    if (place < 1 || place > count) return undefined;
    picks.push(place - 1);
  }
  return picks.length > 0 ? picks : undefined;
}

/** The one label the words name: the same words, then a label they begin, then one holding every word. */
function labelIn(said: string, labels: readonly string[]): number | undefined {
  const plain = labels.map(normalized);
  const exact = plain.flatMap((label, at) => (label === said ? [at] : []));
  if (exact.length === 1) return exact[0];
  if (said.length >= 3) {
    const begun = plain.flatMap((label, at) => (label.startsWith(said) ? [at] : []));
    if (begun.length === 1) return begun[0];
  }
  const heard = said.split(" ");
  const holding = plain.flatMap((label, at) => {
    const own = new Set(label.split(" "));
    return heard.every((word) => own.has(word)) ? [at] : [];
  });
  return holding.length === 1 ? holding[0] : undefined;
}

/** The one label the words name by its own words, never by a number; undefined when none or two fit. */
export function labelNamed(
  text: string,
  labels: readonly string[],
  words: SpokenWords,
): number | undefined {
  const meant = withoutFiller(normalized(text), words.filler);
  return meant === "" ? undefined : labelIn(meant, labels);
}

/**
 * Reads what was said against the labels on offer. A command word wins over
 * a label only when no label says those same words, so a choice named Next
 * is still picked by its name.
 */
export function heardOf(text: string, labels: readonly string[], words: SpokenWords): Heard {
  const said = normalized(text);
  if (said === "") return { kind: "unheard" };
  const plainLabels = labels.map(normalized);
  const command = COMMANDS.find((one) => words.commands[one].includes(said));
  if (command && !plainLabels.includes(said)) return { kind: "command", command };
  const meant = withoutFiller(said, words.filler);
  const picks = numbersIn(meant, words, labels.length);
  if (picks) return { kind: "picks", picks: [...new Set(picks)] };
  const label = meant === "" ? undefined : labelIn(meant, labels);
  if (label !== undefined) return { kind: "picks", picks: [label] };
  return command ? { kind: "command", command } : { kind: "unheard" };
}

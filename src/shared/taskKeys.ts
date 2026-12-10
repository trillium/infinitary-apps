/**
 * Task keys as text writes them (FI3-594): `<PROJECT_KEY>-<seq>` (D6), a
 * project key of 2-4 capitals or digits (`PROJECT_KEY_PATTERN` in
 * src/core/tasks/projectKey.ts) and a sequence number. A key is a word of
 * its own: `FI3-594-plan`, `xFI3-594` and `fi3-594` name no task. Shape is
 * only a candidate - a card body links a key only once the host has found
 * a recorded task with exactly that key, so `F13-572` stays text where no
 * project F13 exists.
 */
export const TASK_KEY_IN_TEXT = "(?<![A-Za-z0-9_-])[A-Z0-9]{2,4}-[0-9]{1,9}(?![A-Za-z0-9_-])";

/** One key alone, as a bridge message carries it. */
export const TASK_KEY_EXACT = /^[A-Z0-9]{2,4}-[0-9]{1,9}$/;

/** The keys one body may link; past this, later keys stay text. */
export const TASK_KEYS_MAX = 64;

export function taskKeysIn(text: string): string[] {
  const keys: string[] = [];
  for (const match of text.matchAll(new RegExp(TASK_KEY_IN_TEXT, "g"))) {
    if (keys.includes(match[0])) continue;
    keys.push(match[0]);
    if (keys.length === TASK_KEYS_MAX) break;
  }
  return keys;
}

/** A stretch of words, or a key to draw as a link. */
export type TaskKeyPart = { text: string } | { key: string; written?: string };

/**
 * `text` cut where it writes a key `linked` accepts (FI3-1271): the words
 * between stay as written, and every other key-shaped word stays in them.
 */
export function taskKeyParts(
  text: string,
  linked: (key: string) => boolean,
  names: ReadonlyMap<string, string> = new Map(),
): TaskKeyPart[] {
  const found: { at: number; word: string; key: string }[] = [];
  for (const match of text.matchAll(new RegExp(TASK_KEY_IN_TEXT, "g")))
    found.push({ at: match.index, word: match[0], key: match[0] });
  const named = namedKeyInText(names);
  if (named) {
    for (const match of text.matchAll(new RegExp(named, "gi"))) {
      const key = storedKeyOfNamed(match[0], names);
      if (key !== null) found.push({ at: match.index, word: match[0], key });
    }
  }
  const parts: TaskKeyPart[] = [];
  let at = 0;
  for (const { at: from, word, key } of found.sort((a, b) => a.at - b.at)) {
    if (from < at || !linked(key)) continue;
    if (from > at) parts.push({ text: text.slice(at, from) });
    parts.push(word === key ? { key } : { key, written: word });
    at = from + word.length;
  }
  if (at < text.length) parts.push({ text: text.slice(at) });
  return parts;
}

/** A task key's two parts as the window draws them: `INF` and `-9854`. */
export type TaskKeySplit = { project: string; number: string };

/**
 * `key` cut before its hyphen into its project part and its number part,
 * the number keeping the hyphen so the two read back as the key; null for
 * anything that is not one whole key.
 */
export function splitTaskKey(key: string): TaskKeySplit | null {
  if (!TASK_KEY_EXACT.test(key)) return null;
  const at = key.indexOf("-");
  return { project: key.slice(0, at), number: key.slice(at) };
}

/**
 * The Task keys setting (descriptive task keys): the window may draw a
 * key's project part as its project's name, `interceptor-4` for `INTE-4`.
 * Only the drawing changes. A stored key (`projects.key`, `tasks.key`, an
 * event, a saved reference) is never rewritten (D6), and every tool still
 * answers to it.
 */

/** A project as a name part is derived from it: its short key and its name. */
export type NamedProject = { key: string; name: string };

/** The case a name part is written in: lowercase, or as the project is named. */
export type NamePartCase = "lower" | "named";

/**
 * `name` as a key's project part: trimmed, every run of whitespace one
 * hyphen, in the chosen case (lowercase unless told otherwise); empty when
 * the name has nothing in it.
 */
export function nameToPart(name: string, nameCase: NamePartCase = "lower"): string {
  const part = name.trim().replace(/\s+/g, "-");
  return nameCase === "lower" ? part.toLowerCase() : part;
}

/**
 * Each project's name part by its short key. A project keeps its short key,
 * and so is absent here, when its name part is empty, is another project's
 * name part, or equals another project's short key: a name part that could
 * mean two projects would make a key resolve to the wrong task.
 */
export function projectNameParts(
  projects: readonly NamedProject[],
  nameCase: NamePartCase = "lower",
): ReadonlyMap<string, string> {
  const wanted = projects.map((project) => ({
    key: project.key,
    part: nameToPart(project.name, nameCase),
  }));
  const parts = new Map<string, string>();
  for (const { key, part } of wanted) {
    if (part === "") continue;
    const folded = part.toLowerCase();
    const clash = wanted.some(
      (other) =>
        other.key !== key &&
        (other.part.toLowerCase() === folded || other.key.toLowerCase() === folded),
    );
    if (!clash) parts.set(key, part);
  }
  return parts;
}

/**
 * `key` as the window draws it: its project part replaced by the project's
 * name part when it has one, `interceptor-4`; the key as stored otherwise,
 * and for anything that is not one whole key.
 */
export function displayTaskKey(key: string, parts: ReadonlyMap<string, string>): string {
  const split = splitTaskKey(key);
  const part = split ? parts.get(split.project) : undefined;
  return split && part !== undefined ? `${part}${split.number}` : key;
}

/** `text` with every stored key in it drawn by `displayTaskKey`: for words written outside the window, such as a desktop notification. */
export function drawTaskKeysIn(text: string, parts: ReadonlyMap<string, string>): string {
  if (parts.size === 0) return text;
  return text.replace(new RegExp(TASK_KEY_IN_TEXT, "g"), (key) => displayTaskKey(key, parts));
}

const NAMED_KEY_EXACT = /^(.+?)(?:\s*[-–]\s*|\s+)([0-9]{1,9})$/;

/**
 * The stored key a person's `name-number` names: the name in any case, the
 * separator a hyphen, an en dash or spaces. Null when no project has that
 * name part. A caller tries the input as a stored key first, so a stored
 * key always wins over a name.
 */
export function storedKeyOfNamed(input: string, parts: ReadonlyMap<string, string>): string | null {
  const match = NAMED_KEY_EXACT.exec(input.trim());
  if (!match) return null;
  const wanted = nameToPart(match[1] ?? "").toLowerCase();
  for (const [key, part] of parts) {
    if (part.toLowerCase() === wanted) return `${key}-${Number(match[2])}`;
  }
  return null;
}

/**
 * The source of a pattern for `name-number` written in text, for the name
 * parts in `parts`: a word of its own, as a stored key is, with a hyphen
 * or an en dash. Null when no project has a name part.
 */
export function namedKeyInText(parts: ReadonlyMap<string, string>): string | null {
  const names = [...new Set([...parts.values()].map((part) => part.toLowerCase()))].sort(
    (a, b) => b.length - a.length,
  );
  if (names.length === 0) return null;
  const escaped = names.map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  return `(?<![A-Za-z0-9_-])(?:${escaped})[-–][0-9]{1,9}(?![A-Za-z0-9_-])`;
}

/**
 * The stored keys `text` names, either way written: a stored key, or a
 * name part and number of a project in `parts`, in any case. In order of
 * first mention, each once, up to `TASK_KEYS_MAX`.
 */
export function taskKeysNamedIn(text: string, parts: ReadonlyMap<string, string>): string[] {
  // Two passes: a stored key is case-sensitive (`fi3-594` names no task), a name is not.
  const found: { at: number; key: string }[] = [];
  for (const match of text.matchAll(new RegExp(TASK_KEY_IN_TEXT, "g")))
    found.push({ at: match.index, key: match[0] });
  const named = namedKeyInText(parts);
  if (named) {
    for (const match of text.matchAll(new RegExp(named, "gi"))) {
      const stored = storedKeyOfNamed(match[0], parts);
      if (stored !== null) found.push({ at: match.index, key: stored });
    }
  }
  const keys: string[] = [];
  for (const { key } of found.sort((a, b) => a.at - b.at)) {
    if (keys.includes(key)) continue;
    keys.push(key);
    if (keys.length === TASK_KEYS_MAX) break;
  }
  return keys;
}

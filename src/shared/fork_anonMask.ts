/**
 * Anon mode's words (docs/fork_anon-mode.md): what a shown text says in place of
 * an account name, a sign-in address or a person's name while the window is
 * in anon mode. The masker is pure, so the window, a card's page and a
 * panel's page all get one answer for one text.
 */

/** A name to hide and what it shows as: "kfarrow" as "Account 3". */
export type AnonRule = { find: string; as: string };

/**
 * The names anon mode knows, from the app's own records of accounts,
 * sign-ins and computers (`anonRules`, src/renderer/src/fork_anon/anonNames.ts).
 * An address is matched whole, any other name as whole words.
 */
export type AnonRules = { addresses: AnonRule[]; words: AnonRule[] };

export const NO_ANON_RULES: AnonRules = { addresses: [], words: [] };

/** An email address no record names: its person and its domain are both hidden. */
export const ANON_ADDRESS = "•••@•••";
/** A name that belongs to no account: a project host's login, a person's name, a macOS user. */
export const ANON_HIDDEN = "•••";
/**
 * The shortest name hidden as words: a shorter one ("jo", a two-letter
 * login) would hide that pair of letters in every word that is only them.
 */
export const ANON_WORD_MIN = 3;

// An address starts after no address character and ends before none, so
// "jsam@example.com" never shows "j" beside the alias of "sam@example.com"
// (the bounds src/shared/panelSignIns.ts uses).
const ADDRESS =
  "(?<![\\w.%+-])[\\w.%+-]+@[A-Za-z0-9-]+(?:\\.[A-Za-z0-9-]+)*\\.[A-Za-z]{2,}(?![\\w%+-]|\\.\\w)";
// The folder a home's user name heads, on a Mac or Linux path and a Windows one.
const HOME_FOLDER_USER = "(?<=[/\\\\](?:Users|home)[/\\\\])[^/\\\\\\s\"'<>`:]+";
const WORD_BEFORE = "(?<![\\p{L}\\p{N}_])";
const WORD_AFTER = "(?![\\p{L}\\p{N}_])";

function escaped(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function keyOf(text: string): string {
  return text.toLowerCase();
}

/**
 * Writes a text as anon mode shows it: every email address as the alias of
 * the account it signs in, or as `ANON_ADDRESS` when no account has it; every
 * name in `rules.words` as its alias, whole words only and in any letter
 * case; and the user folder of a home path (`/Users/<name>/`) as
 * `ANON_HIDDEN`. Of two names that start at one place the longer wins, so
 * "sharedclaude2" is never "sharedclaude" with a 2 after it. An address is
 * read before the names inside it, so its parts never show beside an alias.
 */
export function anonMasker(rules: AnonRules): (text: string) => string {
  const addresses = new Map<string, string>();
  for (const { find, as } of rules.addresses) {
    const key = keyOf(find);
    if (!addresses.has(key)) addresses.set(key, as);
  }
  const words = new Map<string, string>();
  for (const { find, as } of rules.words) {
    const name = find.trim();
    if (name.length < ANON_WORD_MIN || /^\d+$/.test(name) || name === as) continue;
    const key = keyOf(name);
    if (!words.has(key)) words.set(key, as);
  }
  const alternatives = [...words.keys()].sort((a, b) => b.length - a.length).map(escaped);
  const pattern = new RegExp(
    [
      `(${ADDRESS})`,
      `(${HOME_FOLDER_USER})`,
      ...(alternatives.length > 0
        ? [`${WORD_BEFORE}(?:${alternatives.join("|")})${WORD_AFTER}`]
        : []),
    ].join("|"),
    "giu",
  );
  return (text) => {
    if (text.length < ANON_WORD_MIN) return text;
    return text.replace(pattern, (found: string, address?: string, folder?: string) => {
      if (address !== undefined) return addresses.get(keyOf(found)) ?? ANON_ADDRESS;
      if (folder !== undefined) return words.get(keyOf(found)) ?? ANON_HIDDEN;
      return words.get(keyOf(found)) ?? ANON_HIDDEN;
    });
  };
}

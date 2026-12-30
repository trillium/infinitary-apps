/**
 * Fork: the words `infinitary-axi account` takes (docs/helper/fork_account-commands.md),
 * kept apart from the command so the activity feed can tell a line it may
 * show from one that may hold a key someone typed where none belongs.
 */

export const ACCOUNT_VERBS = [
  "list",
  "show",
  "providers",
  "add",
  "edit",
  "test",
  "remove",
  "wait",
  "answer",
  "cancel",
] as const;
export type AccountVerb = (typeof ACCOUNT_VERBS)[number];

/**
 * The flag whose value is what the launcher read from standard input for a
 * key (`account add ... -`). The launcher alone sends it and refuses it typed
 * on a command line, so its value is never a word someone typed.
 */
export const KEY_STDIN_FLAG = "--key-stdin";

/** Each flag and whether it takes the next word (`value`, `values`) or none (`switch`). */
export const ACCOUNT_FLAGS = {
  "--name": "value",
  "--base-url": "value",
  "--protocol": "value",
  "--model": "values",
  "--remove-model": "values",
  "--context": "value",
  "--max-output": "value",
  "--key-file": "value",
  [KEY_STDIN_FLAG]: "value",
  "--no-key": "switch",
  "--allow-http": "switch",
  "--answer": "values",
  "--enterprise-host": "value",
  "--pause": "switch",
  "--resume": "switch",
  "--prefer": "switch",
  "--no-prefer": "switch",
  "--budget": "value",
  "--no-budget": "switch",
  "--value": "value",
  "--after": "value",
  "--limit": "value",
  "--fields": "value",
  "--json": "switch",
} as const satisfies Record<string, "value" | "values" | "switch">;

/** Every word that reads as one of the command's flags: its own, and the help every command takes. */
const KNOWN_FLAGS: Record<string, "value" | "values" | "switch"> = {
  ...ACCOUNT_FLAGS,
  "--help": "switch",
  "--full": "switch",
};

// i18n-exempt: marks in the feed's data, as redaction's own are
const HIDDEN = "[arguments hidden]";
// i18n-exempt: marks in the feed's data, as redaction's own are
const KEY_HIDDEN = "[key hidden]";

/**
 * What the feed shows of an `account` line after the program's name, or
 * undefined to show it whole. A line shows whole only when every word is one
 * the command takes: its verb, one name after it, its flags and each flag's
 * one value. Any other word may be a key typed on the line, which the
 * command refuses but the feed would still record, and what answers a
 * sign-in's step (`answer --value`) may be a pasted code; both show by the
 * verb alone. A line whose key came from standard input shows without the
 * key.
 */
export function hiddenAccountWords(argv: readonly string[]): string | undefined {
  const [noun, ...rest] = argv;
  if (noun !== "account") return undefined;
  const verb = rest.find((word) => !word.startsWith("-"));
  const named = (ACCOUNT_VERBS as readonly string[]).includes(verb ?? "") ? verb : undefined;
  const hidden = ["account", ...(named ? [named] : []), HIDDEN].join(" ");
  if (named === "answer") return hidden;
  let positional = 0;
  let key = -1;
  for (let at = 0; at < rest.length; at += 1) {
    const word = rest[at] ?? "";
    if (word === KEY_STDIN_FLAG) {
      key = at;
      at += 1;
      continue;
    }
    if (!word.startsWith("-")) {
      positional += 1;
      // The verb and the one account, provider or job it names.
      if (positional > 2) return hidden;
      continue;
    }
    const equals = word.indexOf("=");
    const flag = equals > 2 ? word.slice(0, equals) : word;
    const kind = Object.hasOwn(KNOWN_FLAGS, flag) ? KNOWN_FLAGS[flag] : undefined;
    // Joined to its value by =, the standard input flag is not the launcher's own word.
    if (!kind || flag === KEY_STDIN_FLAG) return hidden;
    if (kind === "switch") {
      if (equals > 2) return hidden;
    } else if (equals < 0) at += 1;
  }
  if (key >= 0) return [noun, ...rest.slice(0, key), ...rest.slice(key + 2), KEY_HIDDEN].join(" ");
  return undefined;
}

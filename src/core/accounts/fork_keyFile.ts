import { readFile } from "node:fs/promises";
import { isAbsolute, resolve } from "node:path";

/**
 * Fork: a key as `infinitary-axi account` and a connected program's
 * `add_connection` take one (docs/helper/fork_account-commands.md, "Keys"):
 * from a file or standard input, never from a word of a command line or a
 * tool's arguments. No refusal here quotes what the file or the input held.
 */

export class KeyRefused extends Error {}

/** The key in `text`, with the line ending a file or a pipe adds taken off. */
export function keyFromText(text: string, from: string): string {
  const key = text.replace(/\r?\n$/, "");
  // i18n-exempt: answered by a terminal command and to a connected program, in English as every answer of the command is
  if (!key.trim()) throw new KeyRefused(`${from} is empty`);
  if (/[\r\n]/.test(key))
    // i18n-exempt: answered by a terminal command and to a connected program, in English as every answer of the command is
    throw new KeyRefused(`${from} holds more than one line; a key is one line`);
  return key;
}

/** The key a file holds; a relative path is read from `cwd`. */
export async function keyFromFile(path: string, cwd?: string): Promise<string> {
  if (!isAbsolute(path) && cwd === undefined)
    // i18n-exempt: answered by a terminal command and to a connected program, in English as every answer of the command is
    throw new KeyRefused("The key's file is named by its full path");
  let text: string;
  try {
    text = await readFile(isAbsolute(path) ? path : resolve(cwd ?? "", path), "utf8");
  } catch {
    // i18n-exempt: answered by a terminal command and to a connected program, in English as every answer of the command is
    throw new KeyRefused(`The key's file could not be read: ${path}`);
  }
  return keyFromText(text, path);
}

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { type KeyboardModules, loadKeyboardModules, ownPanelCommands } from "./docs-site-keyboard.ts";
import { staleGeneratedFile } from "./github-errors.ts";
import { REPO_ROOT } from "./moduleRunner.ts";

/**
 * Talon voice commands for the Vim preset (docs/keyboard.md, "Talon voice
 * commands"), written from the same command list and the same resolver the
 * Keyboard page of the docs site is (`scripts/docs-site-keyboard.ts`), so a
 * spoken command never presses a key the app does not have.
 *
 *   node scripts/talon-keyboard.ts           writes talon/infinitary_vim.talon
 *   node scripts/talon-keyboard.ts --check   fails when the file is out of step
 *
 * Fork only: nothing here is offered upstream.
 */

export const TALON_FILE = "talon/infinitary_vim.talon";
const PRESET = "vim";

/**
 * Talon matches the frontmost app by its macOS bundle id. The release build
 * is `com.getinfinitary.infinitary` and the fork's build (`pnpm dev`, the
 * fork's own package) adds `.dev`, so the pattern holds both and nothing
 * longer such as `com.getinfinitary.infinitaryx`.
 */
export const BUNDLE_PATTERN = String.raw`/^com\.getinfinitary\.infinitary(\.dev)?$/`;

type Chord = { key: string; meta?: boolean; ctrl?: boolean; alt?: boolean; shift?: boolean };
/** The commands that press a card's button; `infinitary-axi window run` refuses them, and a misheard word must not answer a card either. */
const CARD_BUTTONS = new Set(["cards.choice-1", "cards.choice-2", "cards.choice-3", "cards.choice-4", "cards.done", "cards.decline"]);

type Binding = Chord & { second?: Chord; when?: "not-typing" };

/** Keys whose Talon name is the lowercase of the app's `key`, or a name of their own. */
const NAMED_KEYS: Record<string, string> = {
  ArrowLeft: "left",
  ArrowRight: "right",
  ArrowUp: "up",
  ArrowDown: "down",
  Tab: "tab",
  Enter: "enter",
  Escape: "escape",
  Backspace: "backspace",
  Delete: "delete",
  Home: "home",
  End: "end",
  PageUp: "pageup",
  PageDown: "pagedown",
  " ": "space",
};

/** A key Talon names the way the app does; anything else is not drawn, so its binding is passed over. */
function talonKey(key: string): string | null {
  if (NAMED_KEYS[key]) return NAMED_KEYS[key];
  if (/^[a-z0-9]$/.test(key)) return key;
  if (/^F([1-9]|1[0-9]|2[0-4])$/.test(key)) return key.toLowerCase();
  if (/^[[\],.;'/=-]$/.test(key)) return key;
  return null;
}

function talonChord(chord: Chord): string | null {
  const key = talonKey(chord.key);
  if (key === null) return null;
  // On a Mac the app's `meta` is ⌘; Talon spells the other modifiers as the app does.
  const modifiers = [chord.ctrl && "ctrl", chord.alt && "alt", chord.shift && "shift", chord.meta && "cmd"].filter(
    Boolean,
  );
  return [...modifiers, key].join("-");
}

/** A binding as Talon's `key()` takes it: one chord, or two with a space between. */
function talonKeys(binding: Binding): string | null {
  const first = talonChord(binding);
  if (first === null) return null;
  if (!binding.second) return first;
  const second = talonChord(binding.second);
  return second === null ? null : `${first} ${second}`;
}

/**
 * How a spoken name reads: the app's label in lowercase words with nothing
 * Talon's speech forms would take for syntax. The label is the app's own
 * word for the command, so a person says what the window's list shows.
 */
export function spokenName(label: string): string {
  return label
    .toLowerCase()
    .replace(/[’']/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export type TalonCommand = {
  id: string;
  spoken: string;
  /** `keys`: press a key that works while typing; `search`: say its name to command search, which has no not-typing gate. */
  how: "keys" | "search";
  keys?: string;
  label: string;
};

export type Skipped = { id: string; label: string; why: string };

type Extra = {
  windowRun: { windowRunRefusal: (id: string, panels?: readonly unknown[]) => string | null };
  rows: {
    commandRows: (
      query: string,
      refusal: (id: string) => string | null,
      bindings: unknown,
      sections: Record<string, boolean>,
      panels: readonly unknown[],
    ) => { id: string; label: string }[];
  };
};

/**
 * Every command the Vim preset gives a window command or an app panel's
 * command, as a Talon command: its first key that works while typing, else
 * its name said to command search (⌘K, the label, Enter).
 *
 * "When not typing" has no Talon equivalent, since Talon cannot see whether
 * a text field has focus, so a key that works only when not typing is never
 * sent. Command search takes any command by name wherever focus is, which
 * makes the gate unnecessary rather than guessed.
 */
export function talonCommands(
  modules: KeyboardModules,
  extra: Extra,
): { commands: TalonCommand[]; skipped: Skipped[]; searchKeys: string } {
  const panels = ownPanelCommands(modules);
  const saved = modules.keymap.presetKeymap(PRESET);
  const bindings = modules.keymap.resolveBindings(saved, panels, "mac");
  const { keysOf, allCommandIds, isCatalogCommand, KEYBOARD_COMMANDS, commandEntry } = modules.keyboard;

  const typingSafe = (id: string): { binding: Binding; keys: string } | null => {
    for (const binding of keysOf(bindings, id) as readonly Binding[]) {
      if (binding.when === "not-typing") continue;
      const keys = talonKeys(binding);
      if (keys !== null) return { binding, keys };
    }
    return null;
  };

  const search = typingSafe("commands.search");
  if (search === null) throw new Error("The Vim preset gives command search no key that works while typing");

  const commands: TalonCommand[] = [];
  const skipped: Skipped[] = [];
  for (const id of allCommandIds(panels)) {
    if (id === "commands.search") continue;
    const catalog = isCatalogCommand(id) ? KEYBOARD_COMMANDS[id] : undefined;
    const label = commandEntry(id, panels)?.label ?? id;
    // Message-field commands edit what is typed; they are not window commands and have no place in speech.
    if (catalog && catalog.scope !== "window") continue;
    if (catalog?.section) continue;

    // The same refusal `infinitary-axi window run` gives: a command that edits, closes or changes saved or running state is not run by a spoken word.
    const refusal = extra.windowRun.windowRunRefusal(id, panels);
    if (CARD_BUTTONS.has(id)) {
      skipped.push({ id, label, why: "it presses a card's button, which a spoken word never does" });
      continue;
    }
    const direct = typingSafe(id);
    if (direct !== null) {
      commands.push({ id, spoken: spokenName(label), how: "keys", keys: direct.keys, label });
      continue;
    }
    if (refusal !== null) {
      skipped.push({ id, label, why: "its risk is not one a spoken word runs, and no key of it works while typing" });
      continue;
    }
    // Command search lists every window command by name, first match first, so a name another command's words also hold would run that one.
    const first = extra.rows.commandRows(label, () => null, bindings, {}, panels)[0];
    if (first?.id !== id) {
      skipped.push({ id, label, why: `command search finds ${first?.id ?? "nothing"} first for its name` });
      continue;
    }
    commands.push({ id, spoken: spokenName(label), how: "search", label });
  }

  const seen = new Map<string, string>();
  for (const command of commands) {
    const other = seen.get(command.spoken);
    if (other !== undefined) throw new Error(`${command.id} and ${other} are both spoken "${command.spoken}"`);
    seen.set(command.spoken, command.id);
    if (command.spoken === "") throw new Error(`${command.id} has no words to speak`);
  }
  return { commands, skipped, searchKeys: search.keys };
}

/** The whole .talon file. */
export function talonFile(modules: KeyboardModules, extra: Extra): string {
  const { commands, skipped, searchKeys } = talonCommands(modules, extra);
  const lines = [
    "# Written by node scripts/talon-keyboard.ts from the app's own command list and the Vim preset. Do not edit by hand.",
    "# Fork only (docs/keyboard.md, \"Talon voice commands\"). Install: copy this file into ~/.talon/user/.",
    "#",
    "# A key that works only when not typing is never sent, since Talon cannot see whether a text field has focus.",
    "# Such a command is said to command search instead, which runs it wherever focus is.",
    "# Command search matches the app's words in its own language, so this file serves an app set to English.",
    ...(skipped.length
      ? ["#", "# Left out:", ...skipped.map((s) => `#   ${s.label} (${s.id}): ${s.why}`)]
      : []),
    `app.bundle: ${BUNDLE_PATTERN}`,
    "os: mac",
    "-",
    "",
  ];
  for (const c of commands) {
    lines.push(`${c.spoken}:`);
    if (c.how === "keys") lines.push(`    key(${c.keys})`);
    else lines.push(`    key(${searchKeys})`, "    sleep(200ms)", `    insert("${c.label.replace(/["\\]/g, "\\$&")}")`, "    key(enter)");
    lines.push("");
  }
  return lines.join("\n");
}

/** Loads what the generator reads beyond the Keyboard page's own modules. */
export async function loadExtra(): Promise<{ modules: KeyboardModules; extra: Extra; close: () => Promise<void> }> {
  const { openModuleRunner } = await import("./moduleRunner.ts");
  const { modules, close } = await loadKeyboardModules();
  const runner = await openModuleRunner();
  const extra = {
    windowRun: await runner.import<Extra["windowRun"]>("/src/shared/windowRun.ts"),
    rows: await runner.import<Extra["rows"]>("/src/renderer/src/app/commandRows.ts"),
  } as Extra;
  return {
    modules,
    extra,
    close: async () => {
      await runner.close();
      await close();
    },
  };
}

if (process.argv[1]?.endsWith("talon-keyboard.ts")) {
  const { modules, extra, close } = await loadExtra();
  const file = talonFile(modules, extra);
  await close();
  const full = join(REPO_ROOT, TALON_FILE);
  if (!process.argv.includes("--check")) {
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, file);
  } else if (!existsSync(full) || readFileSync(full, "utf8") !== file) {
    throw staleGeneratedFile(TALON_FILE, "node scripts/talon-keyboard.ts");
  }
}

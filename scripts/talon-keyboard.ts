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
export const TALON_PYTHON = "talon/infinitary.py";
const PRESET = "vim";

/**
 * `talon/infinitary_app.py` declares the one app named `infinitary` (the Mac
 * bundle ids of the release and fork builds, the Windows and Linux names), so
 * every generated file matches it by that name and holds no pattern of its own.
 */
export const APP_NAME = "infinitary";

type Chord = { key: string; meta?: boolean; ctrl?: boolean; alt?: boolean; shift?: boolean };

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
 * What a person says for each command: the thing it acts on first, then the
 * verb or state, as the community's own apps do (a `file save`, not a
 * `save file`). The words are a table, not the app's labels, so a rewording
 * of a label never changes what a person says. `phrase` marks a command
 * that opens a field, where the words said after it are typed.
 */
export const SPOKEN: Readonly<Record<string, { words: string; phrase?: true }>> = {
  "focus.main-message": { words: "message focus" },
  "focus.card-reply": { words: "reply focus" },
  "focus.card-body": { words: "body focus" },
  "focus.card-actions": { words: "buttons focus" },
  "regions.next": { words: "region next" },
  "regions.previous": { words: "region previous" },
  "regions.left": { words: "region left" },
  "regions.down": { words: "region down" },
  "regions.up": { words: "region up" },
  "regions.right": { words: "region right" },
  "move.left": { words: "item left" },
  "move.down": { words: "item down" },
  "move.up": { words: "item up" },
  "move.right": { words: "item right" },
  "move.first": { words: "item top" },
  "move.last": { words: "item bottom" },
  "move.page-up": { words: "item page up" },
  "move.page-down": { words: "item page down" },
  "crew.browse": { words: "crew browse" },
  "computers.previous": { words: "computer previous" },
  "computers.next": { words: "computer next" },
  "project-focus.open": { words: "project focus", phrase: true },
  "project-focus.clear": { words: "project clear" },
  "first-mates.open": { words: "first mate switch" },
  "cards.previous": { words: "card previous" },
  "cards.next": { words: "card next" },
  "cards.next-new": { words: "card next new" },
  "cards.view": { words: "card list toggle" },
  "views.left": { words: "view left" },
  "views.right": { words: "view right" },
  "cards.minimize": { words: "card aside" },
  "cards.minimize-all": { words: "card aside all" },
  "hats.toggle": { words: "hat toggle" },
  "hats.take": { words: "hat mode" },
  "trail.export": { words: "trail export" },
  "tasks.go-to": { words: "task jump" },
  "panels.go-to": { words: "panel jump" },
  "cards.snooze": { words: "card snooze" },
  "cards.snooze-hour": { words: "card snooze hour" },
  "cards.snooze-tonight": { words: "card snooze tonight" },
  "cards.snooze-tomorrow": { words: "card snooze tomorrow" },
  "cards.done": { words: "card done" },
  "cards.decline": { words: "card decline" },
  "cards.maximize": { words: "card full" },
  "cards.find": { words: "card find", phrase: true },
  "cards.find-next": { words: "match next" },
  "cards.find-previous": { words: "match previous" },
  "cards.find-or-task": { words: "card search", phrase: true },
  "cards.cursor": { words: "card cursor" },
  "cards.select-words": { words: "card select" },
  "cards.next-revision": { words: "revision next" },
  "cards.next-question": { words: "question next" },
  "cards.previous-question": { words: "question previous" },
  "cards.unanswered-question": { words: "question next open" },
  "cards.point-at": { words: "card point" },
  "viewer.save-picture": { words: "picture save" },
  "cards.thread": { words: "thread toggle" },
  "cards.thread-new": { words: "thread new" },
  "cards.sound": { words: "sound toggle" },
  "cards.show-info": { words: "tab info" },
  "cards.show-cards": { words: "tab cards" },
  "cards.show-files": { words: "tab files" },
  "cards.show-activity": { words: "tab activity" },
  "cards.show-crewmate": { words: "tab crewmate" },
  "cards.show-browser": { words: "tab browser" },
  "cards.next-tab": { words: "tab next" },
  "cards.previous-tab": { words: "tab previous" },
  "browser.control": { words: "browser control" },
  "browser.address": { words: "browser address", phrase: true },
  "browser.page": { words: "browser page" },
  "browser.card": { words: "card back" },
  "task.move-computer": { words: "task move computer" },
  "task.close-done": { words: "task close" },
  "task.edit-tags": { words: "tag edit" },
  "panel:now/find": { words: "task find", phrase: true },
  "panel:now/board": { words: "board open" },
  "panel:now/board-find": { words: "board find", phrase: true },
  "panel:now/board-backlog": { words: "board backlog" },
  "panel:now/board-done": { words: "board done" },
  "panel:now/board-dropped": { words: "board dropped" },
  "panel:now/collapse-parts": { words: "parts collapse" },
  "panel:now/expand-parts": { words: "parts expand" },
  "panel:now/tag-filter": { words: "tag filter", phrase: true },
  "panel:now/group": { words: "task group" },
  "panel:now/board-tags": { words: "board tags" },
  "panel:now/board-move": { words: "board move" },
  "panel:knowledge/open": { words: "knowledge open" },
  "settings.open": { words: "settings open" },
  "settings.keyboard": { words: "settings keyboard" },
  "settings.panels": { words: "panel arrange" },
  "updates.show": { words: "update show" },
  "updates.later": { words: "update later" },
  "updates.now": { words: "update now" },
  "updates.check": { words: "update check" },
  "updates.home": { words: "update home" },
  "whats-new.show": { words: "news show" },
  "feedback.start": { words: "feedback send" },
  "firstmate.reply": { words: "conversation open" },
  "message.take-back": { words: "message revert" },
  "settings.runbooks": { words: "runbooks open" },
  "runbooks.open-folder": { words: "runbooks folder" },
  "settings.usage": { words: "usage open" },
  "settings.automation": { words: "automation open" },
  "settings.integrations": { words: "integrations open" },
  "settings.secrets": { words: "secrets open" },
  "secrets.move": { words: "secrets move" },
  "projects.move-from-firstmate": { words: "setup migrate" },
  "automation.pause-all": { words: "automation pause" },
  "ambient.toggle": { words: "music toggle" },
  "ambient.style": { words: "music choose" },
  "crew-grouping.toggle": { words: "crew group toggle" },
  "usage.unit": { words: "usage units" },
  "usage.wrapped": { words: "wrapped open" },
  "allowance.recheck": { words: "allowance check" },
  "allowance.reader": { words: "allowance reader" },
  "allowance.budget": { words: "budget set" },
  "models.check": { words: "model check" },
  "devices.update-now": { words: "computer update" },
  "devices.try-again": { words: "computer retry" },
  "cards.go-to": { words: "card pick", phrase: true },
};

/** Words a spoken name may not start with: a verb first is the shape the table avoids. */
const VERB_FIRST = new Set([
  "go", "to", "the", "show", "open", "move", "focus", "switch", "find", "put", "make", "set", "check",
]);
/** Words that end the user's phrase for the abort hook of the captain's Talon setup, so a command ending in one never runs. */
const ABORT_ENDINGS = new Set(["cancel", "canceled", "castle"]);
/** Words Talon already presses as a key: a command spoken as just one would stop pressing it. */
const BARE_KEY_WORDS = new Set(["page up", "page down", "escape", "tab", "end", "home", "space", "enter", "return", "delete"]);

/** The failures a spoken name can have, or none. */
export function spokenProblem(words: string): string | null {
  const parts = words.split(" ");
  if (!/^[a-z]+( [a-z]+){1,2}$/.test(words)) return "is not two or three lowercase words";
  if (VERB_FIRST.has(parts[0] ?? "")) return `starts with the verb "${parts[0]}", not the thing it acts on`;
  if (ABORT_ENDINGS.has(parts.at(-1) ?? "")) return `ends in "${parts.at(-1)}", which the abort hook takes`;
  if (BARE_KEY_WORDS.has(words)) return "is a key word Talon already presses";
  return null;
}

export type TalonCommand = {
  id: string;
  spoken: string;
  /** `keys`: press a key that works while typing; `search`: open command search and type the label for the person to choose from. */
  how: "keys" | "search";
  keys?: string;
  label: string;
  /** The words said after the command are typed into the field its key opens. */
  phrase: boolean;
};

export type Skipped = { id: string; label: string; why: string };

type Extra = {
  windowRun: { windowRunRefusal: (id: string, panels?: readonly unknown[]) => string | null };
};

/** Done and Decline take no spoken words, so only a numbered choice answers a card by voice. */
const CARD_BUTTONS = new Set(["cards.done", "cards.decline"]);
/** Commands Talon already has words for: community's zoom words press the same Mac keys. */
const COMMUNITY_HAS = new Map([
  ["cancel", "Talon's own `escape` presses Escape, which cancels"],
  ["size.larger", "community's `zoom in` presses it"],
  ["size.smaller", "community's `zoom out` presses it"],
  ["size.reset", "community's `zoom reset` presses it"],
]);

/**
 * Every command the Vim preset gives a window command or an app panel's
 * command, as a Talon command: a movement command's own key (`MOVE_KEYS`),
 * else its first key that works while typing, else command search opened
 * with its label typed, for the person to pick.
 *
 * "When not typing" has no Talon equivalent, since Talon cannot see whether
 * a text field has focus, so a key that works only when not typing is never
 * sent. Command search takes any command by name wherever focus is, which
 * makes the gate unnecessary rather than guessed. The label is typed and
 * Enter is left to the person, so a search that did not open types words
 * into a message but never sends them.
 */
export function talonCommands(
  modules: KeyboardModules,
  extra: Extra,
): { commands: TalonCommand[]; skipped: Skipped[]; searchKeys: string; choiceKeys: Record<number, string> } {
  const panels = ownPanelCommands(modules);
  const saved = modules.keymap.presetKeymap(PRESET);
  const bindings = modules.keymap.resolveBindings(saved, panels, "mac");
  const { keysOf, allCommandIds, isCatalogCommand, KEYBOARD_COMMANDS, commandEntry, MOVE_KEYS } = modules.keyboard;

  const typingSafe = (id: string): string | null => {
    for (const binding of keysOf(bindings, id) as readonly Binding[]) {
      if (binding.when === "not-typing") continue;
      const keys = talonKeys(binding);
      if (keys !== null) return keys;
    }
    return null;
  };

  const searchKeys = typingSafe("commands.search");
  if (searchKeys === null) throw new Error("The Vim preset gives command search no key that works while typing");

  // The four choice keys take no table words: one rule, `choice <number_small>`, speaks them over Talon's number capture as the captain's own Talon setup does, and its action presses the key read here, so renaming one of these ids fails the generator instead of silencing a choice.
  const choiceKeys: Record<number, string> = {};
  for (const n of [1, 2, 3, 4]) {
    const keys = typingSafe(`cards.choice-${n}`);
    if (keys === null) throw new Error(`The Vim preset gives cards.choice-${n} no key that works while typing`);
    choiceKeys[n] = keys;
  }

  const commands: TalonCommand[] = [];
  const skipped: Skipped[] = [];
  for (const id of allCommandIds(panels)) {
    if (id === "commands.search" || /^cards\.choice-[1-4]$/.test(id)) continue;
    const catalog = isCatalogCommand(id) ? KEYBOARD_COMMANDS[id] : undefined;
    const label = commandEntry(id, panels)?.label ?? id;
    // Message-field commands edit what is typed; they are not window commands and have no place in speech.
    if (catalog && catalog.scope !== "window") continue;
    if (catalog?.section) continue;

    const community = COMMUNITY_HAS.get(id);
    if (community !== undefined) {
      skipped.push({ id, label, why: community });
      continue;
    }
    if (CARD_BUTTONS.has(id)) {
      skipped.push({ id, label, why: "it takes no spoken words, so only a numbered choice answers a card by voice" });
      continue;
    }
    // The refusal `infinitary-axi window run` gives bars only the by-name route below: a command with a key that works while typing is pressed as a person would press it.
    const refusal = extra.windowRun.windowRunRefusal(id, panels);
    // A movement command only presses one of the arrows, Home, End or a page key where focus is (MOVE_KEYS), so it needs no command search.
    const moveKey = Object.hasOwn(MOVE_KEYS, id) ? talonKey(MOVE_KEYS[id] ?? "") : null;
    const keys = moveKey ?? typingSafe(id);
    if (keys === null && refusal !== null) {
      skipped.push({ id, label, why: "`window run` refuses it, and no key of it works while typing" });
      continue;
    }
    const spoken = SPOKEN[id];
    if (spoken === undefined) throw new Error(`${id} has no spoken words: add it to SPOKEN in scripts/talon-keyboard.ts`);
    const problem = spokenProblem(spoken.words);
    if (problem !== null) throw new Error(`${id} is spoken "${spoken.words}", which ${problem}`);
    // A phrase is typed into the field a key opens; command search only opens a list, so a by-name command takes none.
    commands.push({
      id,
      spoken: spoken.words,
      how: keys === null ? "search" : "keys",
      ...(keys === null ? {} : { keys }),
      label,
      phrase: spoken.phrase === true && keys !== null,
    });
  }

  const seen = new Map<string, string>();
  for (const command of commands) {
    const other = seen.get(command.spoken);
    if (other !== undefined) throw new Error(`${command.id} and ${other} are both spoken "${command.spoken}"`);
    seen.set(command.spoken, command.id);
  }
  return { commands, skipped, searchKeys, choiceKeys };
}

/** The context both generated files hold, so no command or action fires outside the app. */
const CONTEXT_LINES = [`app: ${APP_NAME}`];

/**
 * The action `choice <number_small>` calls. Its name is not the
 * `user.infinitary_choice` a hand-made Infinitary folder may declare, since
 * Talon refuses an action two modules declare and would drop one folder's
 * Python while both are installed.
 */
const CHOICE_ACTION = "infinitary_card_choice";

/** The .talon file. */
export function talonFile(modules: KeyboardModules, extra: Extra): string {
  const { commands, skipped } = talonCommands(modules, extra);
  const lines = [
    "# Written by node scripts/talon-keyboard.ts from the app's own command list and the Vim preset. Do not edit by hand.",
    '# Fork only (docs/keyboard.md, "Talon voice commands"). Install: copy this file and infinitary.py into ~/.talon/user/infinitary/.',
    "#",
    "# Every command here is scoped to the Infinitary app by the context above the dash, so none fires in another app.",
    "# A key that works only when not typing is never sent, since Talon cannot see whether a text field has focus.",
    "# Such a command opens command search and types its name for you to choose, so a search that did not open sends nothing.",
    "# The movement commands (item left, item top and the like) press their own arrow, Home, End or page key where focus is instead.",
    "# choice <number> presses the shown card's choice of that number, one to four; any other number presses nothing.",
    "# Command search also finds a command by its English words, so the by-name commands work in any language the app is set to.",
    ...(skipped.length ? ["#", "# Left out:", ...skipped.map((s) => `#   ${s.label} (${s.id}): ${s.why}`)] : []),
    ...CONTEXT_LINES,
    "-",
    "tag(): user.command_search",
    "",
    "choice <number_small>:",
    `    user.${CHOICE_ACTION}(number_small)`,
    "",
  ];
  for (const c of commands) {
    lines.push(c.phrase ? `${c.spoken} [<user.text>]:` : `${c.spoken}:`);
    if (c.how === "keys") {
      lines.push(`    key(${c.keys})`);
      if (c.phrase) lines.push("    sleep(200ms)", '    insert(user.text or "")');
    } else lines.push(`    user.command_search("${c.label.replace(/["\\]/g, "\\$&")}")`);
    lines.push("");
  }
  return lines.join("\n");
}

/**
 * The Python file: inside the app it gives the community's command search tag
 * its action (⌘K, then the words typed, nothing sent) and presses a card's
 * choice key for `choice <number_small>`. The choice action is declared with
 * no body of its own, so outside the app it does nothing.
 */
export function talonPython(modules: KeyboardModules, extra: Extra): string {
  const { searchKeys, choiceKeys } = talonCommands(modules, extra);
  return [
    "# Written by node scripts/talon-keyboard.ts. Do not edit by hand. Fork only (docs/keyboard.md, \"Talon voice commands\").",
    "from talon import Context, Module, actions",
    "",
    "mod = Module()",
    "",
    "",
    "@mod.action_class",
    "class Actions:",
    `    def ${CHOICE_ACTION}(number: int):`,
    '        """Press the shown Infinitary card\'s choice of this number, one to four"""',
    "",
    "",
    "ctx = Context()",
    "ctx.matches = r\"\"\"",
    ...CONTEXT_LINES,
    "\"\"\"",
    "",
    "",
    '@ctx.action_class("user")',
    "class UserActions:",
    `    def ${CHOICE_ACTION}(number: int):`,
    `        keys = {${Object.entries(choiceKeys).map(([n, k]) => `${n}: "${k}"`).join(", ")}}`,
    "        if number in keys:",
    "            actions.key(keys[number])",
    "",
    '    def command_search(command: str = ""):',
    `        actions.key("${searchKeys}")`,
    "        if command:",
    '            actions.sleep("200ms")',
    "            actions.insert(command)",
    "",
  ].join("\n");
}

/** Loads what the generator reads beyond the Keyboard page's own modules. */
export async function loadExtra(): Promise<{ modules: KeyboardModules; extra: Extra; close: () => Promise<void> }> {
  const { openModuleRunner } = await import("./moduleRunner.ts");
  const { modules, close } = await loadKeyboardModules();
  const runner = await openModuleRunner();
  const extra = { windowRun: await runner.import<Extra["windowRun"]>("/src/shared/windowRun.ts") };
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
  const files = [
    { path: TALON_FILE, text: talonFile(modules, extra) },
    { path: TALON_PYTHON, text: talonPython(modules, extra) },
  ];
  await close();
  for (const { path, text } of files) {
    const full = join(REPO_ROOT, path);
    if (!process.argv.includes("--check")) {
      mkdirSync(dirname(full), { recursive: true });
      writeFileSync(full, text);
    } else if (!existsSync(full) || readFileSync(full, "utf8") !== text) {
      throw staleGeneratedFile(path, "node scripts/talon-keyboard.ts");
    }
  }
}

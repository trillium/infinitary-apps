import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { type KeyboardModules, ownPanelCommands } from "../scripts/docs-site-keyboard.ts";
import {
  BUNDLE_PATTERN,
  SPOKEN,
  spokenProblem,
  TALON_FILE,
  TALON_PYTHON,
  talonCommands,
  talonFile,
  talonPython,
} from "../scripts/talon-keyboard.ts";
import * as keyboard from "../src/shared/keyboard";
import * as keymap from "../src/shared/keymap";
import * as presets from "../src/shared/keyPresets";
import * as panelCards from "../src/shared/plugins/panelCards";
import * as windowRun from "../src/shared/windowRun";

const modules = { keyboard, keymap, presets, panelCards } as unknown as KeyboardModules;
const extra = { windowRun } as unknown as Parameters<typeof talonFile>[1];
const ROOT = join(import.meta.dirname, "..");

describe("the Talon scope: only inside the Infinitary app", () => {
  const matches = (bundle: string) => new RegExp(BUNDLE_PATTERN.slice(1, -1)).test(bundle);

  it("matches the release build's bundle id and the fork build's, and no other app", () => {
    expect(matches("com.getinfinitary.infinitary")).toBe(true);
    expect(matches("com.getinfinitary.infinitary.dev")).toBe(true);
    expect(matches("com.getinfinitary.infinitaryx")).toBe(false);
    expect(matches("com.getinfinitary.infinitary.dev.helper")).toBe(false);
    expect(matches("xcom.getinfinitary.infinitary")).toBe(false);
  });

  it("puts the app context above the dash of the .talon file, so every command is inside it", () => {
    const [header, body] = talonFile(modules, extra).split(/^-$/m);
    const context = header?.split("\n").filter((line) => !line.startsWith("#") && line !== "");
    expect(context).toEqual([`app.bundle: ${BUNDLE_PATTERN}`, "os: mac"]);
    expect(body).toContain("message focus:");
    expect(body).not.toContain("app.bundle");
  });

  it("puts the same context on the Python action, so the search action is not live in other apps", () => {
    expect(talonPython(modules, extra)).toContain(`app.bundle: ${BUNDLE_PATTERN}\nos: mac\n`);
  });

  it("is the committed file", () => {
    expect(readFileSync(join(ROOT, TALON_FILE), "utf8")).toBe(talonFile(modules, extra));
    expect(readFileSync(join(ROOT, TALON_PYTHON), "utf8")).toBe(talonPython(modules, extra));
  });
});

describe("the spoken words: the noun first, then the verb", () => {
  it("accepts two or three lowercase words that start with the thing acted on", () => {
    expect(spokenProblem("card next")).toBeNull();
    expect(spokenProblem("card aside all")).toBeNull();
    expect(spokenProblem("setup migrate")).toBeNull();
  });

  it("refuses a verb first, one word, four words, the abort hook's endings and bare key words", () => {
    expect(spokenProblem("go to the card")).not.toBeNull();
    expect(spokenProblem("show card")).not.toBeNull();
    expect(spokenProblem("card")).not.toBeNull();
    expect(spokenProblem("item page up now")).not.toBeNull();
    expect(spokenProblem("card cancel")).not.toBeNull();
    expect(spokenProblem("page up")).not.toBeNull();
    expect(spokenProblem("Card Next")).not.toBeNull();
  });

  it("holds for every word in the table, with no two commands sharing words", () => {
    const words = Object.values(SPOKEN).map((entry) => entry.words);
    expect(words.filter((w) => spokenProblem(w) !== null)).toEqual([]);
    expect(new Set(words).size).toBe(words.length);
  });

  it("names only commands the app has", () => {
    const ids = new Set<string>(keyboard.allCommandIds(ownPanelCommands(modules)));
    expect(Object.keys(SPOKEN).filter((id) => !ids.has(id))).toEqual([]);
  });
});

describe("the Vim preset as Talon commands", () => {
  const { commands, skipped } = talonCommands(modules, extra);
  const byId = new Map(commands.map((c) => [c.id, c]));

  it("presses a key that works while typing when the command has one", () => {
    expect(byId.get("focus.main-message")).toMatchObject({
      how: "keys",
      keys: "cmd-l",
      spoken: "message focus",
    });
    expect(byId.get("cards.next")).toMatchObject({ spoken: "card next" });
  });

  it("never sends a key that works only when not typing: such a command opens command search with its label", () => {
    expect(byId.get("regions.left")).toMatchObject({
      how: "search",
      label: "Go to the part of the window on the left",
      spoken: "region left",
    });
    const file = talonFile(modules, extra);
    expect(file).toContain(
      'region left:\n    user.command_search("Go to the part of the window on the left")',
    );
    expect(file).not.toMatch(/^ {4}key\(h\)$/m);
  });

  it("presses a movement command's own key where focus is, with no command search", () => {
    expect(byId.get("move.left")).toMatchObject({ how: "keys", keys: "left", spoken: "item left" });
    expect(byId.get("move.last")).toMatchObject({ how: "keys", keys: "end" });
    expect(byId.get("move.page-down")).toMatchObject({ how: "keys", keys: "pagedown" });
    expect(talonFile(modules, extra)).toContain("item left:\n    key(left)\n");
  });

  it("never sends Enter after a by-name label", () => {
    expect(talonFile(modules, extra)).not.toContain("key(enter)");
    expect(talonPython(modules, extra)).not.toContain("enter");
  });

  it("types the words said after a command that opens a field", () => {
    expect(talonFile(modules, extra)).toContain(
      'card find [<user.text>]:\n    key(cmd-f)\n    sleep(200ms)\n    insert(user.text or "")',
    );
  });

  it("speaks the four choice keys by overriding the captain's own choose action to press ⌘1 to ⌘4, with no rule of its own", () => {
    expect(byId.has("cards.choice-1")).toBe(false);
    expect(talonFile(modules, extra)).not.toContain("(choose");
    const python = talonPython(modules, extra);
    expect(python).toContain("def choose(number_small: int):");
    expect(python).not.toContain("Module");
    expect(talonPython(modules, extra)).toContain(
      'keys = {1: "cmd-1", 2: "cmd-2", 3: "cmd-3", 4: "cmd-4"}',
    );
  });

  it("never speaks Done, Decline or a command window run refuses", () => {
    for (const id of ["cards.done", "cards.decline", "updates.now", "size.larger"]) {
      expect(byId.has(id)).toBe(false);
      expect(skipped.map((s) => s.id)).toContain(id);
    }
    expect(skipped.find((s) => s.id === "cards.done")?.why).toContain("card's button");
  });
});

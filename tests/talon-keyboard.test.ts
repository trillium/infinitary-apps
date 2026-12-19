import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { type KeyboardModules, ownPanelCommands } from "../scripts/docs-site-keyboard.ts";
import {
  APP_NAME,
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

const modules = { keyboard, keymap, presets, panelCards } as unknown as KeyboardModules;
const ROOT = join(import.meta.dirname, "..");

describe("the Talon scope: only inside the Infinitary app", () => {
  // The release and fork bundle ids are the captain's own requirement (the fork's installed builds report the .dev id).
  const macPattern = () => {
    const python = readFileSync(join(ROOT, "talon/infinitary_app.py"), "utf8");
    const source = /os: mac\s+and app\.bundle: \/(.+)\//.exec(python)?.[1] ?? "";
    return new RegExp(source);
  };

  it("matches the release build's bundle id and the fork's .dev id in the shared app definition, and no other app", () => {
    const matches = (id: string) => macPattern().test(id);
    expect(matches("com.getinfinitary.infinitary")).toBe(true);
    expect(matches("com.getinfinitary.infinitary.dev")).toBe(true);
    expect(matches("com.getinfinitary.infinitaryx")).toBe(false);
    expect(matches("com.getinfinitary.infinitary.dev.helper")).toBe(false);
    expect(matches("xcom.getinfinitary.infinitary")).toBe(false);
  });

  it("matches the app by the name that definition declares, so no file holds a pattern of its own", () => {
    expect(readFileSync(join(ROOT, "talon/infinitary_app.py"), "utf8")).toContain(
      `mod.apps.${APP_NAME} =`,
    );
    expect(talonFile(modules)).not.toContain("app.bundle");
  });

  it("puts the app context above the dash of the .talon file, so every command is inside it", () => {
    const [header, body] = talonFile(modules).split(/^-$/m);
    const context = header?.split("\n").filter((line) => !line.startsWith("#") && line !== "");
    expect(context).toEqual([`app: ${APP_NAME}`, "os: mac"]);
    expect(body).toContain("message focus:");
    expect(body).not.toContain("app:");
  });

  it("puts the same context on the Python action, so the search action is not live in other apps", () => {
    expect(talonPython(modules)).toContain(`ctx.matches = r"""\napp: ${APP_NAME}\nos: mac\n"""`);
  });

  it("is the committed file", () => {
    expect(readFileSync(join(ROOT, TALON_FILE), "utf8")).toBe(talonFile(modules));
    expect(readFileSync(join(ROOT, TALON_PYTHON), "utf8")).toBe(talonPython(modules));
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
  const { commands, skipped } = talonCommands(modules);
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
    const file = talonFile(modules);
    expect(file).toContain(
      'region left:\n    user.command_search("Go to the part of the window on the left")',
    );
    expect(file).not.toMatch(/^ {4}key\(h\)$/m);
  });

  it("presses a movement command's own key where focus is, with no command search", () => {
    expect(byId.get("move.left")).toMatchObject({ how: "keys", keys: "left", spoken: "item left" });
    expect(byId.get("move.last")).toMatchObject({ how: "keys", keys: "end" });
    expect(byId.get("move.page-down")).toMatchObject({ how: "keys", keys: "pagedown" });
    expect(talonFile(modules)).toContain("item left:\n    key(left)\n");
  });

  it("never sends Enter after a by-name label", () => {
    expect(talonFile(modules)).not.toContain("key(enter)");
    expect(talonPython(modules)).not.toContain("enter");
  });

  it("types the words said after a command that opens a field", () => {
    expect(talonFile(modules)).toContain(
      'card find [<user.text>]:\n    key(cmd-f)\n    sleep(200ms)\n    insert(user.text or "")',
    );
  });

  // The captain's settled grammar: "choice <number_small>", one to four, only while Infinitary is
  // the focused app, pressing cmd-1 to cmd-4, which are cards.choice-1 to cards.choice-4.
  it("speaks the four choice keys as one choice <number_small> rule inside the app, and no choose words", () => {
    expect(byId.has("cards.choice-1")).toBe(false);
    const [, body] = talonFile(modules).split(/^-$/m);
    expect(body).toContain(
      "\nchoice <number_small>:\n    user.infinitary_card_choice(number_small)\n",
    );
    expect(body).not.toContain("choose <");
    expect(talonPython(modules)).not.toContain("def choose(");
  });

  it("presses cmd-1 to cmd-4 for choice one to four only inside the app, and declares the action with no body of its own", () => {
    const [outside, inside] = talonPython(modules).split('@ctx.action_class("user")');
    expect(outside).toMatch(
      /@mod\.action_class\nclass Actions:\n {4}def infinitary_card_choice\(number: int\):\n {8}"""[^"\n]+"""\n\n/,
    );
    expect(outside).toContain(`ctx.matches = r"""\napp: ${APP_NAME}\nos: mac\n"""`);
    expect(inside).toContain(
      '    def infinitary_card_choice(number: int):\n        keys = {1: "cmd-1", 2: "cmd-2", 3: "cmd-3", 4: "cmd-4"}\n        if number in keys:\n            actions.key(keys[number])\n',
    );
  });

  it("fails to generate when one of cards.choice-1 to cards.choice-4 no longer answers a key, so the ids stay", () => {
    const lost = {
      ...modules,
      keyboard: {
        ...modules.keyboard,
        keysOf: (bindings: unknown, id: string) =>
          id === "cards.choice-3" ? [] : modules.keyboard.keysOf(bindings, id),
      },
    };
    expect(() => talonCommands(lost)).toThrow("cards.choice-3");
  });

  it("never speaks Done, Decline or a command the community already presses", () => {
    for (const id of ["cards.done", "cards.decline", "size.larger"]) {
      expect(byId.has(id)).toBe(false);
      expect(skipped.map((s) => s.id)).toContain(id);
    }
    expect(skipped.find((s) => s.id === "cards.done")?.why).toContain("no spoken words");
  });
});

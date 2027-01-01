import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { communicationDir } from "../src/main/commandServer/commandServerIo";
import { TALON_STATE_FILE } from "../src/main/commandServer/talonState";
import { scratchDir } from "./helpers/scratchDirs";

/**
 * Intent (FORK-1366's part bare-hat-click, the captain: saying a hat alone
 * clicks what it is on, while this, that, up, down and a spelled run keep their
 * meaning, and the rule is on only while the window's file says the switch is
 * on and typing is no): the Talon files are run by the system's Python, the
 * words file as it is and the module against a stand-in `talon`.
 */
const TALON = resolve(__dirname, "../talon");

const LOAD = `
import importlib, json, sys, types
package = types.ModuleType("infinitary_talon")
package.__path__ = [sys.argv[1]]
sys.modules["infinitary_talon"] = package
`;

function python(script: string, env: Record<string, string> = {}): unknown {
  const out = execFileSync("python3", ["-I", "-B", "-c", `${LOAD}${script}`, TALON], {
    encoding: "utf8",
    env: { ...process.env, ...env },
  });
  return JSON.parse(out);
}

const WORDS = `words = importlib.import_module("infinitary_talon.fork_infinitary_bare_hat_words")\n`;

const file = (over: Record<string, unknown>) => ({
  card: null,
  version: null,
  buttons: [],
  typing: false,
  cardButtonWords: true,
  bareHatClick: true,
  ...over,
});

describe("when a hat said alone is the window's to click", { timeout: 60_000 }, () => {
  const on = (state: unknown) =>
    python(
      `${WORDS}print(json.dumps(words.rule_on(json.loads(${JSON.stringify(JSON.stringify(state))}))))`,
    );

  it("is on while the switch is on and no caret is in a text field", () => {
    expect(on(file({}))).toBe(true);
  });

  it("is off with the caret in a text field, the switch off, or no file", () => {
    expect(on(file({ typing: true }))).toBe(false);
    expect(on(file({ bareHatClick: false }))).toBe(false);
    expect(on(null)).toBe(false);
  });

  it("is off for a file an older window wrote, which has no such switch", () => {
    const { bareHatClick: _gone, ...older } = file({});
    expect(on(older)).toBe(false);
  });
});

describe("what a hat said alone sends and presses", { timeout: 60_000 }, () => {
  const mark = { type: "decoratedSymbol", symbolColor: "blue", character: "a" };

  it("sends the hat as the target of infinitary.clickHat", () => {
    expect(
      python(`${WORDS}print(json.dumps(words.click_request(${JSON.stringify(mark)})))`),
    ).toEqual({ target: { type: "primitive", mark } });
  });

  it("presses the key the hat's word pressed before, and nothing once the window clicked", () => {
    const key = (answer: unknown) =>
      python(
        `${WORDS}print(json.dumps(words.key_to_press(json.loads(${JSON.stringify(JSON.stringify(answer))}))))`,
      );
    expect(key({ type: "a" })).toBe("a");
    expect(key({ type: "1" })).toBe("1");
    expect(key({ type: "." })).toBe(".");
    expect(key({ pressed: true })).toBeNull();
    expect(key(null)).toBeNull();
    // Only one character is a key; anything longer is never typed.
    expect(key({ type: "air" })).toBeNull();
  });
});

/** The module's tag after the watcher reads a file, and the keys its action presses, with `talon` stood in. */
const MODULE = `
talon = types.ModuleType("talon")
pressed, sent = [], []
class Module:
    def tag(self, *a, **k): pass
    def list(self, *a, **k): pass
    def action_class(self, cls): return cls
class Context:
    def __init__(self):
        self.lists, self.tags = {}, []
class Quiet:
    def __getattr__(self, name):
        return lambda *a, **k: None
class Actions:
    class user:
        @staticmethod
        def run_rpc_command_get(command, arg):
            sent.append([command, arg])
            return json.loads(ANSWER)
    @staticmethod
    def key(value): pressed.append(value)
talon.Module, talon.Context = Module, Context
talon.actions = Actions
talon.app = talon.cron = talon.fs = Quiet()
talon.registry = types.SimpleNamespace(lists={})
sys.modules["talon"] = talon
buttons = importlib.import_module("infinitary_talon.infinitary_buttons")
hat = importlib.import_module("infinitary_talon.fork_infinitary_bare_hat")
buttons._watch()
hat.Actions.infinitary_click_hat({"type": "decoratedSymbol", "symbolColor": "default", "character": "a"})
print(json.dumps({"tags": buttons.ctx.tags, "sent": sent, "pressed": pressed}))
`;

describe.skipIf(process.platform === "win32")(
  "the Talon module's reading of the window's file",
  { timeout: 60_000 },
  () => {
    function run(state: unknown, answer: unknown): unknown {
      const temp = scratchDir("infinitary-talon-bare-hat-");
      const folder = communicationDir({ TMPDIR: temp });
      mkdirSync(folder, { mode: 0o700 });
      writeFileSync(join(folder, TALON_STATE_FILE), JSON.stringify(state));
      chmodSync(folder, 0o700);
      return python(`ANSWER = ${JSON.stringify(JSON.stringify(answer))}\n${MODULE}`, {
        TMPDIR: temp,
      });
    }

    it("turns its tag on from the file and presses the key when no control holds the word", () => {
      expect(run(file({}), { type: "a" })).toEqual({
        tags: ["user.infinitary_bare_hat"],
        sent: [
          [
            "infinitary.clickHat",
            {
              target: {
                type: "primitive",
                mark: { type: "decoratedSymbol", symbolColor: "default", character: "a" },
              },
            },
          ],
        ],
        pressed: ["a"],
      });
    });

    it("keeps its tag off while a caret is in a text field, and presses nothing after a click", () => {
      expect(run(file({ typing: true }), { pressed: true })).toMatchObject({
        tags: [],
        pressed: [],
      });
    });
  },
);

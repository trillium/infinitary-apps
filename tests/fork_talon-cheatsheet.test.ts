import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * FORK-1936, the captain's words: the Cursorless cheatsheet is "an HTML page as
 * per the way that cursorless normally does it ... served over HTTP". In
 * Infinitary's window, Talon's "cursorless cheat sheet" asks the window, which
 * opens the saved page in the browser; Talon opens no local file of its own.
 * Without the override, cursorless-talon also opens a local file in the browser,
 * one it asks VS Code to write and the window never writes, beside the served
 * page. The Talon file runs on the system's Python against a stand-in `talon`
 * that records what the file asks of it.
 */
const TALON_FILE = resolve(__dirname, "../talon/infinitary_cursorless.py");

const RUN = `
import json, runpy, sys, types, webbrowser
asked, opened, overrides = [], [], []
talon = types.ModuleType("talon")
class Context:
    def __init__(self):
        self.matches, self.tags = "", []
    def action_class(self, scope):
        def keep(cls):
            overrides.append((self, scope, cls))
            return cls
        return keep
class User:
    def private_cursorless_run_rpc_command_and_wait(self, command, arg=None):
        asked.append([command, arg])
talon.Context = Context
talon.actions = types.SimpleNamespace(user=User())
sys.modules["talon"] = talon
webbrowser.open = lambda url, *a, **k: opened.append(url)
runpy.run_path(sys.argv[1])
said = [(ctx, cls) for ctx, scope, cls in overrides if hasattr(cls, "private_cursorless_cheat_sheet_show_html")]
for ctx, cls in said:
    cls.private_cursorless_cheat_sheet_show_html()
print(json.dumps({"matches": [ctx.matches for ctx, _ in said], "asked": asked, "opened": opened}))
`;

describe.skipIf(process.platform === "win32")(
  "Talon's cursorless cheat sheet in Infinitary's window",
  () => {
    it("asks the window for the page and opens no local file", () => {
      const out = execFileSync("python3", ["-I", "-B", "-c", RUN, TALON_FILE], {
        encoding: "utf8",
      });
      const { matches, asked, opened } = JSON.parse(out) as {
        matches: string[];
        asked: unknown[];
        opened: string[];
      };
      expect(matches).toHaveLength(1);
      expect(matches[0]).toContain("app: infinitary");
      expect(matches[0]).toContain("tag: user.cursorless");
      expect(asked).toEqual([["cursorless.showCheatsheet", { version: 1 }]]);
      expect(opened).toEqual([]);
    });
  },
);

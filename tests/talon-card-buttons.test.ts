import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { communicationDir } from "../src/main/commandServer/commandServerIo";
import { TALON_STATE_FILE } from "../src/main/commandServer/talonState";
import { shortWordsOf } from "../src/shared/cardButtonWords";
import {
  MERGE_NOT_NOW_WORDS,
  MERGE_WORDS,
  REVIEW_CAREFULLY_WORDS,
  SKIP_RULES_MERGE_WORDS,
} from "../src/shared/vocabulary";
import { scratchDir } from "./helpers/scratchDirs";

/**
 * FORK-1454 (the approved plan's say-card-button-labels): saying a button's
 * whole label presses it. The Talon files are run by the system's Python, the
 * words file as it is and the watching module against a stand-in `talon`.
 */
const TALON = resolve(__dirname, "../talon");

/** Loads a talon/ module as part of a package, so its relative imports resolve. */
const LOAD = `
import importlib, json, sys, types
talon_dir = sys.argv[1]
package = types.ModuleType("infinitary_talon")
package.__path__ = [talon_dir]
sys.modules["infinitary_talon"] = package
`;

function python(script: string, input: unknown, env: Record<string, string> = {}): unknown {
  const out = execFileSync("python3", ["-I", "-B", "-c", `${LOAD}${script}`, TALON], {
    input: JSON.stringify(input),
    encoding: "utf8",
    env: { ...process.env, ...env },
  });
  return JSON.parse(out);
}

const entries = (state: unknown) =>
  python(
    `
words = importlib.import_module("infinitary_talon.infinitary_card_words")
print(json.dumps({k: json.loads(v) for k, v in words.card_entries(json.load(sys.stdin)).items()}))
`,
    state,
  ) as Record<string, { card: string; version: string; button: string }>;

const state = (buttons: [string, string][], cardButtonWords = true) => ({
  card: "approve-connector",
  version: "offer-7/life-2",
  buttons: buttons.map(([id, label]) => ({ id, label })),
  typing: false,
  cardButtonWords,
});

const press = (button: string) => ({
  card: "approve-connector",
  version: "offer-7/life-2",
  button,
});

describe("the words Talon takes from a card's buttons", { timeout: 60_000 }, () => {
  it("is each button's whole label, standing for the card, version and button shown", () => {
    expect(
      entries(
        state([
          ["always", "Always allow"],
          ["task", "Allow for this task"],
          ["once", "Only this time"],
          ["no", "Not now"],
          ["inf:chat", "Chat"],
        ]),
      ),
    ).toEqual({
      "always allow": press("always"),
      "allow for this task": press("task"),
      "only this time": press("once"),
      "not now": press("no"),
      chat: press("inf:chat"),
    });
  });

  it("takes merge, not now and review carefully as each its own words on a merge card", () => {
    // The user's ask: "not now", "review carefully", "merge" each press their button.
    const actions = [
      { id: "merge", label: MERGE_WORDS.batch, effect: { kind: "merge", after: "close" } },
      { id: "not-now", label: MERGE_NOT_NOW_WORDS },
      { id: "review-carefully", label: REVIEW_CAREFULLY_WORDS },
    ];
    const card = {
      ...state([]),
      buttons: actions.map((one) => {
        const say = shortWordsOf(one);
        return { id: one.id, label: one.label, ...(say.length > 0 ? { say } : {}) };
      }),
    };
    expect(entries(card)).toEqual({
      "merge in the next batch": press("merge"),
      merge: press("merge"),
      "not now": press("not-now"),
      "review carefully": press("review-carefully"),
    });
  });

  it("asks a merge past the branch rules for its whole label", () => {
    expect(
      shortWordsOf({
        label: SKIP_RULES_MERGE_WORDS,
        effect: { kind: "merge", after: "close", review: "r1" },
      }),
    ).toEqual([]);
  });

  it("lets a button labelled Merge keep that word over another's short words", () => {
    const card = state([["own", "Merge"]]);
    expect(
      entries({
        ...card,
        buttons: [...card.buttons, { id: "merge", label: MERGE_WORDS.batch, say: ["merge"] }],
      }).merge,
    ).toEqual(press("own"));
  });

  it("says numbers and signs as words", () => {
    expect(
      Object.keys(
        entries(
          state([
            ["a", "Send 2 notes"],
            ["b", "Approve & build"],
            ["c", "Raise it to 125%"],
            ["d", "I’ll do it"],
          ]),
        ),
      ),
    ).toEqual([
      "send two notes",
      "approve and build",
      "raise it to one hundred twenty five percent",
      "i'll do it",
    ]);
  });

  it("leaves out a one-word label that is a word for a key", () => {
    // "look" and "plus" type a key in Talon's community words.
    expect(
      Object.keys(
        entries(
          state([
            ["a", "Look"],
            ["b", "+"],
            ["c", "Merge"],
            ["d", "Look again"],
          ]),
        ),
      ),
    ).toEqual(["merge", "look again"]);
  });

  it("keeps one entry for two buttons that read the same, so the window refuses them by name", () => {
    expect(
      entries(
        state([
          ["first", "Keep it"],
          ["second", "Keep it"],
        ]),
      ),
    ).toEqual({ "keep it": press("first") });
  });

  it("gives no words to two different labels that only sound the same", () => {
    expect(
      entries(
        state([
          ["digit", "Keep 2"],
          ["word", "Keep two"],
        ]),
      ),
    ).toEqual({});
  });

  it("has no words while the switch is off or no card is in front", () => {
    expect(entries(state([["no", "Not now"]], false))).toEqual({});
    expect(
      entries({ card: null, version: null, buttons: [], typing: false, cardButtonWords: true }),
    ).toEqual({});
  });
});

/** The watching module's list and tags after one reading, with `talon` stood in. */
const WATCH = `
talon = types.ModuleType("talon")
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
talon.Module, talon.Context = Module, Context
talon.actions = talon.app = talon.cron = talon.fs = Quiet()
talon.registry = types.SimpleNamespace(lists={})
sys.modules["talon"] = talon
buttons = importlib.import_module("infinitary_talon.infinitary_buttons")
buttons._watch()
print(json.dumps({"words": sorted(buttons.ctx.lists.get("user.infinitary_card_button", {})), "tags": buttons.ctx.tags}))
`;

describe.skipIf(process.platform === "win32")(
  "the Talon module's reading of the window's file",
  { timeout: 60_000 },
  () => {
    function read(mode: number): unknown {
      const temp = scratchDir("infinitary-talon-buttons-");
      const folder = communicationDir({ TMPDIR: temp });
      mkdirSync(folder, { mode: 0o700 });
      writeFileSync(join(folder, TALON_STATE_FILE), JSON.stringify(state([["no", "Not now"]])));
      chmodSync(folder, mode);
      return python(WATCH, null, { TMPDIR: temp });
    }

    it("offers the labels from the folder the app writes, and turns its tag on", () => {
      expect(read(0o700)).toEqual({
        words: ["not now"],
        tags: ["user.infinitary_card_buttons"],
      });
    });

    it("takes nothing from a folder another user could write in", () => {
      expect(read(0o770)).toEqual({ words: [], tags: [] });
    });
  },
);

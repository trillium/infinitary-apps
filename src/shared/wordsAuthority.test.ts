import { describe, expect, it } from "vitest";
import { ACTIONS, actionRefusal } from "./actions";
import {
  needsReadback,
  readbackWords,
  WORDS_ARRIVAL_ONLY,
  WORDS_DANGER,
  WORDS_STAY_YOURS,
  wordsConsentKinds,
  wordsPassOrigin,
  wordsReach,
  wordsScreenName,
  wordsScreenOf,
} from "./wordsAuthority";

const window = { kind: "window" } as const;
const passed = (action: string) =>
  ({
    kind: "firstmate" as const,
    wake: "captain" as const,
    action: action as never,
    evidence: "turn my other Mac's Can take work off",
    words: { words: "turn it off", from: "turn", screen: window },
  }) as const;

// Intent: FORK-737 part 1 - a passing citation runs the hands and yours lines; without one they refuse.
describe("the words tier in actionRefusal", () => {
  it("runs a yours line on a passing citation and refuses it without one, naming from", () => {
    const line = ACTIONS.purge;
    expect(actionRefusal(line, passed("purge"))).toBeNull();
    const refused = actionRefusal(line, {
      kind: "firstmate",
      wake: "captain",
      action: "purge",
      evidence: "x",
    });
    expect(refused).toContain("cite them with from");
  });

  it("runs a hands line that changes something on a citation and leaves the no-citation hands line to its card", () => {
    expect(actionRefusal(ACTIONS["device-ability"], passed("device-ability"))).toBeNull();
    expect(
      actionRefusal(ACTIONS["device-ability"], {
        kind: "firstmate",
        wake: "captain",
        action: "device-ability",
        evidence: "x",
      }),
    ).toBe("This action stays with the captain in Settings.");
  });

  it("keeps the acts that open a place and the acts with no words to do them out of the run", () => {
    for (const name of WORDS_ARRIVAL_ONLY)
      expect(actionRefusal(ACTIONS[name as keyof typeof ACTIONS], passed(name))).not.toBeNull();
    for (const name of Object.keys(WORDS_STAY_YOURS))
      expect(actionRefusal(ACTIONS[name as keyof typeof ACTIONS], passed(name))).not.toBeNull();
  });

  it("asks for the words as evidence", () => {
    expect(actionRefusal(ACTIONS.purge, { ...passed("purge"), evidence: " " })).toBe(
      "Give the captain's words that asked for this change.",
    );
  });
});

describe("where words came from", () => {
  it("reads the mark: none is the window, command is the command, connector:name is the program", () => {
    expect(wordsScreenOf(undefined)).toEqual({ kind: "window" });
    expect(wordsScreenOf("command")).toEqual({ kind: "command" });
    expect(wordsScreenOf("connector:zapier")).toEqual({ kind: "connector", service: "zapier" });
    expect(wordsScreenName(wordsScreenOf("connector:zapier"))).toBe("connector zapier");
    expect(wordsScreenName(window, { name: "MacBook" })).toBe("the window on MacBook");
    expect(wordsScreenName(window)).toBe("the window");
  });
});

// Intent: FORK-737 question 2 - a program's words carry authority only within the ticks it holds, every one its click needs.
describe("where a program's words may act", () => {
  const holdsOnly = (service: string, have: string[]) => (s: string, kind: string) =>
    s === service && have.includes(kind);
  const program = { kind: "connector", service: "zapier" } as const;

  it("lets the window and the command pass whatever ticks exist", () => {
    const none = () => false;
    expect(wordsPassOrigin({ kind: "window" }, "purge", ["app", "danger"], none).ok).toBe(true);
    expect(wordsPassOrigin({ kind: "command" }, "purge", ["app", "danger"], none).ok).toBe(true);
  });

  it("refuses a program that lacks one of the kinds, naming the missing one", () => {
    const result = wordsPassOrigin(
      program,
      "purge",
      ["app", "danger"],
      holdsOnly("zapier", ["app"]),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.why).toContain('"danger"');
  });

  it("passes a program that holds every kind", () => {
    expect(
      wordsPassOrigin(program, "purge", ["app", "danger"], holdsOnly("zapier", ["app", "danger"]))
        .ok,
    ).toBe(true);
  });

  // Intent: FORK-737 - a program's words never widen its own ticks or turn the switch on.
  it("never lets a program's words turn the switch, even holding every tick", () => {
    const everything = () => true;
    expect(wordsPassOrigin(program, "words-act-like-clicks", ["app"], everything).ok).toBe(false);
  });
});

describe("the consent kinds a click needs", () => {
  it.each([
    ["device-ability", ["app"]],
    ["purge", ["app", "danger"]],
    ["device-remove", ["app", "danger"]],
    ["integration-action-rule", ["app", "integration"]],
    ["device-update", ["app", "install"]],
    ["secrets-page", ["app", "secrets"]],
    ["account-sign-in", ["app", "account"]],
  ])("%s needs %j", (action, kinds) => {
    expect(wordsConsentKinds(action)).toEqual(kinds);
  });
});

// Intent: FORK-737 question 1 - the default reads back only acts marked permanent or destructive.
describe("which acts read back", () => {
  it("reads back exactly the destructive and permanent acts", () => {
    for (const name of ["device-remove", "purge", "kept-job-forget", "home-move", "keep-home"])
      expect(needsReadback(name), name).toBe(true);
    for (const name of [
      "device-ability",
      "diagnostics",
      "device-update",
      "words-act-like-clicks",
      "kept-job-remove",
    ])
      expect(needsReadback(name), name).toBe(false);
  });

  it("marks only acts the catalog has", () => {
    for (const name of [...WORDS_DANGER, ...WORDS_ARRIVAL_ONLY, ...Object.keys(WORDS_STAY_YOURS)])
      expect(Object.hasOwn(ACTIONS, name), name).toBe(true);
  });
});

describe("the readback's closing words", () => {
  it("says it will do the act when the line runs, and open the place when it only opens one", () => {
    expect(readbackWords("Remove Mac mini?")).toBe(
      "Remove Mac mini? Say yes to this and I will do it.",
    );
    expect(readbackWords("Move it?", true)).toBe(
      "Move it? Say yes and I will open the place where you confirm it.",
    );
  });
});

describe("what words do at a call", () => {
  it.each([
    ["card-close", "stays"],
    ["plugin-consent", "stays"],
    ["device-invite", "opens"],
    ["integration-key", "opens"],
    ["device-update", "opens"],
    ["diagnostics", "runs"],
    ["device-ability", "runs"],
    ["purge", "runs"],
  ])("%s %s", (action, reach) => {
    expect(wordsReach(action, ACTIONS[action as keyof typeof ACTIONS])).toBe(reach);
  });
});

// Intent: FORK-737 part 1 - an integration action set to Always allowed on words can be undone to Asks you.
describe("undoing an integration action's rule", () => {
  const reverse = ACTIONS["integration-action-rule"].reverse;
  const before = {
    integrations: [{ id: "github", rules: [{ name: "create_issue", rule: "ask" }] }],
  };

  it("restores the rule the act replaced", () => {
    expect(reverse?.({ id: "github", action: "create_issue", allowed: true }, before)).toEqual({
      id: "github",
      action: "create_issue",
      allowed: false,
    });
  });

  it("offers no undo for a rule that was switched off, which this change cannot set again", () => {
    const off = {
      integrations: [{ id: "github", rules: [{ name: "create_issue", rule: "off" }] }],
    };
    expect(reverse?.({ id: "github", action: "create_issue", allowed: true }, off)).toBeNull();
  });
});

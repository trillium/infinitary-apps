import { describe, expect, it } from "vitest";
import { ACTIONS, actionRefusal } from "./actions";
import {
  needsReadback,
  WORDS_ARRIVAL_ONLY,
  WORDS_DANGER,
  WORDS_STAY_YOURS,
  wordsPassOrigin,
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
  });

  // Intent: FORK-737 question 2 - a program's words carry authority only within the ticks it holds.
  it("lets the window and the command pass, and a program only for a tick it holds", () => {
    const holds = (service: string, kind: string) => service === "zapier" && kind === "app";
    expect(wordsPassOrigin({ kind: "window" }, "purge", "danger", holds).ok).toBe(true);
    expect(wordsPassOrigin({ kind: "command" }, "purge", "danger", holds).ok).toBe(true);
    const program = { kind: "connector", service: "zapier" } as const;
    expect(wordsPassOrigin(program, "device-ability", "app", holds).ok).toBe(true);
    expect(wordsPassOrigin(program, "purge", "danger", holds).ok).toBe(false);
  });

  // Intent: FORK-737 - a program's words never widen its own ticks or turn the switch on.
  it("never lets a program's words turn the switch or its own ticks", () => {
    const everything = () => true;
    const program = { kind: "connector", service: "zapier" } as const;
    expect(wordsPassOrigin(program, "words-act-like-clicks", "app", everything).ok).toBe(false);
    expect(wordsPassOrigin(program, "anything", "connector", everything).ok).toBe(false);
  });
});

// Intent: FORK-737 question 1 - the default reads back only acts marked permanent or destructive.
describe("which acts read back", () => {
  it("reads back each marked act by default and no other", () => {
    for (const name of Object.keys(WORDS_DANGER)) expect(needsReadback(name)).toBe(true);
    expect(needsReadback("device-ability")).toBe(false);
    expect(needsReadback("device-ability", "every")).toBe(true);
    expect(needsReadback("purge", "none")).toBe(false);
  });

  it("marks only acts the catalog has", () => {
    for (const name of [
      ...Object.keys(WORDS_DANGER),
      ...WORDS_ARRIVAL_ONLY,
      ...Object.keys(WORDS_STAY_YOURS),
    ])
      expect(Object.hasOwn(ACTIONS, name), name).toBe(true);
  });
});

import { describe, expect, it } from "vitest";
import {
  displayTaskKey,
  nameToPart,
  projectNameParts,
  splitTaskKey,
  storedKeyOfNamed,
  TASK_KEYS_MAX,
  taskKeyParts,
  taskKeysIn,
  taskKeysNamedIn,
} from "./taskKeys";

describe("taskKeysIn", () => {
  it("finds every key, once each, in order", () => {
    expect(taskKeysIn("FI3-572 and F13-572 (FM3K-1), then FI3-572 again; SCR-3. AB-90's")).toEqual([
      "FI3-572",
      "F13-572",
      "FM3K-1",
      "SCR-3",
      "AB-90",
    ]);
  });

  it("reads keys in markup and in the text around tags", () => {
    expect(
      taskKeysIn('<p>See <code>FI3-594</code>,<span class="inf-mono">SCR-2</span></p>'),
    ).toEqual(["FI3-594", "SCR-2"]);
  });

  it("leaves words that only look like keys", () => {
    expect(
      taskKeysIn(
        "fi3-572 FI3-594-plan card-FI3-594 xFI3-1 FI3_1 ABCDE-1 A-1 FI3- -12 FI3-1a 2026-10-03",
      ),
    ).toEqual([]);
  });

  it("stops at TASK_KEYS_MAX", () => {
    const text = Array.from({ length: TASK_KEYS_MAX + 5 }, (_, n) => `SCR-${n + 1}`).join(" ");
    const keys = taskKeysIn(text);
    expect(keys).toHaveLength(TASK_KEYS_MAX);
    expect(keys.at(-1)).toBe(`SCR-${TASK_KEYS_MAX}`);
  });
});

describe("taskKeyParts", () => {
  it("cuts out only the keys it is told to link, keeping every other word as written", () => {
    const known = new Set(["FI3-12", "SCR-3"]);
    expect(
      taskKeyParts("FI3-12 waits on SCR-3, not F13-572 or FI3-12-plan; then FI3-12.", (key) =>
        known.has(key),
      ),
    ).toEqual([
      { key: "FI3-12" },
      { text: " waits on " },
      { key: "SCR-3" },
      { text: ", not F13-572 or FI3-12-plan; then " },
      { key: "FI3-12" },
      { text: "." },
    ]);
  });

  it("leaves words with no linked key whole", () => {
    expect(taskKeyParts("SCR-3 is its own key", () => false)).toEqual([
      { text: "SCR-3 is its own key" },
    ]);
    expect(taskKeyParts("", () => true)).toEqual([]);
  });
});

// The captain's ask for #311's plan: "split the task key to two parts. the
// project key part hover previews the project, and the number part hover
// previews the task".
describe("splitTaskKey", () => {
  it("cuts a key into its project part and its number part, the number keeping the hyphen", () => {
    expect(splitTaskKey("INF-9854")).toEqual({ project: "INF", number: "-9854" });
    expect(splitTaskKey("FI3-1")).toEqual({ project: "FI3", number: "-1" });
  });

  it("cuts nothing that is not one whole key", () => {
    expect(splitTaskKey("first mate")).toBeNull();
    expect(splitTaskKey("inf-9854")).toBeNull();
    expect(splitTaskKey("INF-9854-plan")).toBeNull();
    expect(splitTaskKey("")).toBeNull();
  });
});

// FORK-89's approved plan: the name part of a project's key, from its name.
describe("projectNameParts", () => {
  const projects = [
    { key: "INTE", name: "Interceptor" },
    { key: "FORK", name: "infinitary apps fork" },
    { key: "SCR", name: "Scratch" },
  ];

  it("writes each name lowercase with whitespace as hyphens", () => {
    expect(projectNameParts(projects)).toEqual(
      new Map([
        ["INTE", "interceptor"],
        ["FORK", "infinitary-apps-fork"],
        ["SCR", "scratch"],
      ]),
    );
  });

  it("keeps the name's own case when asked", () => {
    expect(nameToPart("  Tiny   Keyboard ", "named")).toBe("Tiny-Keyboard");
  });

  it("keeps the short key of a project whose name is empty", () => {
    expect([...projectNameParts([{ key: "AB", name: "   " }]).keys()]).toEqual([]);
  });

  it("keeps the short key of both projects that share a name, in any case", () => {
    const parts = projectNameParts([
      { key: "AA", name: "Web app" },
      { key: "BB", name: "web  APP" },
      { key: "CC", name: "Other" },
    ]);
    expect([...parts.keys()]).toEqual(["CC"]);
  });

  it("keeps the short key of a project whose name equals another project's short key", () => {
    const parts = projectNameParts([
      { key: "VRMS", name: "Voice recorder" },
      { key: "TK", name: "VRMS" },
    ]);
    expect([...parts.keys()]).toEqual(["VRMS"]);
  });
});

describe("displayTaskKey", () => {
  const parts = new Map([["INTE", "interceptor"]]);
  it("draws the name part before the number", () => {
    expect(displayTaskKey("INTE-4", parts)).toBe("interceptor-4");
  });
  it("keeps a key whose project has no name part, and anything that is not a key", () => {
    expect(displayTaskKey("SCR-1165", parts)).toBe("SCR-1165");
    expect(displayTaskKey("first mate", parts)).toBe("first mate");
  });
});

// The captain's own words: "interceptor – 4".
describe("storedKeyOfNamed", () => {
  const parts = new Map([
    ["INTE", "interceptor"],
    ["FORK", "infinitary-apps-fork"],
  ]);
  it.each([
    "interceptor-4",
    "Interceptor-4",
    "INTERCEPTOR – 4",
    "interceptor 4",
    "interceptor – 4",
  ])("reads %s as INTE-4", (input) => {
    expect(storedKeyOfNamed(input, parts)).toBe("INTE-4");
  });
  it("reads a name with hyphens or spaces in it", () => {
    expect(storedKeyOfNamed("infinitary apps fork 89", parts)).toBe("FORK-89");
    expect(storedKeyOfNamed("infinitary-apps-fork-89", parts)).toBe("FORK-89");
  });
  it("names nothing for an unknown name or no number", () => {
    expect(storedKeyOfNamed("scratch-1", parts)).toBeNull();
    expect(storedKeyOfNamed("interceptor", parts)).toBeNull();
  });
});

describe("text with names in it", () => {
  const parts = new Map([["INTE", "interceptor"]]);
  it("finds a stored key and a name-number, each once, as the stored key", () => {
    expect(taskKeysNamedIn("Interceptor-4 and INTE-4, then interceptor–5; inte-9", parts)).toEqual([
      "INTE-4",
      "INTE-5",
    ]);
  });
  it("cuts both forms out of the words, keeping what was written", () => {
    expect(taskKeyParts("see interceptor-4.", () => true, parts)).toEqual([
      { text: "see " },
      { key: "INTE-4", written: "interceptor-4" },
      { text: "." },
    ]);
  });
  it("leaves a name that is part of a longer word", () => {
    expect(taskKeysNamedIn("interceptor-4-plan xinterceptor-4", parts)).toEqual([]);
  });
});

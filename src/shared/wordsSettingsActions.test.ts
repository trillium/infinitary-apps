import { describe, expect, it } from "vitest";
import { ACTION_EXCEPTIONS } from "./actionCoverage";
import { ACTIONS, type ActionName } from "./actions";
import { WORDS_DANGER, wordsPassOrigin } from "./wordsAuthority";
import { wordsSettingsLines } from "./wordsSettingsActions";

// Intent: FORK-737 part 2 - every consent and destructive channel becomes a words line, four stay outside.
describe("the Settings buttons that run on the captain's words", () => {
  it("leaves outside only the four channels with a named reason, among the consent and destructive ones", () => {
    const stay = Object.entries(ACTION_EXCEPTIONS)
      .filter(([, [ground]]) => ground === "consent" || ground === "destructive")
      .map(([channel]) => channel)
      .filter((channel) => !channel.startsWith("inf:cards:"))
      .sort();
    expect(stay).toEqual([
      "inf:app:reset-prepare",
      "inf:home-reset:start",
      "inf:secrets:decide",
      "inf:update:hold",
    ]);
  });

  it("keeps a credential channel outside unless it is a check, cancel or discover step", () => {
    const stepped = Object.entries(wordsSettingsLines)
      .filter(([name]) => /cancel|check|recheck|discover/.test(name))
      .map(([, line]) => line.change as string);
    for (const channel of stepped) expect(ACTION_EXCEPTIONS).not.toHaveProperty(channel);
    for (const channel of [
      "inf:accounts:custom:connect",
      "inf:accounts:custom:prepare",
      "inf:auth:prompt-reply",
    ])
      expect(ACTION_EXCEPTIONS).toHaveProperty(channel);
  });

  const MINI = { id: "dev-mini", kind: "mac", name: "Mac mini" };
  const STUDIO = { id: "dev-studio", kind: "mac", name: "Mac Studio" };
  const devices = [MINI, STUDIO];

  // The captain hears these words before they say yes, so each names what it acts on.
  it("reads back each act by the name of the computer, job, program or command it acts on", () => {
    const say = (
      name: string,
      value: Record<string, unknown>,
      current: unknown = null,
      also?: unknown,
    ) => {
      const line = ACTIONS[name as ActionName];
      expect(line.says, name).toBeDefined();
      return line.says?.(value, current, also) ?? "";
    };
    expect(say("device-carry-on", { args: [MINI.id, STUDIO.id] }, devices)).toBe(
      "This removes Mac mini and carries its started tasks on Mac Studio. Work not yet saved from the removed one stays behind.",
    );
    expect(say("tailscale-logout", { args: [{ deviceId: STUDIO.id }] }, devices)).toContain(
      "Mac Studio",
    );
    expect(say("home-move", { deviceId: MINI.id }, devices)).toContain("Mac mini");
    expect(
      say(
        "keep-home",
        { keep: "other" },
        { standbys: [], twoHomes: { deviceId: "m", name: "Mac mini" } },
      ),
    ).toContain("Mac mini");
    expect(
      say(
        "kept-job-forget",
        { id: "j1" },
        { jobs: [{ id: "j1", label: "dev server", computerName: "Mac mini" }] },
      ),
    ).toBe(
      "This takes the kept job dev server on Mac mini off the list without removing it, so it may still run there.",
    );
    expect(
      say(
        "allowance-reader-set",
        { args: ["acct", "/usr/bin/reader", STUDIO.id] },
        [{ id: "acct", label: "Work Claude" }],
        devices,
      ),
    ).toBe(
      'This runs the command "/usr/bin/reader" every five minutes on Mac Studio to read the allowance of Work Claude.',
    );
    expect(
      say("recommendation-tool-set", { args: [{ kind: "command", path: "/opt/pick" }] }),
    ).toContain('"/opt/pick"');
    expect(
      say("recommendation-tool-set", {
        args: [{ kind: "http", url: "https://pick.example/x", allowPlainHttp: false }],
      }),
    ).toContain('"https://pick.example/x"');
    expect(say("claude-tokens-change", { args: [{ kind: "fix", name: "work.token" }] })).toBe(
      "This makes the Claude token file work.token private again.",
    );
  });

  it("puts every act that cannot be undone behind a readback", () => {
    for (const name of [
      "device-carry-on",
      "recommendation-tool-set",
      "home-move",
      "keep-home",
      "kept-job-forget",
    ])
      expect(WORDS_DANGER.has(name), name).toBe(true);
    for (const name of WORDS_DANGER) {
      const line = ACTIONS[name as ActionName];
      expect(name === "purge" || line.says !== undefined || line.offer !== undefined, name).toBe(
        true,
      );
    }
  });

  it("offers a token fix only, since a pin is always refused", () => {
    const value = wordsSettingsLines["claude-tokens-change"].value;
    expect(value.safeParse({ args: [{ kind: "pin", account: null }] }).success).toBe(false);
    expect(value.safeParse({ args: [{ kind: "fix", name: "work.token" }] }).success).toBe(true);
  });

  it("runs every line beside the queue and records only the first mate's act on words", () => {
    for (const [name, line] of Object.entries(wordsSettingsLines)) {
      expect(line.unqueued, name).toBe(true);
      expect(line.trailOnWords, name).toBe(true);
    }
  });

  it("writes no Activity line for an act the channel answered it did not do", () => {
    const trail = (name: keyof typeof wordsSettingsLines, args: unknown[], result: unknown) =>
      wordsSettingsLines[name].trailOf?.(args, result, devices);
    expect(trail("device-update-app", [MINI.id], { asked: false })).toBeNull();
    expect(trail("device-update-app", [MINI.id], { asked: true })).toEqual({
      text: "asked Mac mini to update the app",
    });
    expect(trail("device-update-later", [MINI.id], false)).toBeNull();
    expect(
      trail("claude-tokens-change", [{ kind: "fix", name: "a" }], { refused: true, view: {} }),
    ).toBeNull();
    expect(trail("update-install", [], { ok: false, problem: "busy" })).toBeNull();
    expect(trail("device-carry-on", [MINI.id, STUDIO.id], { moving: 3, stayed: [] })).toEqual({
      text: "began carrying 3 tasks of Mac mini on Mac Studio",
    });
  });

  it("tells the first mate a model list, a count and what a check read", () => {
    expect(
      wordsSettingsLines["custom-connection-discover"].answers?.([
        { id: "m1", context: 8 },
        { id: "m2" },
      ]),
    ).toEqual({ models: ["m1", "m2"] });
    expect(
      wordsSettingsLines["device-carry-on"].answers?.({ moving: 2, stayed: ["a task stayed"] }),
    ).toEqual({ moving: 2, stayed: ["a task stayed"] });
    expect(
      wordsSettingsLines["allowance-reader-check"].answers?.({
        ok: true,
        plan: "pro",
        windows: [{ label: "5h", usedPercent: 40, nested: { x: 1 } }],
      }),
    ).toEqual({ ok: true, plan: "pro", windows: [{ label: "5h", usedPercent: 40 }] });
  });

  it("serves the ids a request takes and the value that puts a tick back", () => {
    const custom = wordsSettingsLines["custom-connection-check"].readValue?.([
      { draftId: "d1", label: "Local model", baseUrl: "http://x" },
      { accountId: "a1", label: "Saved one", baseUrl: "http://y" },
    ]);
    expect(custom).toEqual({
      connections: [
        { id: "d1", draft: true, label: "Local model" },
        { id: "a1", draft: false, label: "Saved one" },
      ],
    });
    const before = wordsSettingsLines["browser-sign-ins-automatic"].readValue?.({
      available: true,
      signIns: [{ site: "example.com", id: "s1", savedAt: 1, automatic: true }],
    });
    expect(before).toMatchObject({ signIns: [{ site: "example.com", id: "s1", automatic: true }] });
    expect(
      wordsSettingsLines["browser-sign-ins-automatic"].reverse?.(
        { args: ["example.com", "s1", false] },
        before ?? {},
      ),
    ).toEqual({ args: ["example.com", "s1", true] });
    const services = wordsSettingsLines["connector-allowed"].readValue?.({
      connectors: [{ name: "zapier", paused: false, abilities: ["read"], grants: [] }],
    });
    expect(
      wordsSettingsLines["connector-allowed"].reverse?.(
        { args: ["zapier", { ability: "read", on: false }] },
        services ?? {},
      ),
    ).toEqual({ args: ["zapier", { ability: "read", on: true }] });
    expect(
      wordsSettingsLines["connector-allowed"].reverse?.(
        { args: ["zapier", { everything: true }] },
        services ?? {},
      ),
    ).toEqual({ args: ["zapier", { everything: false }] });
    const tool = wordsSettingsLines["recommendation-tool-set"];
    expect(
      tool.reverse?.(
        { args: [{ kind: "none" }] },
        tool.readValue?.({ recommendationTool: { kind: "command", path: "/opt/pick" } }) ?? {},
      ),
    ).toEqual({ args: [{ kind: "command", path: "/opt/pick" }] });
  });

  it("refuses to make or copy a client's answer link, whose key travels in its address", () => {
    const refuses = wordsSettingsLines["connector-answer-link"].refuses;
    expect(refuses?.(["zapier", "make"])).toContain("never passes through a message");
    expect(refuses?.(["zapier", "copy"])).toContain("never passes");
    expect(refuses?.(["zapier", "remove"])).toBeNull();
  });

  it("never lets a program's words change a program, though it holds every tick", () => {
    const holdsAll = () => true;
    for (const name of [
      "connector-pause",
      "connector-allowed",
      "connector-remove",
      "connector-answer-link",
    ])
      expect(
        wordsPassOrigin({ kind: "connector", service: "zapier" }, name, ["app"], holdsAll).ok,
        name,
      ).toBe(false);
  });

  // Intent: the approved plan says undo restores what stood before.
  it("undoes a program's tick to what stood, or offers no undo", () => {
    const line = wordsSettingsLines["connector-allowed"];
    const reading = (over: Record<string, unknown>) =>
      line.readValue?.({
        connectors: [{ name: "zapier", paused: false, abilities: ["read"], grants: [], ...over }],
      }) ?? {};
    expect(
      line.reverse?.(
        { args: ["zapier", { ability: "read", on: false }] },
        reading({ everything: true }),
      ),
    ).toEqual({ args: ["zapier", { everything: true }] });
    expect(
      line.reverse?.({ args: ["zapier", { project: "p1" }] }, reading({ project: "p0" })),
    ).toBeNull();
  });

  it("names the account and the computer when an allowance reader is read back", () => {
    const line = wordsSettingsLines["allowance-reader-set"];
    const accounts = [{ id: "a1", label: "Work Claude" }];
    expect(line.says?.({ args: ["a1", null] }, accounts)).toBe(
      "This stops the command that reads the allowance of Work Claude.",
    );
    expect(line.says?.({ args: ["a1", "/usr/bin/r", MINI.id] }, accounts, devices)).toBe(
      'This runs the command "/usr/bin/r" every five minutes on Mac mini to read the allowance of Work Claude.',
    );
  });
});

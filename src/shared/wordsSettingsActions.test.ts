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
  // What the computers' sign-ins read gives: Studio has an account and a running sign-in, Mini has said nothing.
  const signIns = [
    { deviceId: MINI.id, name: MINI.name, onThisMac: false, signIns: null, flows: [] },
    {
      deviceId: STUDIO.id,
      name: STUDIO.name,
      onThisMac: false,
      signIns: { accounts: [{ id: "s1", label: "Studio Claude" }] },
      flows: [
        {
          signInId: "flow-1",
          deviceId: STUDIO.id,
          providerId: "openai-codex",
          target: "account",
          phase: "running",
          link: "https://example.invalid/secret",
        },
      ],
    },
  ];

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
        { args: ["s1", "/usr/bin/reader", STUDIO.id] },
        [{ id: "acct", label: "Work Claude" }],
        signIns,
      ),
    ).toBe(
      'This runs the command "/usr/bin/reader" every five minutes on Mac Studio to read the allowance of Studio Claude.',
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
      "connector-screens",
      "connector-remove",
      "connector-answer-link",
      // FORK-867: Let programs zoom your windows is the person's, never a program's to turn on.
      "connector-zoom",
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
    // Allow everything is refused for a limited program, so no undo is offered.
    expect(
      line.reverse?.({ args: ["zapier", { project: "p1" }] }, reading({ everything: true })),
    ).toBeNull();
  });

  // Intent: the approved plan has the readback say what will happen, and an account on another computer is not in this computer's list.
  it("names the account in Activity for a reader on another computer, whose accounts the dispatcher reads before", () => {
    const line = wordsSettingsLines["allowance-reader-set"];
    expect(
      line.trailOf?.(["s1", null, STUDIO.id], { ok: true }, [{ id: "s1", label: "Studio Claude" }]),
    ).toEqual({ text: "cleared the allowance reader of Studio Claude" });
  });

  it("names the account and the computer when an allowance reader is read back", () => {
    const line = wordsSettingsLines["allowance-reader-set"];
    const accounts = [{ id: "a1", label: "Work Claude" }];
    expect(line.says?.({ args: ["a1", null] }, accounts, signIns)).toBe(
      "This stops the command that reads the allowance of Work Claude on this computer.",
    );
    expect(line.says?.({ args: ["s1", null, STUDIO.id] }, accounts, signIns)).toBe(
      "This stops the command that reads the allowance of Studio Claude on Mac Studio.",
    );
    expect(line.says?.({ args: ["a1", "/usr/bin/r", MINI.id] }, accounts, signIns)).toBe(
      'This runs the command "/usr/bin/r" every five minutes on Mac mini to read the allowance of an account I could not name.',
    );
  });

  // Intent: the approved task runs the cancel step of a sign-in on the captain's words, which needs the running sign-in's id.
  it("serves each running sign-in's id with its computer and provider, never its link", () => {
    const line = wordsSettingsLines["device-sign-in-cancel"];
    expect(line.current).toBe("inf:devices:sign-ins");
    expect(line.readValue?.(signIns)).toEqual({
      signIns: [{ signInId: "flow-1", computer: "Mac Studio", provider: "openai-codex" }],
    });
    expect(line.trailOf?.(["flow-1"], { ok: true }, signIns)).toEqual({
      text: "cancelled a sign-in on Mac Studio",
    });
  });

  // Intent: an Activity line says what happened, and these handlers answer the whole view either way.
  it("writes no Activity line for a program, place or switch that was not there or did not change", () => {
    const view = {
      connectors: [{ name: "zapier", paused: false, abilities: ["read"], grants: [] }],
      places: [{ integration: "github", action: "read", scope: "repo-1" }],
    };
    const trail = (name: keyof typeof wordsSettingsLines, args: unknown[], result: unknown) =>
      wordsSettingsLines[name].trailOf?.(args, result, view);
    expect(trail("connector-pause", ["zapier", true], view)).toEqual({
      text: "paused the connected program zapier",
    });
    expect(trail("connector-pause", ["zapier", false], view)).toBeNull();
    expect(trail("connector-pause", ["gone", true], view)).toBeNull();
    const zoomLine = wordsSettingsLines["connector-zoom"];
    expect(zoomLine.trailOf?.([false], { on: false }, { on: true })).toEqual({
      text: "stopped connected programs zoom Infinitary's windows",
    });
    expect(zoomLine.trailOf?.([true], { on: true }, { on: true })).toBeNull();
    const ticked = {
      connectors: [{ name: "zapier", paused: false, abilities: [], grants: [] }],
    };
    expect(trail("connector-allowed", ["zapier", { ability: "read", on: false }], ticked)).toEqual({
      text: "changed what the connected program zapier may do",
    });
    expect(trail("connector-allowed", ["zapier", { ability: "read", on: true }], view)).toBeNull();
    expect(trail("connector-remove", ["gone"], view)).toBeNull();
    expect(trail("connector-remove", ["zapier"], view)).toEqual({
      text: "removed the connected program zapier",
    });
    const screens = (on: boolean) =>
      wordsSettingsLines["connector-screens"].trailOf?.([on], { on }, { on: true });
    expect(screens(false)).toEqual({
      text: "stopped connected programs seeing and guiding the screens",
    });
    expect(screens(true)).toBeNull();
    const keyed = { connectors: [{ name: "zapier", answerLink: true }, { name: "plain" }] };
    const ended = (name: string) =>
      wordsSettingsLines["connector-answer-link"].trailOf?.(
        [name, "remove"],
        { address: null },
        keyed,
      );
    expect(ended("zapier")).toEqual({ text: "ended the answer page key of zapier" });
    expect(ended("plain")).toBeNull();
    expect(ended("gone")).toBeNull();
    expect(trail("integration-forget-place", ["github", "read", "repo-9"], view)).toBeNull();
    expect(trail("integration-forget-place", ["github", "read", "repo-1"], view)).toEqual({
      text: "forgot a place for github",
    });
  });
});

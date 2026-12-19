import type { CoreInvokeChannel } from "@shared/ipc";
import type { WordsPassed } from "@shared/wordsAuthority";
import { describe, expect, it } from "vitest";
import type { CoreDispatch } from "../dispatcher";
import { createAppTools } from "./appTools";

const words = (over: Partial<WordsPassed> = {}): WordsPassed => ({
  words: "put off the update",
  from: "turn",
  screen: { kind: "window" },
  seq: 1,
  ...over,
});

/** The first mate's app_change over a home that answers each read and records each change. */
function setup(passed: () => WordsPassed = () => words(), seq = { now: 1 }) {
  const calls: { channel: string; args: unknown; actorWords?: WordsPassed }[] = [];
  const dispatch = (async (channel: CoreInvokeChannel, args: unknown, actor?: unknown) => {
    calls.push({
      channel,
      args,
      actorWords: (actor as { words?: WordsPassed } | undefined)?.words,
    });
    if (channel === "inf:settings:web-search:get") return { rows: [{ id: "exa", allowed: true }] };
    if (channel === "inf:integrations:list")
      return { integrations: [], connectors: [{ name: "zapier", paused: false }] };
    if (channel === "inf:connector:screens:get") return { on: true };
    return undefined;
  }) as unknown as CoreDispatch;
  const tools = createAppTools({
    dispatch,
    handover: () => "card",
    actor: () => ({ kind: "firstmate", wake: "captain" }),
    words: () => ({ ok: true, passed: passed() }),
    wordsSeq: () => seq.now,
    connectorHolds: (service) => service === "zapier",
  });
  const change = tools.find((tool) => tool.name === "app_change");
  const state = tools.find((tool) => tool.name === "app_state");
  if (!change || !state) throw new Error("Missing app_change or app_state");
  const run = async (params: Record<string, unknown>) =>
    (await change.run(params as never)).text as string;
  const read = async (params: Record<string, unknown>) =>
    (await state.run(params as never)).text as string;
  const changes = () =>
    calls.filter((call) => /:(later|remove|pause|set|cancel)/.test(call.channel));
  return { run, read, calls, changes, seq };
}

// Intent: FORK-737 part 2 - the click-only Settings buttons run on the captain's cited typed words.
describe("Settings buttons on the captain's words", () => {
  it("puts off an update on a cited message, with the exact request the button sends", async () => {
    const { run, calls } = setup();
    const answer = JSON.parse(
      await run({
        action: "update-later",
        value: { args: [] },
        evidence: "put off the update",
        from: "turn",
      }),
    );
    expect(answer.onYourWords).toBe(true);
    expect(calls.find((call) => call.channel === "inf:update:later")?.args).toEqual([]);
  });

  // Intent: the fork's prompt trim (docs/orchestrator-contract.md, "How a trim works") moved the action
  // names from app_change's schema to app_state, so what a click-only line takes must be readable there.
  it("finds an action by app_state's names, reads what its value holds, and runs it by that name", async () => {
    const { run, read, calls } = setup();
    const index = JSON.parse(await read({})) as { areas: { area: string; actions: string[] }[] };
    expect(index.areas.find(({ area }) => area === "general")?.actions).toContain(
      "kept-files-remove",
    );
    const one = JSON.parse(await read({ action: "kept-files-remove" }));
    expect(one).toMatchObject({ onCitedWords: "runs", readback: true });
    expect(one.line).toContain("args is");
    // An action the first mate runs itself keeps its rules there too.
    const aside = JSON.parse(await read({ action: "card-aside" }));
    expect(aside.line).toContain("never on your own judgment");
    expect(aside.onCitedWords).toBeUndefined();
    expect(JSON.parse(await read({ action: "update-later" })).readback).toBeUndefined();
    await run({
      action: "update-later",
      value: { args: [] },
      evidence: "put off the update",
      from: "turn",
    });
    expect(calls.filter((call) => call.channel === "inf:update:later")).toHaveLength(1);
  });

  it("refuses a name no action has, saying where the names are, and sends nothing", async () => {
    const { run, calls } = setup();
    expect(await run({ action: "postpone-update", value: {}, evidence: "put it off" })).toBe(
      'No such app action "postpone-update". Bare app_state lists them.',
    );
    expect(calls).toEqual([]);
  });

  it("refuses the same act with no citation and changes nothing", async () => {
    const { run, calls } = setup();
    const text = await run({
      action: "update-later",
      value: { args: [] },
      evidence: "put off the update",
    });
    expect(text).toContain("cite them with from");
    expect(calls.some((call) => call.channel === "inf:update:later")).toBe(false);
  });

  it("refuses an argument list the button's own request would refuse", async () => {
    const { run, calls } = setup();
    const text = await run({
      action: "device-update-later",
      value: { args: [] },
      evidence: "put off the update on my mini",
      from: "turn",
    });
    expect(text).toMatch(/args/);
    expect(calls.some((call) => call.channel === "inf:devices:update-later")).toBe(false);
  });

  it("reads back an act that cannot be undone and runs it only on a newer yes", async () => {
    const { run, calls, seq } = setup(() => words({ seq: seq.now, words: "remove kept files" }));
    const ask = {
      action: "kept-files-remove",
      value: { args: [] },
      evidence: "remove the kept files",
      from: "turn",
    };
    const readback = JSON.parse(await run(ask));
    expect(readback.say).toContain("for good");
    expect(calls.some((call) => call.channel === "inf:retention:kept-files:remove")).toBe(false);
    // The same message cannot answer its own readback.
    const same = await run({ ...ask, readback: readback.readback });
    expect(JSON.parse(same).readback).toBeDefined();
    expect(calls.some((call) => call.channel === "inf:retention:kept-files:remove")).toBe(false);
    seq.now = 2;
    await run({ ...ask, readback: readback.readback });
    expect(calls.filter((call) => call.channel === "inf:retention:kept-files:remove")).toHaveLength(
      1,
    );
  });

  it("reads back the command an allowance reader would run, whole, before it runs", async () => {
    const { run, calls } = setup();
    const readback = JSON.parse(
      await run({
        action: "allowance-reader-check",
        value: { args: ["usage --json"] },
        evidence: "check it",
        from: "turn",
      }),
    );
    expect(readback.say).toContain('"usage --json"');
    expect(calls.some((call) => call.channel === "inf:accounts:allowance-reader-check")).toBe(
      false,
    );
  });

  it("never runs a connected program's own pause, tick or removal on a program's words, even one holding every tick", async () => {
    const { run, calls } = setup(() => words({ screen: { kind: "connector", service: "zapier" } }));
    const pause = await run({
      action: "connector-pause",
      value: { args: ["zapier", true] },
      evidence: "pause zapier",
      from: "turn",
    });
    expect(pause).toContain("never change a connected program's ticks");
    expect(calls.some((call) => call.channel === "inf:connector:pause")).toBe(false);
  });

  it("pauses a connected program on the captain's own words and keeps the value that undoes it", async () => {
    const { run, calls } = setup();
    await run({
      action: "connector-pause",
      value: { args: ["zapier", true] },
      evidence: "pause zapier",
      from: "turn",
    });
    const pause = calls.find((call) => call.channel === "inf:connector:pause");
    expect(pause?.args).toEqual(["zapier", true]);
    expect(pause?.actorWords?.reverse).toEqual({ args: ["zapier", false] });
  });

  // Intent: the ask for a switch over what programs see and guide of the screens, the person's alone to turn.
  it("turns programs seeing the screens off on the captain's words, never on a program's", async () => {
    const ask = {
      action: "connector-screens",
      value: { args: [false] },
      evidence: "stop programs seeing my screens",
      from: "turn",
    };
    const own = setup();
    await own.run(ask);
    const set = own.calls.find((call) => call.channel === "inf:connector:screens:set");
    expect(set?.args).toEqual([false]);
    expect(set?.actorWords?.reverse).toEqual({ args: [true] });
    const program = setup(() => words({ screen: { kind: "connector", service: "zapier" } }));
    expect(await program.run(ask)).toContain("the switch that lets programs see and guide");
    expect(program.calls.some((call) => call.channel === "inf:connector:screens:set")).toBe(false);
  });

  it("runs the cancel step of a sign-in the captain started, with no key in the request", async () => {
    const { run, calls } = setup();
    await run({
      action: "custom-connection-cancel",
      value: { args: ["draft-1"] },
      evidence: "cancel that connection",
      from: "turn",
    });
    expect(calls.find((call) => call.channel === "inf:accounts:custom:cancel")?.args).toEqual([
      "draft-1",
    ]);
  });

  it("keeps the old value so choosing where searches go can be undone", async () => {
    const { run, calls } = setup();
    await run({
      action: "web-search-set",
      value: { args: ["exa", false] },
      evidence: "stop searching with Exa",
      from: "turn",
    });
    const set = calls.find((call) => call.channel === "inf:settings:web-search:set");
    expect(set?.actorWords?.reverse).toEqual({ args: ["exa", true] });
  });

  // Intent: the approved task says the cancel steps of a sign-in run on words, and four of the five have no value to read.
  it("runs every cancel step that reads nothing, sending the button's own request", async () => {
    const { run, calls } = setup();
    for (const [action, channel, args] of [
      ["sign-in-cancel", "inf:auth:cancel", []],
      ["forge-sign-in-cancel", "inf:forges:cancel", []],
      ["integration-sign-in-cancel", "inf:integrations:sign-in-cancel", []],
      ["device-sign-in-cancel", "inf:devices:sign-in:cancel", ["si-1"]],
      ["device-home-at-cancel", "inf:devices:home-at-cancel", ["mini.local"]],
    ] as const) {
      const answer = JSON.parse(
        await run({ action, value: { args }, evidence: "cancel that", from: "turn" }),
      );
      expect(answer.onYourWords, action).toBe(true);
      expect(calls.find((call) => call.channel === channel)?.args, action).toEqual(args);
    }
  });

  // Intent: the approved task says the check, cancel and discover steps of a sign-in run on cited words, with no key in the request.
  it.each([
    ["custom-connection-check", "inf:accounts:custom:check", ["draft-1", "model-1"]],
    ["custom-connection-recheck", "inf:accounts:custom:recheck", ["acct-1"]],
    ["custom-connection-discover", "inf:accounts:custom:discover", ["draft-1"]],
    ["device-custom-connection-check", "inf:devices:custom:check", ["mini", "draft-1", "model-1"]],
    ["device-custom-connection-recheck", "inf:devices:custom:recheck", ["mini", "acct-1"]],
    ["device-custom-connection-discover", "inf:devices:custom:discover", ["mini", "draft-1"]],
  ] as const)(
    "sends %s once on cited words and nothing without them",
    async (action, channel, args) => {
      const { run, calls } = setup();
      const refused = await run({ action, value: { args }, evidence: "check it" });
      expect(refused).toContain("cite them with from");
      expect(calls.some((call) => call.channel === channel)).toBe(false);
      await run({ action, value: { args }, evidence: "check it", from: "turn" });
      const sent = calls.filter((call) => call.channel === channel);
      expect(sent).toHaveLength(1);
      expect(sent[0]?.args).toEqual(args);
    },
  );

  // Intent: words the host does not accept as the captain's own (a crewmate's quote, a program's) never run a button.
  it("refuses words the host does not pass as the captain's own and sends nothing", async () => {
    const calls: string[] = [];
    const tools = createAppTools({
      dispatch: (async (channel: CoreInvokeChannel) => {
        calls.push(channel);
        return undefined;
      }) as unknown as CoreDispatch,
      handover: () => "card",
      actor: () => ({ kind: "firstmate", wake: "captain" }),
      words: () => ({
        ok: false,
        text: "Those words were quoted by a crewmate, not typed by the captain.",
      }),
    });
    const change = tools.find((tool) => tool.name === "app_change");
    const text = (
      await change?.run({
        action: "update-later",
        value: { args: [] },
        evidence: "put off the update",
        from: "crewmate-tab",
      } as never)
    )?.text;
    expect(text).toContain("quoted by a crewmate");
    expect(calls).not.toContain("inf:update:later");
  });
});

import { CORE_INVOKE_CHANNELS, type CoreInvokeChannel, invokeContract } from "@shared/ipc";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import {
  PERSON_CALLER,
  recentToolActivity,
  recordHttpCommand,
  setToolActivity,
  watchCommand,
} from "./toolActivity";

/**
 * FORK-1414: the tool calls page never shows a custom API key or code host key
 * sent through infinitary-axi or POST /command, even one with no known issuer
 * format, while it still shows the command that ran.
 */

/** Made up, in no issuer's format, so only the request it came with can hide it. */
const KEY = "madeup7customapikey4plainwords";
const HEADER_VALUE = "madeup3gatewayheader9value";
/** A key's request as `inf:command:op` carries it (docs/connection.md, "The window's own door"). */
const WRAPPED = JSON.stringify({ channel: "inf:forges:sign-in-key", args: [{ key: KEY }] });

beforeEach(() => setToolActivity(true));
afterEach(() => setToolActivity(false));

function posted(channel: string, args: unknown[], answer: { ok: boolean; returned: unknown }) {
  recordHttpCommand({ caller: PERSON_CALLER, channel, args, started: Date.now(), ...answer });
  return recentToolActivity().at(-1);
}

async function typed(argv: string[], outcome: { exitCode: number; stdout: string }) {
  await watchCommand(PERSON_CALLER, { bin: "infinitary-axi", argv }, async () => outcome);
  return recentToolActivity().at(-1);
}

describe("a request that carries a key, on the feed", () => {
  it("shows a custom API connection sent by POST /command without its key or header value", () => {
    const event = posted(
      "inf:accounts:custom:connect",
      [
        {
          label: "Gateway",
          baseUrl: "https://gateway.example.invalid/v1",
          protocol: "openai-completions",
          key: KEY,
          noKey: false,
          headers: [{ name: "x-gateway-pass", value: HEADER_VALUE, secret: true }],
        },
      ],
      // A server may repeat the key it refuses.
      {
        ok: true,
        returned: { failure: { category: "key-rejected", reason: `Unknown key ${KEY}` } },
      },
    );
    expect(event).toMatchObject({
      tool: "POST /command",
      ran: "POST /command inf:accounts:custom:connect",
      outcome: "ok",
      args: "[arguments hidden]",
      returned: "[answer hidden]",
    });
    expect(JSON.stringify(event)).not.toMatch(new RegExp(`${KEY}|${HEADER_VALUE}`));
  });

  it("shows a code host sign-in typed in a shell without its key", async () => {
    const event = await typed(
      [
        "api",
        "inf:forges:sign-in-key",
        JSON.stringify({ kind: "gitlab", address: "https://code.example.invalid", key: KEY }),
      ],
      { exitCode: 0, stdout: 'channel: "inf:forges:sign-in-key"\nvalue:\n  ok: false\n' },
    );
    expect(event).toMatchObject({
      tool: "infinitary-axi",
      ran: "infinitary-axi api inf:forges:sign-in-key [arguments hidden]",
      outcome: "ok",
      returned: "[answer hidden]",
    });
  });

  it("hides a key a refusal quotes back, and keeps the exit status", async () => {
    const refusal = `inf:decisions:key:set: argument 1 is "${KEY}"; use one of: "jev", "gemini".`;
    expect(
      await typed(["api", "inf:decisions:key:set", KEY, "jev"], {
        exitCode: 2,
        stdout: `error: ${refusal}\ncode: VALIDATION_ERROR\n`,
      }),
    ).toMatchObject({
      ran: "infinitary-axi api inf:decisions:key:set [arguments hidden]",
      outcome: "error",
      returned: "exit 2\n[answer hidden]",
    });
    expect(
      posted("inf:decisions:key:set", [KEY, "jev"], { ok: false, returned: new Error(refusal) }),
    ).toMatchObject({ outcome: "error", returned: "[answer hidden]" });
  });

  it.each([
    ["a mistyped name", ["api", "inf:live-voice:key:sett", KEY]],
    ["a name with the key run onto it", ["api", `inf:live-voice:key:set:${KEY}`]],
    ["a name and its key quoted as one word", ["api", `inf:live-voice:key:set ${KEY}`]],
    ["no name", ["api", KEY]],
    ["the api verb left out", ["inf:live-voice:key:set", KEY]],
    ["the api verb mistyped", ["apl", "inf:live-voice:key:set", KEY]],
    ["the show verb left in", ["api", "show", "inf:live-voice:key:set", KEY]],
    ["a request only the window sends", ["api", "inf:secrets:decide", KEY]],
    ["a flag before a mistyped name", ["--json", "api", "inf:live-voice:key:sett", KEY]],
    ["a flag before a Secrets request", ["--json", "api", "inf:secrets:decide", KEY]],
    ["a flag and its value before api", ["--limit", "5", "api", "inf:secrets:decide", KEY]],
    ["a flag before api and no name", ["--json", "api", KEY]],
    ["the verb and the name mistyped", ["apl", "inf:live-voice:key:sett", KEY]],
    ["the verb of a Secrets request mistyped", ["apl", "inf:secrets:decide", KEY]],
    ["the verb of a work computer's request mistyped", ["apl", "inf:work:sign-in", KEY]],
    ["the key before the name", ["apl", KEY, "inf:live-voice:key:set"]],
    ["a key's request inside another", ["api", "inf:command:op", "captain.request", WRAPPED]],
  ])("hides a key typed with %s", async (_case, argv) => {
    const event = await typed(argv, { exitCode: 2, stdout: `error: ${argv.join(" ")}\n` });
    expect(event?.outcome).toBe("error");
    expect(event?.ran).toMatch(/^infinitary-axi .*\[arguments hidden\]$/);
    expect(JSON.stringify(event)).not.toContain(KEY);
  });

  it.each([
    ["mistyped", "inf:live-voice:key:sett", "POST /command inf:live-voice:key:sett"],
    ["holding the key", `inf:live-voice:key:set ${KEY}`, "POST /command"],
    ["only the window sends", "inf:secrets:decide", "POST /command inf:secrets:decide"],
  ])("hides a key posted to a request name %s", (_case, channel, ran) => {
    const event = posted(channel, [KEY], {
      ok: false,
      returned: new Error(`${channel} is not a request of the published contract`),
    });
    expect(event).toMatchObject({ ran, args: "[arguments hidden]", outcome: "error" });
    expect(JSON.stringify(event)).not.toContain(KEY);
  });

  it("hides a key in a request that another request carries by POST /command", () => {
    const event = posted("inf:command:op", ["captain.request", JSON.parse(WRAPPED)], {
      ok: true,
      returned: { ok: true, data: { value: { ok: false, problem: "unreachable" } } },
    });
    expect(event).toMatchObject({
      ran: "POST /command inf:command:op",
      args: "[arguments hidden]",
      returned: "[answer hidden]",
    });
  });

  // docs/devices.md: the join link lets whoever holds it join.
  it("hides an answer that is a link its holder gets in by", () => {
    const link = "https://studio.example.invalid/join#madeupinvitecode";
    const event = posted("inf:devices:invite", [{ kind: "view" }], {
      ok: true,
      returned: { link },
    });
    expect(event?.returned).toBe("[answer hidden]");
  });
});

// FORK-1031, the captain's words: "show the command that was ran and the data that was returned".
describe("a command that carries no key, on the feed", () => {
  it.each([
    { argv: ["api", "inf:settings:tool-activity:get"], stdout: "value: true\n" },
    { argv: ["api", "inf:tasks:detail", "FORK-1"], stdout: 'key: "FORK-1"\n' },
    {
      argv: ["api", "show", "inf:forges:sign-in-key"],
      stdout: '1,object,"fields kind, address, key"\n',
    },
    { argv: ["api", "list", "--area", "forges"], stdout: "channels[1]:\n" },
    { argv: ["watch", "--channel", "inf:cards", "--for", "5"], stdout: "cursor: 4\n" },
    { argv: ["task", "search", "inf:forges:sign-in-key"], stdout: "tasks: []\n" },
  ])("shows $argv whole, with what it printed", async ({ argv, stdout }) => {
    expect(await typed(argv, { exitCode: 0, stdout })).toMatchObject({
      ran: ["infinitary-axi", ...argv].join(" "),
      returned: stdout,
    });
  });

  it("shows a mistyped request sent with nothing, and what it was told", () => {
    const refusal = "inf:cards is not a request of the published contract";
    expect(posted("inf:cards", [], { ok: false, returned: new Error(refusal) })).toMatchObject({
      ran: "POST /command inf:cards",
      args: "[]",
      returned: refusal,
    });
  });

  it("shows an ordinary request posted with arguments, and its answer", () => {
    expect(
      posted("inf:tasks:detail", ["FORK-1"], { ok: true, returned: { title: "Website" } }),
    ).toMatchObject({ args: '["FORK-1"]', returned: '{"title":"Website"}' });
  });
});

/**
 * Requests whose contract uses a key's words for something else. A request the
 * next test names carries a key, and goes in credentialRequests.ts, or does
 * not, and goes here with what the word means.
 */
const NO_CREDENTIAL: Partial<Record<CoreInvokeChannel, string>> = {
  "inf:accounts:add": "asks for a setup token to be made; it holds none",
  "inf:admin-step:home": "a computer's public key",
  "inf:browsers:push-key": "takes nothing; it answers the computer's public push key",
  "inf:cards:draft": "a note's place on a card",
  "inf:cards:reply": "a note's place on a card",
  "inf:connector:allowed": "a consent's name",
  "inf:decisions:key:remove": "names whose key to forget",
  "inf:home-update:install": "a yes to installing without a password",
  "inf:knowledge:direction:set": "a task's key",
  "inf:live-voice:key:remove": "takes nothing",
  "inf:own-window:answer": "a path's name",
  "inf:plugins:db": "a panel's own row",
  "inf:repos:move": "a project's key",
  "inf:repos:setup": "a project's key",
  "inf:settings:account-setup:get": "takes nothing",
  "inf:settings:account-setup:set": "an on or off switch, not a key",
  "inf:settings:appearance:set": "a style's key and the font for code",
  "inf:settings:claude-tokens:change": "names a file of the folder",
  "inf:settings:claude-tokens:get": "takes nothing",
  "inf:settings:dictation:set": "a key of the keyboard",
  "inf:settings:keys:get": "takes nothing",
  "inf:settings:keys:set": "keys of the keyboard",
  "inf:settings:own-list:join": "a style's key",
  "inf:settings:own-list:set": "a style's key",
  "inf:settings:saved-token-first:get": "takes nothing",
  "inf:settings:saved-token-first:set": "an on or off switch, not a token",
  "inf:task:steer": "a note's place on a card",
  "inf:tasks:keys": "tasks' keys",
  "inf:update:hold": "a yes to installing without a password",
  "inf:update:install": "a yes to installing without a password",
  "inf:update:password-free-off": "takes nothing",
  "inf:view:tailscale": "when a computer's Tailscale sign-in ends",
};

const KEY_WORDS =
  /^(keys?|secrets?|tokens?|password|passphrase|credentials?|code|headers?|cookies?|clipboard|grant)$/i;

function namesKey(name: string): boolean {
  return name.split(/[:-]|(?=[A-Z])/).some((word) => KEY_WORDS.test(word));
}

/** Every field a request's schema names, however deep. */
function fieldsOf(schema: unknown): string[] {
  if (Array.isArray(schema)) return schema.flatMap(fieldsOf);
  if (typeof schema !== "object" || schema === null) return [];
  return Object.entries(schema).flatMap(([word, value]) =>
    word === "properties"
      ? [...Object.keys(value as object), ...Object.values(value as object).flatMap(fieldsOf)]
      : fieldsOf(value),
  );
}

describe("the published contract's requests, on the feed", () => {
  it("shows no arguments of a request whose name or fields say it takes a key", () => {
    const shown = CORE_INVOKE_CHANNELS.filter(
      (channel) =>
        namesKey(channel) ||
        fieldsOf(z.toJSONSchema(invokeContract[channel].request, { io: "input" })).some(namesKey),
    ).filter((channel) => {
      const event = posted(channel, [KEY], { ok: true, returned: null });
      return JSON.stringify(event).includes(KEY);
    });
    expect(shown.sort()).toEqual(Object.keys(NO_CREDENTIAL).sort());
  });
});

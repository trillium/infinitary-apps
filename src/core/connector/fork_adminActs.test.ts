import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ACTION_NAMES } from "@shared/actions";
import type { Card } from "@shared/cards";
import { CONNECTOR_ABILITIES, CONSENT_KINDS } from "@shared/connector";
import type { HostAct } from "@shared/fork_hostActs";
import { MOVE_WORDS } from "@shared/fork_screenMoves";
import { afterEach, describe, expect, it, vi } from "vitest";
import { clickOnlyForVoice } from "../orchestrator/voiceClickOnly";
import { Connector } from "./connector";
import { ADMIN_ACT_NAMES, ADMIN_ACTS } from "./fork_adminActs";
import { WAITING_ASKS_PER_PROGRAM } from "./fork_adminAsks";
import { adminRefusal } from "./fork_adminControls";
import { windowOnlyReason } from "./grants";

/**
 * The settings the first mate's catalog leaves to the captain's own click,
 * run by a program the captain gave admin controls: at once where no consent
 * is needed, and otherwise only on the captain's own press of the app's card.
 */

const dirs: string[] = [];
const connectors: Connector[] = [];
afterEach(async () => {
  await Promise.all(connectors.splice(0).map((one) => one.adminAsks.settled()));
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

type Sent = { channel: string; args: unknown[]; actor: unknown };
type Raised = Pick<Card, "id" | "title" | "body" | "actions">;

const VOICE = { on: false, address: "", filter: "service", filtered: true };
const WEB_VIEW = {
  on: true,
  saved: true,
  fromLaunch: false,
  reach: "watch",
  savedReach: "watch",
  beside: false,
  addresses: ["100.64.0.1:8300"],
  links: ["https://100.64.0.1:8300/?token=run-token"],
  phoneLink: "https://100.64.0.1:8300/?token=run-token",
  problem: null,
  keyless: true,
};
const SECRETS = {
  entries: [{ ref: "stripe-key", label: "Stripe key" }],
  uses: [{ request: "use-1", state: "waiting", reason: "deploy" }],
  rules: [{ id: "rule-1", effect: "allow", secret: "stripe-key" }],
  allowances: [{ id: "allowance-1" }],
  alwaysAllowed: [],
};
const KEYMAP = { version: 2, preset: "vscode", keys: {}, kept: {} };

function given(
  options: {
    services?: Record<string, Record<string, unknown>>;
    answers?: Record<string, (args: unknown[]) => unknown>;
    hostAct?: (host: HostAct, device?: { deviceId: string; name: string }) => unknown;
    dir?: string;
  } = {},
) {
  const dir = options.dir ?? mkdtempSync(join(tmpdir(), "infinitary-admin-acts-"));
  if (!options.dir) {
    dirs.push(dir);
    const service = (name: string, more: Record<string, unknown>) => ({
      name,
      state: "connected",
      abilities: [...CONNECTOR_ABILITIES],
      grants: [...CONSENT_KINDS],
      asked: { abilities: [], grants: [] },
      picks: [],
      channels: {},
      ...more,
    });
    mkdirSync(join(dir, "connector"), { recursive: true });
    const services = options.services ?? { admin: { adminControls: true }, plain: {} };
    writeFileSync(
      join(dir, "connector", "connector.json"),
      JSON.stringify({
        version: 1,
        services: Object.entries(services).map(([name, more]) => service(name, more)),
      }),
    );
  }
  const sent: Sent[] = [];
  const raised: Raised[] = [];
  const withdrawn: string[] = [];
  const activity: unknown[] = [];
  const opened: unknown[] = [];
  const hosted: { host: HostAct; device?: { deviceId: string; name: string } }[] = [];
  const projects: { action: string; value: unknown; actor: unknown }[] = [];
  const gives: unknown[] = [];
  const connector = new Connector({
    dataDir: dir,
    host: {
      note: () => ({}),
      holds: () => new Map(),
      home: () => ({ name: "Studio", ownName: "studio" }),
    },
    raiseCard: (card) => raised.push(card),
    withdrawCard: (id) => withdrawn.push(id),
    activity: (line) => activity.push(line),
    style: () => "body{color:black}",
  });
  connectors.push(connector);
  const answers: Record<string, (args: unknown[]) => unknown> = {
    "inf:voice-service:get": () => VOICE,
    "inf:voice-service:set": ([next]) => ({ ...(next as object), filtered: true }),
    "inf:run-web-view:state": () => WEB_VIEW,
    "inf:run-web-view:set": ([on]) => ({ ...WEB_VIEW, on }),
    "inf:secrets:view": () => SECRETS,
    "inf:connector:moves:get": () => ({ on: false }),
    "inf:settings:appearance:get": () => ({ language: "en" }),
    "inf:card-links:preview": () => ({ digest: "digest-1" }),
    "inf:card-links:create": () => ({ ok: true, link: { id: "link-1" } }),
    "inf:devices:list": () => [
      { id: "device-macbook", name: "MacBook", abilities: ["control"], system: "darwin" },
    ],
    ...options.answers,
  };
  connector.bind(async (channel, args, _window, actor) => {
    sent.push({ channel, args, actor });
    return answers[channel]?.(args);
  });
  connector.opensThrough(async (effect) => {
    opened.push(effect);
    return { ran: true, message: "ran" };
  });
  connector.adminThrough({
    hostAct: async (host, device) => {
      hosted.push({ host, ...(device ? { device } : {}) });
      const value = options.hostAct?.(host, device);
      return {
        ran: true,
        message: "ran",
        ...(value === undefined ? {} : { value: value as never }),
      };
    },
    changeProject: async (action, value, actor) => {
      projects.push({ action, value, actor });
      return { text: JSON.stringify({ action }) };
    },
    give: {
      give: async (input) => {
        gives.push(input);
        return { give: input.id, state: "waiting" } as never;
      },
      cancelGive: async () => true,
    },
  });
  const call = (name: string, input: Record<string, unknown>, service = "admin") =>
    connector.tools.call(service, name, input) as Promise<Record<string, unknown>>;
  const change = (action: string, value: Record<string, unknown>, service = "admin") =>
    call("app_change", { action, value, words: `please do ${action}` }, service);
  /** The changes sent, less the reads a tool makes on its way. */
  const changes = () => sent.filter((one) => !/:(get|state|view|list|preview)$/.test(one.channel));
  return {
    dir,
    connector,
    sent,
    raised,
    withdrawn,
    activity,
    opened,
    hosted,
    projects,
    gives,
    call,
    change,
    changes,
  };
}

/** Waits for the ask's change, which runs after the press answers. */
function settled(read: () => Promise<Record<string, unknown>>) {
  return vi.waitFor(async () => {
    const ask = await read();
    expect(["running", "waiting"]).not.toContain(ask.state);
    return ask;
  });
}

/** The argument a raised card's button sends: 0 is Allow, 1 is Not now. */
function pressArg(raised: Raised[], button: 0 | 1): string {
  const effect = raised[0]?.actions?.[button]?.effect;
  if (effect?.kind !== "host" || effect.arg === undefined) throw new Error("no such button");
  return effect.arg;
}

/** One valid call for every item of the audit's list, and what it must come to. */
const AUDIT: {
  item: string;
  action: string;
  value: Record<string, unknown>;
  comes: "asks" | "sends" | "hosts" | "opens" | "project" | "confirms";
  channel?: string;
}[] = [
  {
    item: "1 voice service",
    action: "voice-service",
    value: { on: true, address: "wss://v.example" },
    comes: "asks",
  },
  {
    item: "2 live voice model",
    action: "live-voice-model",
    value: { source: "gemini", model: "gemini-live" },
    comes: "asks",
  },
  {
    item: "3 persistent reasoning",
    action: "persistent-reasoning",
    value: { key: "anthropic/claude", slot: "premium" },
    comes: "sends",
    channel: "inf:models:reasoning:persistent:set",
  },
  { item: "4 keyboard shortcuts", action: "keys", value: { keymap: KEYMAP }, comes: "hosts" },
  {
    item: "4 overlay key",
    action: "overlay-key",
    value: { on: true, key: { key: "k", meta: true } },
    comes: "hosts",
  },
  { item: "5 private details", action: "private-details", value: { shown: true }, comes: "asks" },
  {
    item: "6 runbook change",
    action: "runbook-apply",
    value: { id: "book", commit: "abc123" },
    comes: "asks",
  },
  {
    item: "6 panel change",
    action: "project-panel-apply",
    value: { id: "panel", commit: "abc123" },
    comes: "asks",
  },
  {
    item: "6 panel on",
    action: "project-panel-set",
    value: { id: "panel", on: true },
    comes: "asks",
  },
  { item: "6 panel asks more", action: "panel-allow", value: { id: "panel" }, comes: "asks" },
  {
    item: "7 decision egress",
    action: "decision-egress",
    value: { provider: "openrouter", enabled: true },
    comes: "asks",
  },
  {
    item: "7 decision use",
    action: "decision-use-on",
    value: { use: "card-reader" },
    comes: "asks",
  },
  {
    item: "8 secret rules",
    action: "secret-rule-remove",
    value: { rule: "rule-1" },
    comes: "asks",
  },
  {
    item: "8 always on",
    action: "secret-always",
    value: { ref: "stripe-key", on: true },
    comes: "asks",
  },
  {
    item: "8 cancel a use",
    action: "secret-cancel-use",
    value: { request: "use-1" },
    comes: "asks",
  },
  {
    item: "8 end an allowance",
    action: "secret-end-allowance",
    value: { id: "allowance-1" },
    comes: "asks",
  },
  { item: "8 forget", action: "secret-forget", value: { ref: "stripe-key" }, comes: "asks" },
  { item: "9 share a card", action: "card-link-create", value: { card: "card-1" }, comes: "asks" },
  {
    item: "9 update a link",
    action: "card-link-update",
    value: { link: "link-1", card: "card-1" },
    comes: "asks",
  },
  { item: "9 end a link", action: "card-link-end", value: { link: "link-1" }, comes: "asks" },
  {
    item: "9 show decision",
    action: "card-link-show-decision",
    value: { link: "link-1", on: true },
    comes: "asks",
  },
  {
    item: "9 remove a note",
    action: "card-link-note-remove",
    value: { card: "card-1", note: "note-1" },
    comes: "asks",
  },
  {
    item: "10 remove a sign-in",
    action: "website-sign-in-remove",
    value: { site: "example.com" },
    comes: "asks",
  },
  {
    item: "10 remove all sign-ins",
    action: "website-sign-ins-remove-all",
    value: {},
    comes: "asks",
  },
  {
    item: "11 pause a program",
    action: "connector-pause",
    value: { args: ["plain", true] },
    comes: "asks",
  },
  {
    item: "11 remove a program",
    action: "connector-remove",
    value: { args: ["plain"] },
    comes: "asks",
  },
  { item: "11 zoom", action: "connector-zoom", value: { args: [false] }, comes: "asks" },
  { item: "11 moves", action: "connector-moves", value: { args: [true] }, comes: "asks" },
  { item: "11 batch", action: "connector-batch", value: { args: [false] }, comes: "asks" },
  { item: "11 usage", action: "connector-usage", value: { args: [false] }, comes: "asks" },
  {
    item: "11 account setup",
    action: "connector-accounts",
    value: { args: [false] },
    comes: "asks",
  },
  {
    item: "11 answer link",
    action: "connector-answer-link",
    value: { args: ["plain", "remove"] },
    comes: "asks",
  },
  {
    item: "11 words act like clicks",
    action: "words-act-like-clicks",
    value: { enabled: false },
    comes: "asks",
  },
  { item: "12 web view", action: "web-view", value: { on: false }, comes: "asks" },
  {
    item: "13 install a tool",
    action: "install-client",
    value: { client: "claude" },
    comes: "asks",
  },
  { item: "14 quit", action: "app-quit", value: {}, comes: "asks" },
  { item: "14 stop the command", action: "command-stop", value: {}, comes: "asks" },
  { item: "14 restart the command", action: "command-restart", value: {}, comes: "asks" },
  { item: "14 leave a first mate", action: "first-mate-leave", value: {}, comes: "asks" },
  {
    item: "14 switch first mate",
    action: "first-mate-show",
    value: { id: "home-2" },
    comes: "asks",
  },
  {
    item: "14 sign a computer out",
    action: "device-sign-out",
    value: { deviceId: "device-1", accountId: "account-1" },
    comes: "asks",
  },
  {
    item: "14 Tailscale sign-out",
    action: "tailscale-logout",
    value: { args: [] },
    comes: "confirms",
  },
  { item: "15 secrets page", action: "secrets-page", value: { page: "history" }, comes: "opens" },
  { item: "16 a key's field", action: "integration-key", value: {}, comes: "opens" },
  {
    item: "17 project settings",
    action: "project-settings",
    value: { repoId: "repo-1", changes: { rigor: "standard" } },
    comes: "project",
  },
  {
    item: "17 where a project runs",
    action: "project-runs-on",
    value: { repoId: "repo-1", deviceId: null },
    comes: "project",
  },
  {
    item: "17 remove a panel",
    action: "remove-panel",
    value: { kind: "panel", id: "panel-1" },
    comes: "asks",
  },
];

describe("the settings outside the catalog, for an admin program", () => {
  it("names no act the catalog already has", () => {
    expect(ADMIN_ACT_NAMES.filter((name) => (ACTION_NAMES as string[]).includes(name))).toEqual([]);
  });

  it.each(AUDIT)("reaches $item ($action) without a refusal", async (row) => {
    const acts = given({
      hostAct: (host) =>
        host.act === "overlay.set"
          ? { overlay: host.args[0], refused: null }
          : { saved: host.args[0] },
    });
    const areas = (await acts.call("app_state", {})).areas as Record<string, string[]>;
    expect(Object.values(areas).flat(), "app_state lists it").toContain(row.action);
    const answer = await acts.change(row.action, row.value);
    if (row.comes === "asks") {
      expect(answer).toMatchObject({ asked: true, state: "waiting" });
      expect(acts.raised).toHaveLength(1);
      expect(acts.changes(), "nothing is sent before the captain's press").toEqual([]);
      expect(acts.hosted).toEqual([]);
    } else if (row.comes === "sends") {
      expect(answer).toMatchObject({ changed: true });
      expect(acts.changes().map((one) => one.channel)).toEqual([row.channel]);
      expect(acts.raised).toEqual([]);
    } else if (row.comes === "hosts") {
      expect(answer).toMatchObject({ changed: true });
      expect(acts.hosted).toHaveLength(1);
      expect(acts.raised).toEqual([]);
    } else if (row.comes === "opens") {
      expect(answer).toMatchObject({ opened: true });
      expect(acts.opened).toHaveLength(1);
      expect(acts.changes()).toEqual([]);
    } else if (row.comes === "project") {
      expect(answer).toMatchObject({ changed: true });
      expect(acts.projects).toMatchObject([
        { action: row.action, actor: { kind: "firstmate", projectWords: true } },
      ]);
    } else {
      expect(answer.confirm, "a destructive catalog act reads back first").toBeTruthy();
      expect(acts.changes()).toEqual([]);
    }
  });

  it("serves none of it to a program without admin controls", async () => {
    const acts = given();
    await expect(acts.change("voice-service", { on: true }, "plain")).rejects.toThrow(
      /not allowed/,
    );
    await expect(
      acts.call("give_secret", { id: "one", words: "use my key" }, "plain"),
    ).rejects.toThrow(/not allowed/);
    expect(acts.sent).toEqual([]);
    expect(acts.raised).toEqual([]);
  });

  it("refuses a program that lacks the app consent", async () => {
    const acts = given({
      services: { admin: { adminControls: true, grants: ["danger"] } },
    });
    await expect(acts.change("persistent-reasoning", { key: "a/b", slot: "low" })).rejects.toThrow(
      /lacks the app consent/,
    );
    expect(acts.changes()).toEqual([]);
  });

  it("refuses a value the act does not take, with nothing asked", async () => {
    const acts = given();
    await expect(acts.change("voice-service", {})).rejects.toThrow(/Give at least one field/);
    await expect(acts.change("voice-service", { on: "yes" })).rejects.toThrow(
      /Nothing was changed/,
    );
    await expect(
      acts.change("voice-service", { on: true, address: "http://voice.example" }),
    ).rejects.toThrow(/address must start with wss:\/\//);
    await expect(acts.change("web-view", { link: "x" })).rejects.toThrow(/Nothing was changed/);
    expect(acts.raised).toEqual([]);
    expect(acts.changes()).toEqual([]);
  });
});

describe("the captain's consent to an admin program's change", () => {
  it("changes nothing until the captain's own press, then runs the change they read", async () => {
    const acts = given();
    const asked = await acts.change("voice-service", { on: true, address: "wss://voice.example" });
    expect(acts.changes()).toEqual([]);
    const [card] = acts.raised;
    expect(card?.title).toContain("admin");
    expect(card?.title).toContain("Calls use my own voice service");
    expect(card?.body).toContain("address: wss://voice.example");
    expect(card?.body).toContain("please do voice-service");
    expect(card?.actions.map((action) => action.label)).toEqual(["Allow", "Not now"]);

    const allow = card?.actions[0]?.effect as { op: string; arg: string };
    acts.connector.allow(allow.arg);
    const done = await settled(() => acts.call("app_state", { ask: asked.ask }));
    expect(done).toMatchObject({ state: "done", changed: true });
    expect(acts.changes()).toMatchObject([
      {
        channel: "inf:voice-service:set",
        args: [{ on: true, address: "wss://voice.example", filter: "service" }],
        // Run as the captain's own, since the press was theirs.
        actor: undefined,
      },
    ]);
    expect(acts.activity).toMatchObject([{ m: "forkAdminAskAllowed" }]);

    // A second press of the same card finds nothing waiting.
    acts.connector.allow(allow.arg);
    await settled(() => acts.call("app_state", { ask: asked.ask }));
    expect(acts.changes()).toHaveLength(1);
  });

  it("changes nothing on Not now, and tells the program", async () => {
    const acts = given();
    const asked = await acts.change("web-view", { on: false });
    const decline = pressArg(acts.raised, 1);
    acts.connector.decline(decline);
    expect(await acts.call("app_state", { ask: asked.ask })).toMatchObject({
      state: "declined",
      why: expect.stringContaining("Not now"),
    });
    acts.connector.allow(decline);
    expect(acts.changes()).toEqual([]);
  });

  it("is a card no program and no call's voice presses", async () => {
    const acts = given();
    await acts.change("app-quit", {});
    for (const action of acts.raised[0]?.actions ?? []) {
      expect(windowOnlyReason(action), action.label).toBe("setting");
      expect(clickOnlyForVoice(action, []), action.label).toBe(true);
    }
    // The connect card's own buttons, which share the operations, stay a program's to press on its grant.
    expect(
      windowOnlyReason({ effect: { kind: "host", op: "connector-allow", arg: "press:admin" } }),
    ).toBeUndefined();
  });

  it("asks once for the same change, and holds a program to a few waiting cards", async () => {
    const acts = given();
    const first = await acts.change("web-view", { on: false });
    const again = await acts.change("web-view", { on: false });
    expect(again.ask).toBe(first.ask);
    expect(acts.raised).toHaveLength(1);
    for (let n = 1; n < WAITING_ASKS_PER_PROGRAM; n += 1)
      await acts.change("card-link-end", { link: `link-${n}` });
    await expect(acts.change("card-link-end", { link: "one-more" })).rejects.toThrow(
      /wait for those cards/,
    );
    expect(acts.raised).toHaveLength(WAITING_ASKS_PER_PROGRAM);
  });

  it("answers a card pressed after a restart", async () => {
    const before = given();
    const asked = await before.change("website-sign-in-remove", { site: "example.com" });
    const arg = pressArg(before.raised, 0);
    const after = given({
      dir: before.dir,
      answers: { "inf:browser:sign-ins:remove": () => ({ ok: true }) },
    });
    after.connector.allow(arg);
    const done = await settled(() => after.call("app_state", { ask: asked.ask }));
    expect(done).toMatchObject({ state: "done" });
    expect(after.changes()).toMatchObject([
      { channel: "inf:browser:sign-ins:remove", args: ["example.com"] },
    ]);
  });

  it("keeps a refusal from the setting's own request, and says it", async () => {
    const acts = given({
      answers: { "inf:browser:sign-ins:remove": () => ({ ok: false, text: "No such sign-in." }) },
    });
    const asked = await acts.change("website-sign-in-remove", { site: "nowhere.example" });
    acts.connector.allow(pressArg(acts.raised, 0));
    expect(await settled(() => acts.call("app_state", { ask: asked.ask }))).toMatchObject({
      state: "failed",
      why: "No such sign-in.",
    });
    expect(acts.activity).toMatchObject([{ m: "forkAdminAskFailed" }]);
  });

  it("runs a line about programs only as the captain's own, and never past the line's own refusal", async () => {
    const acts = given();
    await expect(acts.change("connector-answer-link", { args: ["plain", "make"] })).rejects.toThrow(
      /Nothing was changed/,
    );
    expect(acts.raised).toEqual([]);

    const asked = await acts.change("connector-pause", { args: ["plain", true] });
    expect(acts.raised[0]?.body).toContain("connector-pause");
    acts.connector.allow(pressArg(acts.raised, 0));
    await settled(() => acts.call("app_state", { ask: asked.ask }));
    expect(acts.changes()).toMatchObject([
      { channel: "inf:connector:pause", args: ["plain", true], actor: undefined },
    ]);
  });

  it("withdraws a removed program's waiting cards", async () => {
    const acts = given();
    const asked = await acts.change("web-view", { on: false });
    acts.connector.remove("admin");
    await acts.connector.adminAsks.settled();
    expect(acts.withdrawn).toContain(`card-connector-admin-${asked.ask}`);
  });
});

describe("what an admin program is never handed", () => {
  it("answers the web view without the links that hold the run's token", async () => {
    const acts = given();
    const state = await acts.call("app_state", { action: "web-view" });
    expect(JSON.stringify(state)).not.toContain("run-token");
    const asked = await acts.change("web-view", { on: false });
    acts.connector.allow(pressArg(acts.raised, 0));
    const done = await settled(() => acts.call("app_state", { ask: asked.ask }));
    expect(done).toMatchObject({ state: "done", answer: { on: false } });
    expect(JSON.stringify(done)).not.toContain("run-token");
  });

  it("spends a Secrets question's pass itself and answers no pass", async () => {
    const question = {
      about: { kind: "forget", ref: "stripe-key" },
      confirm: { label: "Forget", pass: "one-time-pass" },
      keep: { label: "Keep", pass: "keep-pass" },
    };
    const acts = given({
      answers: {
        "inf:secrets:action": ([input]) =>
          (input as { kind: string }).kind === "forget"
            ? { ...SECRETS, question }
            : { ...SECRETS, entries: [], question: null },
      },
    });
    const asked = await acts.change("secret-forget", { ref: "stripe-key" });
    acts.connector.allow(pressArg(acts.raised, 0));
    const done = await settled(() => acts.call("app_state", { ask: asked.ask }));
    expect(done).toMatchObject({ state: "done", answer: { secrets: [] } });
    expect(acts.changes().map((one) => one.args[0])).toEqual([
      { kind: "forget", ref: "stripe-key" },
      { kind: "answer", pass: "one-time-pass" },
    ]);
    expect(JSON.stringify(done)).not.toContain("pass");
    expect(readFileSync(join(acts.dir, "connector", "admin-asks.json"), "utf8")).not.toContain(
      "one-time-pass",
    );
  });

  it("hands a kept secret over by its reference alone", async () => {
    const acts = given();
    const answer = await acts.call("give_secret", {
      id: "search",
      reason: "Web search needs its key",
      secret: "brave-key",
      place: "web-search",
      name: "brave",
      words: "use my Brave key for web search",
    });
    expect(answer).toEqual({ give: "search", state: "waiting" });
    expect(acts.gives).toEqual([
      {
        id: "admin.search",
        reason: "Web search needs its key",
        secret: "brave-key",
        to: { place: "web-search", name: "brave" },
      },
    ]);
    // The tool's own shape has no field for a value.
    await expect(
      acts.call("give_secret", {
        id: "search",
        secret: "brave-key",
        place: "web-search",
        value: "sk-live-123",
        words: "use my key",
      }),
    ).rejects.toThrow();
    expect(acts.gives).toHaveLength(1);
  });
});

describe("acts of a window's own program", () => {
  it("saves keys through the window, on the first mate's computer or a named one", async () => {
    const acts = given({
      hostAct: (host) => (host.act === "keys.save" ? { saved: KEYMAP } : null),
    });
    expect(await acts.change("keys", { keymap: KEYMAP })).toMatchObject({
      changed: true,
      answer: { saved: KEYMAP },
    });
    await acts.change("keys", { keymap: KEYMAP, computer: "macbook" });
    expect(acts.hosted).toEqual([
      { host: { act: "keys.save", args: [KEYMAP] } },
      {
        host: { act: "keys.save", args: [KEYMAP] },
        device: { deviceId: "device-macbook", name: "MacBook" },
      },
    ]);
    expect(acts.activity).toMatchObject([{ m: "forkAdminChanged" }, { m: "forkAdminChanged" }]);
  });

  it("says the window's own refusal, and names a computer it does not know", async () => {
    const acts = given({
      hostAct: () => {
        throw new Error("⌘K is already Go to a card.");
      },
    });
    await expect(acts.change("keys", { keymap: KEYMAP })).rejects.toThrow(
      "Nothing was changed. ⌘K is already Go to a card.",
    );
    await expect(acts.change("keys", { keymap: KEYMAP, computer: "nowhere" })).rejects.toThrow(
      /No computer is named nowhere/,
    );
  });

  it("refuses an overlay key the computer's keyboard will not take", async () => {
    const acts = given({ hostAct: () => ({ overlay: {}, refused: "taken" }) });
    await expect(
      acts.change("overlay-key", { on: true, key: { key: "k", meta: true } }),
    ).rejects.toThrow(/refused \(taken\)/);
  });
});

describe("what stays a card's own button", () => {
  it("points a card's buttons at choose and keeps recovery with the person", () => {
    for (const name of ["card-press", "card-close", "ask-first-merge", "plugin-consent"] as const)
      expect(adminRefusal(name), name).toMatch(/choose/);
    expect(adminRefusal("recovery")).toMatch(/person at the computer/);
  });

  // Source: FORK-1875 review: a program's move is stamped by its own name, never the first mate's.
  it("keeps the first mate's screen moves from a program, which has show and scroll", () => {
    for (const name of ["screen-show", "screen-scroll"] as const)
      expect(adminRefusal(name), name).toBe(MOVE_WORDS.useTools);
  });

  it("lists every act with what it does and the value it takes", async () => {
    const acts = given();
    for (const name of ADMIN_ACT_NAMES) {
      const state = await acts.call("app_state", { action: name });
      expect(state.does, name).toBe(ADMIN_ACTS[name].does);
      expect(state.consent, name).toBe(ADMIN_ACTS[name].consent);
      expect(state.value, name).toMatchObject({ type: "object" });
    }
  });
});

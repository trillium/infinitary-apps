import { rmSync } from "node:fs";
import {
  type WholeSetting,
  type WholeSettings,
  type WholeSettingsChanged,
  wholeSettingsChangedSchema,
  wholeSettingsSchema,
} from "@shared/fork_wholeSettings";
import { WHOLE_SETTINGS_BESIDE, WHOLE_SETTINGS_TABLE } from "@shared/fork_wholeSettingsTable";
import { MESSAGES } from "@shared/i18n/messages.generated";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { fakeHost, quotaFixture } from "../../../tests/helpers/bootedCore";
import { disposableCustody } from "../../../tests/helpers/disposableCustody";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { asTheCommand, asTheConnector } from "../askedFromTheCommand";
import type { CoreDispatch } from "../dispatcher";
import { type Core, startCore } from "../index";
import { catalogRefreshesSettled } from "../pi/modelRuntime";
import {
  changeWholeSetting,
  WHOLE_NOT_A_COMMANDS,
  wholeSettings,
} from "./fork_wholeSettingsHandlers";

// This file is not about the utility-QoS clamp, so what the product spawns
// runs at this run's own priority (tests/helpers/unclampedQos.ts).
vi.mock("../utilityQos", async (importOriginal) =>
  (await import("../../../tests/helpers/unclampedQos")).unclampedQos(importOriginal),
);

/**
 * Every setting as a paired phone reads and changes it, in the whole core:
 * the page it is served, a change of each kind of field kept by the
 * setting's own owner with the Activity line a press in Settings leaves, and
 * what the door refuses.
 */
describe("every setting, read and changed as a paired phone does", () => {
  let userDataDir: string;
  let core: Core;

  beforeAll(async () => {
    userDataDir = scratchDir("infinitary-whole-settings-");
    process.env.PI_OFFLINE = "1";
    quotaFixture("infinitary-whole-settings-quota-", []);
    core = await startCore({
      ...fakeHost(userDataDir).host,
      // Secrets in this process's memory, so a key the test saves is really kept.
      secrets: {
        custody: disposableCustody(),
        authentication: { available: async () => true, confirm: async () => true },
      },
    });
  }, 60_000);

  afterAll(async () => {
    await core?.dispose();
    await core?.services.workspace.poolSettled();
    await core?.services.workspace.deletionsSettled();
    await catalogRefreshesSettled();
    rmSync(userDataDir, { recursive: true, force: true });
    delete process.env.INFINITARY_QUOTA_FIXTURE_DIR;
  });

  const page = (language?: string): Promise<WholeSettings> =>
    core.dispatch("inf:whole-settings:get", [language ? { language } : {}]);
  const change = (
    id: string,
    value: Record<string, unknown>,
    sure?: true,
  ): Promise<WholeSettingsChanged> =>
    core.dispatch("inf:whole-settings:change", [{ id, value, ...(sure ? { sure } : {}) }] as never);
  const row = async (id: string): Promise<WholeSetting> => {
    const found = (await page()).settings.find((one) => one.id === id);
    if (!found) throw new Error(`The page holds no ${id}`);
    return found;
  };
  const operations = () => core.services.tasks.list().filter((task) => task.kind === "operation");
  /** Changes one row, and answers the row after it with the Activity lines the change left. */
  const pressed = async (id: string, value: Record<string, unknown>) => {
    const before = new Set(operations().map((task) => task.id));
    const answer = await change(id, value);
    if (!answer.ok) throw new Error(`${id} was refused: ${JSON.stringify(answer)}`);
    return {
      setting: answer.setting,
      lines: operations()
        .filter((task) => !before.has(task.id))
        .map((task) => task.title),
    };
  };
  const field = (setting: WholeSetting | null, name: string) =>
    setting?.fields.find((one) => one.name === name)?.value;

  it("serves every offered setting as a row and every other as left out, by the desktop's sections", async () => {
    const served = await page();
    expect(wholeSettingsSchema.parse(served)).toEqual(served);
    const offered = Object.entries(WHOLE_SETTINGS_TABLE).filter(([, one]) => one.how === "offer");
    const left = Object.entries({ ...WHOLE_SETTINGS_TABLE, ...WHOLE_SETTINGS_BESIDE }).filter(
      ([, one]) => one.how === "left",
    );
    expect(served.settings.map((one) => one.id)).toEqual(offered.map(([id]) => id));
    expect(served.leftOut.map((one) => one.id)).toEqual(left.map(([id]) => id));
    // Every section of the computer's Settings, in its order; one with no row still heads what is left out of it.
    expect(served.sections).toEqual([
      { id: "general", title: "General" },
      { id: "appearance", title: "Appearance" },
      { id: "panels", title: "Panels" },
      { id: "keyboard", title: "Keyboard" },
      { id: "projects", title: "Projects" },
      { id: "subscriptions", title: "Intelligence" },
      { id: "runbooks", title: "Runbooks" },
      { id: "usage", title: "Usage" },
      { id: "automation", title: "Automation" },
      { id: "integrations", title: "Integrations" },
      { id: "secrets", title: "Secrets" },
      { id: "devices", title: "Devices" },
      { id: "community", title: "Community" },
    ]);
    expect([...new Set(served.settings.map((one) => one.section))]).toEqual([
      "general",
      "appearance",
      "keyboard",
      "projects",
      "subscriptions",
      "usage",
      "automation",
      "integrations",
      "devices",
    ]);
    for (const setting of served.settings) {
      expect(setting.title.trim(), setting.id).not.toBe("");
      expect(setting.title, setting.id).not.toBe(setting.id);
      for (const one of setting.fields)
        expect(one.title.trim(), `${setting.id}.${one.name}`).not.toBe("");
    }
    for (const one of served.leftOut) {
      expect(one.title, one.id).not.toBe(one.id);
      expect(one.why.length, one.id).toBeGreaterThan(20);
    }
  });

  it("draws a switch with the value the computer keeps, under the title its row has in Settings", async () => {
    expect(await row("early-reset")).toEqual({
      id: "early-reset",
      section: "subscriptions",
      title: "Restart work when a limit resets early",
      fields: [{ name: "enabled", title: "On", kind: "switch", required: true, value: true }],
      danger: false,
    });
  });

  it("words the computer's own rows in the phone's language and leaves the fork's in English", async () => {
    const german = await page("de-DE");
    expect(german.sections[0]).toEqual({ id: "general", title: "Allgemein" });
    expect(german.settings.find((one) => one.id === "early-reset")?.title).toBe(
      "Restart work when a limit resets early",
    );
    expect((await page("xx")).sections[0]?.title).toBe("General");
  });

  it("turns a switch off and on as its Settings switch does, leaving that switch's Activity line", async () => {
    const off = await pressed("early-reset", { enabled: false });
    expect(field(off.setting, "enabled")).toBe(false);
    expect(await core.dispatch("inf:settings:early-reset:get", [])).toBe(false);
    expect(off.lines).toHaveLength(1);
    const on = await pressed("early-reset", { enabled: true });
    expect(field(on.setting, "enabled")).toBe(true);
    expect(await core.dispatch("inf:settings:early-reset:get", [])).toBe(true);
  });

  it("changes a choice, a number, a list of words and a choice of numbers in the computer's own look and rows", async () => {
    const crew = await row("crew-actions");
    expect(crew.fields[0]?.kind).toBe("pick");
    const picked = crew.fields[0]?.options?.find((one) => one.id !== crew.fields[0]?.value);
    expect(picked).toBeDefined();
    expect(field((await pressed("crew-actions", { pick: picked?.id })).setting, "pick")).toBe(
      picked?.id,
    );

    const wash = await pressed("window-wash", { strength: 40 });
    expect(field(wash.setting, "strength")).toBe(40);
    expect((await core.dispatch("inf:settings:appearance:get", [])).washStrength).toBe(40);

    const size = await row("window-size");
    expect(size.fields[0]?.options?.map((one) => one.id)).toEqual([
      "80",
      "90",
      "100",
      "110",
      "125",
      "150",
    ]);
    expect(field((await pressed("window-size", { size: "110" })).setting, "size")).toBe("110");
    expect((await core.dispatch("inf:settings:appearance:get", [])).size).toBe(110);

    const enders = await pressed("line-enders", { enabled: true, words: ["over", "sendit"] });
    expect(field(enders.setting, "words")).toEqual(["over", "sendit"]);
    expect((await core.dispatch("inf:settings:line-enders:get", [])).words).toEqual([
      "over",
      "sendit",
    ]);
  });

  it("changes one field of a setting with several and leaves the others as they were", async () => {
    const before = await row("card-size");
    const keep = !field(before, "keepMaximized");
    const after = await pressed("card-size", { keepMaximized: keep });
    expect(field(after.setting, "keepMaximized")).toBe(keep);
    expect(field(after.setting, "size")).toBe(field(before, "size"));
  });

  it("sends a setting's fixed argument itself, and reads a switch's value under the name its line gives it", async () => {
    const panels = await row("panels-switch");
    expect(panels.fields).toEqual([
      { name: "args.0", title: "On", kind: "switch", required: true, value: true },
    ]);
    expect(field((await pressed("panels-switch", { "args.0": false })).setting, "args.0")).toBe(
      false,
    );
    await pressed("panels-switch", { "args.0": true });
    const diagnostics = await row("diagnostics");
    expect(diagnostics.fields.map((one) => one.name)).toEqual(["args.1"]);
    expect(await change("diagnostics", { "args.0": "contribution", "args.1": false })).toEqual({
      ok: false,
      refusal: "This setting is not changed from a phone.",
    });
  });

  it("turns off, and never on, a switch whose turning on is an agreement the computer shows", async () => {
    const diagnostics = await row("diagnostics");
    expect(diagnostics.fields[0]?.offOnly).toBe(true);
    expect(field((await pressed("diagnostics", { "args.1": false })).setting, "args.1")).toBe(
      false,
    );
    expect(await change("diagnostics", { "args.1": true })).toEqual({
      ok: false,
      refusal: "Turning this on is an agreement the computer shows first. Turn it on there.",
    });
    expect((await core.dispatch("inf:settings:sharing:get", [])).diagnostics.enabled).toBe(false);
    const egress = (await row("decision-egress")).fields.find((one) => one.name === "enabled");
    expect(egress?.offOnly).toBe(true);
    expect((await row("early-reset")).fields[0]?.offOnly).toBeUndefined();
  });

  it("offers a choice of the computer's own things by name, and no value as a choice of its own", async () => {
    const language = (await row("language")).fields[0];
    expect(language?.kind).toBe("pick");
    expect(language?.none).toBe("Follow the computer's language");
    expect(language?.required).toBe(true);
    expect(language?.value).toBeNull();
    expect(language?.options?.find((one) => one.id === "de")).toEqual({
      id: "de",
      word: "Deutsch",
    });
    const theme = (await row("theme")).fields[0];
    expect(theme?.options?.slice(0, 2)).toEqual([
      { id: "dark", word: "Dark" },
      { id: "light", word: "Light" },
    ]);
    const light = await pressed("theme", { theme: "light" });
    expect(field(light.setting, "theme")).toBe("light");
    await pressed("language", { language: "de" });
    expect((await core.dispatch("inf:settings:appearance:get", [])).language).toBe("de");
    await pressed("language", { language: null });
    expect((await core.dispatch("inf:settings:appearance:get", [])).language ?? null).toBeNull();
  });

  it("serves no kept key in any row, its current value or a change's answer", async () => {
    const kept = {
      decision: "whole-settings-mark-decision-key-7Q2",
      search: "whole-settings-mark-search-key-9Z4",
      voice: "whole-settings-mark-voice-key-3X8",
    };
    await core.dispatch("inf:decisions:key:set", ["jev", kept.decision]);
    // The search key is kept as an entry of Secrets itself.
    expect((await core.dispatch("inf:settings:web-search:add", ["brave", kept.search])).added).toBe(
      true,
    );
    await core.dispatch("inf:live-voice:key:set", [kept.voice]);
    expect(JSON.stringify(await core.dispatch("inf:settings:decisions", []))).toContain(
      '"keyStored":true',
    );
    const served = JSON.stringify(await page());
    // The rows beside those keys are served, so the page is read with the keys in place.
    for (const id of ["web-search-set", "web-search-remove", "decision-egress", "live-voice-style"])
      expect(served).toContain(`"id":"${id}"`);
    const answers = JSON.stringify([
      await change("web-search-set", { "args.0": "brave", "args.1": false }),
      await change("decision-egress", { provider: "jev", enabled: false }),
      await change("decision-egress", { provider: "jev", enabled: false }, true),
      await change("decision-egress", { provider: "jev", enabled: true }),
      await change("live-voice-off", {}),
      await change("decision-key", { model: "jev" }),
      await change("secrets-page", { page: "history" }),
      await change("secret-forget", { ref: kept.search }),
    ]);
    for (const value of Object.values(kept)) {
      expect(served).not.toContain(value);
      expect(answers).not.toContain(value);
    }
    expect((await page()).settings.map((one) => one.section)).not.toContain("secrets");
  });

  it("refuses a setting the page leaves out, one it does not know and a value its setting refuses, changing nothing", async () => {
    const before = JSON.stringify(await page());
    const notOffered = { ok: false, refusal: "This setting is not changed from a phone." };
    expect(await change("secret-forget", { ref: "anything" })).toEqual(notOffered);
    expect(await change("device-ability", { deviceId: "x", ability: "control", on: true })).toEqual(
      notOffered,
    );
    expect(await change("home-move", { deviceId: "x" })).toEqual(notOffered);
    expect(await change("no-such-setting", {})).toEqual(notOffered);
    expect(await change("__proto__", {})).toEqual(notOffered);
    expect(await change("early-reset", { nothing: true })).toEqual({
      ok: false,
      refusal: "This setting has no field nothing.",
    });
    const wrong = await change("early-reset", { enabled: "yes" });
    expect(wholeSettingsChangedSchema.parse(wrong)).toEqual(wrong);
    expect(wrong.ok).toBe(false);
    const missing = await change("window-wash", {});
    expect(missing.ok).toBe(false);
    // The refusal names the field as the page does, never by its place in the value.
    expect(await change("window-wash", { strength: 400 })).toEqual({
      ok: false,
      refusal: "Strength is 400, and at most 100 pass.",
    });
    expect(JSON.stringify(await page())).toBe(before);
  });

  it("serves each row the value the computer itself keeps, a switch always on or off", async () => {
    const served = await page();
    // A row that is one switch and names nothing else first always knows its value.
    const unknown = served.settings
      .filter((one) => one.fields.length === 1 && one.fields[0]?.kind === "switch")
      .filter((one) => typeof one.fields[0]?.value !== "boolean")
      .map((one) => one.id);
    expect(unknown).toEqual([]);
    const kept = async (id: string, name: string) => field(await row(id), name);
    expect(await kept("command-crew-set", "args.0")).toBe(
      (await core.dispatch("inf:integrations:command-crew:get", [])).on,
    );
    for (const [id, read] of [
      ["connector-zoom", "inf:connector:zoom:get"],
      ["connector-batch", "inf:connector:batch:get"],
      ["connector-usage", "inf:connector:usage:get"],
      ["connector-accounts", "inf:connector:account-setup:get"],
    ] as const)
      expect(await kept(id, "args.0"), id).toBe((await core.dispatch(read, [])).on);
    expect(await kept("connector-zoom", "args.0")).toBe(true);
    expect(await kept("home-update-channel", "args.0")).toBe(
      (await core.dispatch("inf:home-update:status", [])).channel,
    );
    const video = await core.dispatch("inf:settings:video-generation:get", []);
    expect(await kept("video-generation-set", "args.0.grok")).toBe(video.allowed);
    expect(await kept("video-generation-set", "args.0.model")).toBe(video.model);
    // Turned off from the phone, a switch that reads its value as `on` stays off.
    expect(field((await pressed("connector-zoom", { "args.0": false })).setting, "args.0")).toBe(
      false,
    );
    expect((await core.dispatch("inf:connector:zoom:get", [])).on).toBe(false);
    await pressed("connector-zoom", { "args.0": true });
  });

  it("leaves a value out where the row cannot tell it, and serves none where the computer keeps none", async () => {
    // Which model's switch this is depends on the model chosen, so the row says nothing rather than off.
    const levels = (await row("crew-slots")).fields.find((one) => one.name === "on");
    expect(levels && Object.hasOwn(levels, "value")).toBe(false);
    const egress = (await row("decision-egress")).fields.find((one) => one.name === "enabled");
    expect(egress && Object.hasOwn(egress, "value")).toBe(false);
    expect(field(await row("firstmate-account"), "accountId")).toBeNull();
    // None goes back to the default of a setting that must be sent a value.
    const account = (await row("firstmate-account")).fields[0];
    expect(account).toMatchObject({ required: true, none: "Not chosen yet" });
    expect((await change("firstmate-account", { accountId: null })).ok).toBe(true);
    expect(await core.dispatch("inf:settings:firstmate-account:get", [])).toBeNull();
  });

  it("words each choice as the computer's own Settings does, and lists names in place of ids to type", async () => {
    const words = async (id: string, name: string) =>
      (await row(id)).fields.find((one) => one.name === name)?.options?.map((one) => one.word);
    expect(await words("kept-files", "length")).toEqual([
      "A week",
      "30 days",
      "90 days",
      "A year",
      "Until I remove them",
    ]);
    expect(await words("crew-actions", "pick")).toEqual([
      "Full access",
      "Automatic review",
      "Ask first",
    ]);
    expect(await words("crew-labels", "label")).toEqual([
      "Model",
      "Task key",
      "Short title",
      "Off",
    ]);
    expect(await words("window-size", "size")).toEqual([
      "80%",
      "90%",
      "100%",
      "110%",
      "125%",
      "150%",
    ]);
    expect(await words("summary-point", "point")).toEqual([
      "Automatic",
      "Each model's limit",
      "150,000 tokens",
      "200,000 tokens",
      "300,000 tokens",
      "500,000 tokens",
    ]);
    const use = (await row("decision-use-off")).fields[0];
    expect(use?.kind).toBe("pick");
    expect(use?.options).toContainEqual({
      id: "reply-checks",
      word: "Propose standing direction",
    });
  });

  it("asks before a removal, naming what goes, and removes nothing without the yes", async () => {
    const services = async () =>
      (await core.dispatch("inf:settings:web-search:get", [])).rows.map((one) => one.id);
    if (!(await services()).includes("brave"))
      await core.dispatch("inf:settings:web-search:add", ["brave", "whole-settings-search-key"]);
    const asked = await change("web-search-remove", { "args.0": "brave" });
    expect(asked).toEqual({
      ok: false,
      asks: "Service: Brave Search\nThis removes the brave search service and the key kept for it.",
    });
    expect(wholeSettingsChangedSchema.parse(asked)).toEqual(asked);
    expect(await services()).toContain("brave");
    const removed = await change("web-search-remove", { "args.0": "brave" }, true);
    expect(removed.ok).toBe(true);
    expect(await services()).not.toContain("brave");
    // A row with nothing to choose still says what it ends.
    const files = await change("kept-files-remove", {});
    expect(files.ok).toBe(false);
    expect("asks" in files && files.asks).toMatch(/kept/i);
    // One that ends nothing is not asked about.
    expect((await change("early-reset", { enabled: true })).ok).toBe(true);
  });

  it("refuses the terminal command and a connected program, which would reach through a row what their own doors refuse", async () => {
    // The command's door runs each of its requests, another computer's relayed ones too, as the command's.
    const crew = { id: "command-crew-set", value: { "args.0": true }, sure: true };
    const early = { id: "early-reset", value: { enabled: false } };
    for (const row of [crew, early]) {
      await expect(
        asTheCommand(() => core.dispatch("inf:whole-settings:change", [row] as never)),
      ).rejects.toThrow(WHOLE_NOT_A_COMMANDS);
      await expect(
        asTheConnector(
          "a-program",
          () => true,
          () => core.dispatch("inf:whole-settings:change", [row] as never),
        ),
      ).rejects.toThrow(WHOLE_NOT_A_COMMANDS);
    }
    expect(await core.dispatch("inf:integrations:command-crew:get", [])).toEqual({ on: false });
    expect(await core.dispatch("inf:settings:early-reset:get", [])).toBe(true);
    // The page itself is theirs to read, and a paired device's own change still goes.
    await expect(
      asTheCommand(() => core.dispatch("inf:whole-settings:get", [{}])),
    ).resolves.toHaveProperty("settings");
    expect(field((await pressed("early-reset", { enabled: false })).setting, "enabled")).toBe(
      false,
    );
    await pressed("early-reset", { enabled: true });
  });

  it("is refused to the first mate and to a computer that runs work, whose own doors are the catalog's lines", async () => {
    await expect(
      core.dispatch(
        "inf:whole-settings:change",
        [{ id: "early-reset", value: { enabled: false } }] as never,
        { kind: "firstmate", wake: "captain" } as never,
      ),
    ).rejects.toThrow("The first mate cannot run an operation outside its action catalog.");
    await expect(
      core.dispatch(
        "inf:whole-settings:change",
        [{ id: "early-reset", value: { enabled: false } }] as never,
        { kind: "device", deviceId: "work-mac" } as never,
      ),
    ).rejects.toThrow("is not a request a computer that runs work asks");
    expect(await core.dispatch("inf:settings:early-reset:get", [])).toBe(true);
  });
});

/**
 * What a row asks and how it reads its own request's answer, with the
 * computer's requests stood in: answers a whole core gives only with a
 * second computer, a kept job or kept working files in place.
 */
describe("a row's question and its own answer, with the computer's requests stood in", () => {
  type Answer = unknown | ((args: unknown[]) => unknown);
  const standIn = (answers: Record<string, Answer>) => {
    const sent: [string, unknown[]][] = [];
    const dispatch = (async (channel: string, args: unknown[]) => {
      sent.push([channel, args]);
      if (!Object.hasOwn(answers, channel)) throw new Error(`No stand-in answers ${channel}`);
      const answer = answers[channel];
      return typeof answer === "function" ? (answer as (args: unknown[]) => unknown)(args) : answer;
    }) as unknown as CoreDispatch;
    return { dispatch, sent, asked: (channel: string) => sent.filter(([one]) => one === channel) };
  };
  const mini = { id: "mini", name: "Mac mini", kind: "work" };
  const accounts = [{ id: "acct-1", label: "Work", providerId: "openai-codex" }];

  it("asks how many tasks' files go before a shorter time deletes them, and nothing where none go", async () => {
    const view = {
      length: "forever",
      bytes: 9,
      tasks: 3,
      goes: { week: 3, "30-days": 0, "90-days": 0, year: 0, forever: 0 },
    };
    const there = standIn({
      "inf:retention:kept-files:get": view,
      "inf:retention:kept-files:set": ([length]: unknown[]) => ({ ...view, length }),
    });
    expect(
      await changeWholeSetting(there.dispatch, { id: "kept-files", value: { length: "week" } }),
    ).toEqual({
      ok: false,
      asks: "How long: A week\nA week deletes the kept files of 3 tasks now, for good.",
    });
    expect(there.asked("inf:retention:kept-files:set")).toEqual([]);
    const longer = await changeWholeSetting(there.dispatch, {
      id: "kept-files",
      value: { length: "30-days" },
    });
    expect(longer.ok).toBe(true);
    expect(there.asked("inf:retention:kept-files:set")).toHaveLength(1);
    const sure = await changeWholeSetting(there.dispatch, {
      id: "kept-files",
      value: { length: "week" },
      sure: true,
    });
    expect(sure.ok).toBe(true);
    expect(there.asked("inf:retention:kept-files:set")).toHaveLength(2);
  });

  it("says a shorter time's files that could not be deleted, in the computer's words", async () => {
    const view = { length: "forever", bytes: 0, tasks: 0, goes: {} };
    const there = standIn({
      "inf:retention:kept-files:get": view,
      "inf:retention:kept-files:set": {
        ...view,
        refused: "Mac mini could not delete some of the files: busy",
      },
    });
    expect(
      await changeWholeSetting(there.dispatch, { id: "kept-files", value: { length: "week" } }),
    ).toEqual({
      ok: false,
      refusal: "Mac mini could not delete some of the files: busy",
    });
  });

  it("asks before crew levels are reset, as the computer's second press does", async () => {
    const there = standIn({ "inf:models:slots": { models: [], byName: [], usingDefaults: false } });
    expect(await changeWholeSetting(there.dispatch, { id: "crew-slots-reset", value: {} })).toEqual(
      {
        ok: false,
        asks: "Model pins stay as they are.",
      },
    );
    expect(there.asked("inf:models:slots:reset")).toEqual([]);
  });

  it("names the account and the computer a removal is about, by the names their lists show", async () => {
    const there = standIn({
      "inf:accounts:list": accounts,
      "inf:devices:list": [mini],
      "inf:devices:sign-ins": [
        {
          deviceId: "mini",
          name: "Mac mini",
          signIns: { accounts: [{ id: "acct-9", label: "Work", providerId: "anthropic-claude" }] },
        },
      ],
    });
    const page = await wholeSettings(there.dispatch, undefined);
    const disconnect = page.settings.find((one) => one.id === "account-disconnect");
    // Two accounts with one label are told apart by their provider and their computer.
    expect(disconnect?.fields.find((one) => one.name === "accountId")?.options).toEqual([
      { id: "acct-1", word: "Work · Codex" },
      { id: "acct-9@mini", word: "Work · Claude · Mac mini" },
    ]);
    expect(
      await changeWholeSetting(there.dispatch, {
        id: "account-disconnect",
        value: { accountId: "acct-9@mini" },
      }),
    ).toEqual({ ok: false, asks: "Account: Work · Claude · Mac mini" });
    expect(there.asked("inf:accounts:remove")).toEqual([]);
    // Only the first mate's own accounts can run it.
    expect(
      page.settings
        .find((one) => one.id === "firstmate-account")
        ?.fields.find((one) => one.name === "accountId")?.options,
    ).toEqual([{ id: "acct-1", word: "Work · Codex" }]);
  });

  it("sends a change of an account or a site another computer keeps to that computer, with Computer left unset", async () => {
    const there = standIn({
      "inf:accounts:list": accounts,
      "inf:devices:list": [mini],
      "inf:devices:sign-ins": [
        {
          deviceId: "mini",
          name: "Mac mini",
          signIns: {
            accounts: [
              { id: "acct-9", label: "Work", providerId: "anthropic-claude" },
              // The first mate's own account, signed in on that computer too.
              { id: "acct-1", label: "Work", providerId: "openai-codex" },
            ],
          },
        },
      ],
      "inf:browser:sign-ins": {
        available: true,
        signIns: [{ site: "github.com" }],
        computers: [
          {
            deviceId: "mini",
            name: "Mac mini",
            signIns: [{ site: "github.com" }, { site: "example.com" }],
          },
        ],
      },
      "inf:accounts:remove": {},
      "inf:accounts:set-enabled": {},
      "inf:accounts:rename": {},
      "inf:accounts:keep-going": {},
      "inf:models:check": { outcome: "checked" },
      "inf:browser:sign-ins:remove": { ok: true },
    });
    const page = await wholeSettings(there.dispatch, undefined);
    const options = (id: string, name: string) =>
      page.settings.find((one) => one.id === id)?.fields.find((one) => one.name === name)?.options;
    // The same account on two computers is two choices, and so is the same site.
    expect(options("account-pause", "accountId")).toEqual([
      { id: "acct-1", word: "Work · Codex" },
      { id: "acct-9@mini", word: "Work · Claude · Mac mini" },
      { id: "acct-1@mini", word: "Work · Codex · Mac mini" },
    ]);
    expect(options("website-sign-in-remove", "site")).toEqual([
      { id: "github.com", word: "github.com" },
      { id: "github.com@mini", word: "github.com · Mac mini" },
      { id: "example.com@mini", word: "example.com · Mac mini" },
    ]);
    const sent = async (id: string, value: Record<string, string | boolean>, channel: string) => {
      const before = there.asked(channel).length;
      const changed = await changeWholeSetting(there.dispatch, { id, value, sure: true });
      expect(changed.ok, `${id}: ${JSON.stringify(changed)}`).toBe(true);
      return there.asked(channel).slice(before);
    };
    const theirs = { accountId: "acct-9@mini" };
    expect(await sent("account-disconnect", theirs, "inf:accounts:remove")).toEqual([
      ["inf:accounts:remove", ["acct-9", "mini"]],
    ]);
    expect(
      await sent("account-pause", { ...theirs, paused: true }, "inf:accounts:set-enabled"),
    ).toEqual([["inf:accounts:set-enabled", ["acct-9", false, "mini"]]]);
    expect(
      await sent("account-rename", { ...theirs, label: "Side" }, "inf:accounts:rename"),
    ).toEqual([["inf:accounts:rename", ["acct-9", "Side", "mini"]]]);
    expect(
      await sent("account-keep-going", { ...theirs, on: true }, "inf:accounts:keep-going"),
    ).toEqual([["inf:accounts:keep-going", ["acct-9", true, "mini"]]]);
    expect(await sent("models-check", theirs, "inf:models:check")).toEqual([
      ["inf:models:check", ["acct-9", "mini"]],
    ]);
    expect(
      await sent(
        "website-sign-in-remove",
        { site: "example.com@mini" },
        "inf:browser:sign-ins:remove",
      ),
    ).toEqual([["inf:browser:sign-ins:remove", ["example.com", "mini"]]]);
    // The first mate's own goes to its own computer, as before, and a named computer is the one sent.
    expect(
      await sent("account-disconnect", { accountId: "acct-1" }, "inf:accounts:remove"),
    ).toEqual([["inf:accounts:remove", ["acct-1"]]]);
    expect(
      await sent("website-sign-in-remove", { site: "github.com" }, "inf:browser:sign-ins:remove"),
    ).toEqual([["inf:browser:sign-ins:remove", ["github.com"]]]);
  });

  it("lists a style and a voice by the names Settings shows, and nothing to choose where a list is empty", async () => {
    const there = standIn({
      "inf:settings:appearance:get": {
        ambientMusic: true,
        ambientStyle: "cold-sleep",
        ambientOwnStyles: [{ id: "own-1", name: "Rainy porch" }],
      },
      "inf:settings:live-voice": {
        pick: { source: "gemini", model: "gemini-live" },
        state: "ready",
        models: [{ source: "gemini", model: "gemini-live", name: "Gemini Live" }],
        style: {
          pace: "standard",
          wait: "standard",
          pick: {
            source: "gemini",
            model: "gemini-live",
            speakers: [
              { id: "puck", name: "Puck" },
              { id: "kore", name: "Kore" },
            ],
            standard: "puck",
            speaker: "kore",
            pace: "words",
            wait: true,
          },
        },
      },
      "inf:automation:kept": { jobs: [] },
    });
    const page = await wholeSettings(there.dispatch, undefined);
    const field = (id: string, name: string) =>
      page.settings.find((one) => one.id === id)?.fields.find((one) => one.name === name);
    const style = field("ambient-music", "style");
    expect(style?.kind).toBe("pick");
    expect(style?.value).toBe("cold-sleep");
    expect(style?.options?.find((one) => one.id === "cold-sleep")?.word).toBe("Infinitary");
    expect(style?.options?.at(-1)).toEqual({ id: "own-1", word: "Rainy porch" });
    expect(field("live-voice-style", "speaker.speaker")).toMatchObject({
      kind: "pick",
      value: "kore",
      options: [
        { id: "puck", word: "Puck" },
        { id: "kore", word: "Kore" },
      ],
    });
    // No job is kept running, so there is none to choose, and no id to type in its place.
    expect(field("kept-job-remove", "id")).toMatchObject({ kind: "pick", options: [] });
    // A list the computer could not read is the same.
    expect(field("automation-delete", "id")).toMatchObject({ kind: "pick", options: [] });
    for (const setting of page.settings)
      for (const one of setting.fields)
        if (WHOLE_SETTINGS_TABLE[setting.id]?.how === "offer")
          expect(
            (WHOLE_SETTINGS_TABLE[setting.id] as { targets?: Record<string, string> }).targets?.[
              one.name
            ] === undefined || one.kind === "pick",
            `${setting.id}.${one.name}`,
          ).toBe(true);
  });

  it("sends a changed voice with the model calls use now, and offers no model or voice of another", async () => {
    const pick = {
      source: "gemini",
      model: "gemini-live",
      speakers: [
        { id: "puck", name: "Puck" },
        { id: "kore", name: "Kore" },
      ],
      standard: "puck",
      speaker: "kore",
      pace: "words",
      wait: true,
    };
    const view = (style: object) => ({
      pick: { source: "gemini", model: "gemini-live" },
      state: "ready",
      models: [
        { source: "gemini", model: "gemini-live", name: "Gemini Live" },
        { source: "openai", model: "gpt-realtime", name: "GPT Realtime" },
      ],
      style,
    });
    const style = "inf:settings:live-voice:style";
    const there = standIn({
      "inf:settings:live-voice": view({ pace: "standard", wait: "standard", pick }),
      [style]: { ok: true },
    });
    const row = (await wholeSettings(there.dispatch, undefined)).settings.find(
      (one) => one.id === "live-voice-style",
    );
    expect(row?.fields.map((one) => [one.name, one.value])).toEqual([
      ["pace", "standard"],
      ["wait", "standard"],
      ["speaker.speaker", "kore"],
    ]);
    const kept = { pace: "standard", wait: "standard" };
    const sent = async (value: Record<string, string | null>) => {
      const before = there.asked(style).length;
      const changed = await changeWholeSetting(there.dispatch, { id: "live-voice-style", value });
      return { changed, asked: there.asked(style).slice(before) };
    };
    const voice = await sent({ ...kept, "speaker.speaker": "puck" });
    expect(voice.changed.ok, JSON.stringify(voice.changed)).toBe(true);
    expect(voice.asked).toEqual([
      [style, [{ ...kept, speaker: { source: "gemini", model: "gemini-live", speaker: "puck" } }]],
    ]);
    // The provider's default voice is the default of the model in use.
    expect((await sent({ ...kept, "speaker.speaker": null })).asked).toEqual([
      [style, [{ ...kept, speaker: { source: "gemini", model: "gemini-live", speaker: null } }]],
    ]);
    // A change of pace alone names no voice, so it carries no model.
    expect((await sent({ pace: "slower", wait: "standard" })).asked).toEqual([
      [style, [{ pace: "slower", wait: "standard" }]],
    ]);
    const notOffered = { ok: false, refusal: "This setting is not changed from a phone." };
    const others: Record<string, string>[] = [
      { "speaker.model": "gpt-realtime" },
      { "speaker.source": "openai" },
    ];
    for (const another of others)
      expect(await sent({ ...kept, "speaker.speaker": "puck", ...another })).toEqual({
        changed: notOffered,
        asked: [],
      });

    // With no model in use the computer lists no voice and keeps none, so the row draws none and sends none.
    const none = standIn({
      "inf:settings:live-voice": view({ pace: "standard", wait: "standard" }),
      [style]: { ok: true },
    });
    const bare = (await wholeSettings(none.dispatch, undefined)).settings.find(
      (one) => one.id === "live-voice-style",
    );
    expect(bare?.fields.map((one) => one.name)).toEqual(["pace", "wait"]);
    expect(
      await changeWholeSetting(none.dispatch, {
        id: "live-voice-style",
        value: { ...kept, "speaker.speaker": null },
      }),
    ).toEqual(notOffered);
    expect(none.asked(style)).toEqual([]);
  });

  it("says both kinds go where none is chosen, and what removing a computer or a phone ends", async () => {
    const there = standIn({
      "inf:retention:scope": { kept: [] },
      "inf:devices:list": [
        { ...mini, tasks: 2 },
        { id: "idle", name: "Mac Studio", kind: "work" },
        { id: "phone", name: "iPhone", kind: "view" },
      ],
    });
    expect(await changeWholeSetting(there.dispatch, { id: "delete-outside", value: {} })).toEqual({
      ok: false,
      asks: "Delete Google content and X content",
    });
    expect(
      await changeWholeSetting(there.dispatch, { id: "delete-outside", value: { kind: "x" } }),
    ).toEqual({ ok: false, asks: "What: X content" });
    const removal = (deviceId: string) =>
      changeWholeSetting(there.dispatch, { id: "device-remove", value: { deviceId } });
    expect(await removal("mini")).toEqual({
      ok: false,
      asks: "Computer: Mac mini\nIts 2 tasks stop. Infinitary then removes what it set up there, with its sign-ins.",
    });
    expect(await removal("idle")).toEqual({
      ok: false,
      asks: "Computer: Mac Studio\nInfinitary then removes what it set up there, with its sign-ins.",
    });
    expect(await removal("phone")).toEqual({
      ok: false,
      asks: "Computer: iPhone\nRemove iPhone? It is cut off at once. To come back, it needs a new link.",
    });
    expect(there.asked("inf:devices:remove")).toEqual([]);
    expect(there.asked("inf:retention:delete-outside")).toEqual([]);
  });

  it("lists a decision provider, a saved site and where a project may run, in place of a name to type", async () => {
    const there = standIn({
      "inf:devices:list": [mini, { id: "phone", name: "iPhone", kind: "view" }],
      "inf:repos:list": [{ id: "repo-1", name: "Atlas" }],
      "inf:settings:decisions": {
        settings: { egress: { openrouter: { enabled: true }, jev: { enabled: false } } },
        uses: [
          { id: "kind", name: "Task classification", kind: "default-on" },
          { id: "always", name: "Always on", kind: "always-on" },
        ],
      },
      "inf:browser:sign-ins": {
        available: true,
        signIns: [{ site: "github.com" }],
        computers: [{ deviceId: "mini", name: "Mac mini", signIns: [{ site: "example.com" }] }],
      },
    });
    const page = await wholeSettings(there.dispatch, undefined);
    const options = (id: string, name: string) =>
      page.settings.find((one) => one.id === id)?.fields.find((one) => one.name === name)?.options;
    expect(options("decision-egress", "provider")).toEqual([
      { id: "openrouter", word: "OpenRouter" },
    ]);
    expect(options("decision-use-off", "use")).toEqual([
      { id: "kind", word: "Task classification" },
    ]);
    expect(options("website-sign-in-remove", "site")).toEqual([
      { id: "github.com", word: "github.com" },
      { id: "example.com@mini", word: "example.com · Mac mini" },
    ]);
    expect(options("project-runs-on", "deviceId")).toEqual([
      { id: "automatic", word: "Automatic" },
      { id: "mini", word: "Mac mini" },
    ]);
    expect(
      page.settings
        .find((one) => one.id === "project-runs-on")
        ?.fields.find((one) => one.name === "deviceId")?.none,
    ).toBe("The first mate's computer");
  });

  it("offers a cloud sandbox where a project's tasks run, as the computer's Settings does, and sends it as cloud", async () => {
    const repos = [{ id: "repo-1", name: "Atlas", runsOn: null }];
    const runsOn = async (integrations: Answer, devices: Answer = [mini]) => {
      const there = standIn({
        "inf:devices:list": devices,
        "inf:repos:list": repos,
        "inf:integrations:list": integrations,
        "inf:devices:runs-on": null,
      });
      const page = await wholeSettings(there.dispatch, undefined);
      const options = page.settings
        .find((one) => one.id === "project-runs-on")
        ?.fields.find((one) => one.name === "deviceId")?.options;
      return { there, words: options?.map((one) => one.word), ids: options?.map((one) => one.id) };
    };
    const none = { integrations: [{ id: "slack-1", kind: "slack" }], addable: [{ kind: "slack" }] };
    expect((await runsOn(none)).words).toEqual(["Automatic", "Mac mini"]);
    const connected = { integrations: [{ id: "e2b-1", cloud: {} }], addable: [] };
    expect((await runsOn(connected)).words).toEqual(["Automatic", "Mac mini", "Cloud sandbox"]);
    const addable = { integrations: [], addable: [{ kind: "cloud-sandboxes" }] };
    const alone = await runsOn(addable, []);
    expect(alone.words).toEqual(["Cloud sandbox"]);
    expect(alone.ids).toEqual(["cloud"]);
    await changeWholeSetting(alone.there.dispatch, {
      id: "project-runs-on",
      value: { repoId: "repo-1", deviceId: "cloud" },
    });
    expect(alone.there.asked("inf:devices:runs-on")).toEqual([
      ["inf:devices:runs-on", ["repo-1", "cloud"]],
    ]);
  });

  it("reads a change that did nothing as refused, by each row's own answer", async () => {
    const devices = { "inf:devices:list": [mini] };
    const refused = async (
      id: string,
      value: Record<string, string>,
      answers: Record<string, Answer>,
    ) => {
      const answer = await changeWholeSetting(standIn({ ...devices, ...answers }).dispatch, {
        id,
        value,
        sure: true,
      });
      return answer.ok ? answer : "refusal" in answer ? answer.refusal : answer;
    };
    const notAsked =
      "Infinitary on that computer is not connected now, so it was not asked. Nothing changed.";
    expect(
      await refused(
        "device-update-app",
        { "args.0": "mini" },
        { "inf:devices:update-app": { asked: false } },
      ),
    ).toBe(notAsked);
    expect(
      await refused(
        "device-fix-work",
        { deviceId: "mini" },
        { "inf:devices:fix-work": { asked: false } },
      ),
    ).toBe(notAsked);
    expect(
      await refused(
        "device-update-later",
        { "args.0": "mini" },
        { "inf:devices:update-later": false },
      ),
    ).toBe("Nothing there was waiting on this, so nothing changed.");
    expect(
      await refused(
        "device-restart",
        { deviceId: "mini" },
        {
          "inf:devices:restart": {
            refused: "busy",
            lines: ["Mac mini is being updated now.", "Restart it once that is done."],
          },
        },
      ),
    ).toBe("Mac mini is being updated now. Restart it once that is done.");
    const job = { id: "job-1", label: "Watcher", computerName: "Mac mini" };
    // The line ends in a time worded in the computer's time zone, so only the words before it are compared.
    expect(
      await refused(
        "kept-job-remove",
        { id: "job-1" },
        {
          "inf:automation:kept": { jobs: [job] },
          "inf:automation:kept-remove": {
            id: "job-1",
            removed: false,
            job: { ...job, removeFailed: { at: 0, outcome: "unreachable" } },
          },
        },
      ),
    ).toContain(MESSAGES.settingsAutomationKeptOutOfReach({ computer: "Mac mini", time: "" }));
    expect(
      await refused(
        "install-client",
        { client: "codex" },
        { "inf:auth:missing-clients": ["codex"], "inf:auth:install-client": false },
      ),
    ).toBe("Infinitary could not confirm the installation. Try again.");
    expect(
      await refused(
        "models-check",
        { accountId: "acct-1" },
        { "inf:accounts:list": accounts, "inf:models:check": { outcome: "signed-out" } },
      ),
    ).toBe("Not checked: sign in again first.");
    expect(
      await refused(
        "models-check",
        { accountId: "acct-1" },
        { "inf:accounts:list": accounts, "inf:models:check": { outcome: "missing" } },
      ),
    ).toBe("Not checked: Codex isn't installed on this computer.");
    // The same rows' answers that did what was asked are kept.
    expect(
      await refused(
        "device-update-app",
        { "args.0": "mini" },
        { "inf:devices:update-app": { asked: true } },
      ),
    ).toMatchObject({ ok: true });
    expect(
      await refused(
        "device-update-later",
        { "args.0": "mini" },
        { "inf:devices:update-later": true },
      ),
    ).toMatchObject({ ok: true });
  });

  it("says why Account model rules stay off in the computer's own Settings words, where its reading names the seat", async () => {
    const view = { on: false, rules: { accounts: {}, only: {} }, accounts: [] };
    const toolCallWords =
      "Your first mate answers with claude-fable-5-2 on Work, which this rule would forbid. Nothing changed. It passes once the first mate's model (firstmate-model) or account (firstmate-account) is one the rule allows.";
    const refused = async (read: unknown, enabled: boolean) => {
      const there = standIn({
        "inf:accounts:model-rules:read": read,
        "inf:accounts:model-rules:on": () => {
          throw new Error(toolCallWords);
        },
      });
      const answer = await changeWholeSetting(there.dispatch, {
        id: "model-account-rules",
        value: { enabled },
      });
      expect(there.asked("inf:accounts:model-rules:on")).toEqual([
        ["inf:accounts:model-rules:on", [enabled]],
      ]);
      return answer;
    };
    const kept = { ...view, seatKept: { account: "Work", model: "Claude Fable" } };
    expect(await refused(kept, true)).toEqual({
      ok: false,
      refusal:
        "These rules would keep Work from running Claude Fable, which your first mate answers with now, so they stay off. Change your first mate's model or account first, or ask it to change the rules.",
    });
    expect(await refused(view, true)).toEqual({ ok: false, refusal: toolCallWords });
    expect(await refused({ ...kept, on: true }, false)).toEqual({
      ok: false,
      refusal: toolCallWords,
    });
  });

  it("says what a check found", async () => {
    const job = { id: "job-1", label: "Watcher", computerName: "Mac mini" };
    const checked = await changeWholeSetting(
      standIn({
        "inf:automation:kept": { jobs: [job] },
        "inf:automation:kept-check": { ...job, checked: { at: 0, outcome: "not-running" } },
      }).dispatch,
      { id: "kept-job-check", value: { id: "job-1" } },
    );
    expect(checked).toMatchObject({
      ok: true,
      found: expect.stringContaining(MESSAGES.settingsAutomationKeptNotRunning({ time: "" })),
    });
    const models = await changeWholeSetting(
      standIn({ "inf:accounts:list": accounts, "inf:models:check": { outcome: "checked" } })
        .dispatch,
      { id: "models-check", value: { accountId: "acct-1" } },
    );
    expect(models).toMatchObject({ ok: true, found: "Checked just now" });
    const installed = await changeWholeSetting(
      standIn({ "inf:auth:missing-clients": ["codex"], "inf:auth:install-client": true }).dispatch,
      { id: "install-client", value: { client: "codex" }, sure: true },
    );
    expect(installed).toMatchObject({ ok: true, found: "The client is ready." });
  });
});

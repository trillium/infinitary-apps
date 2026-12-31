import { rmSync } from "node:fs";
import {
  type WholeSetting,
  type WholeSettings,
  type WholeSettingsChanged,
  wholeSettingsChangedSchema,
  wholeSettingsSchema,
} from "@shared/fork_wholeSettings";
import { WHOLE_SETTINGS_TABLE } from "@shared/fork_wholeSettingsTable";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { fakeHost, quotaFixture } from "../../../tests/helpers/bootedCore";
import { disposableCustody } from "../../../tests/helpers/disposableCustody";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { type Core, startCore } from "../index";
import { catalogRefreshesSettled } from "../pi/modelRuntime";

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
  const change = (id: string, value: Record<string, unknown>): Promise<WholeSettingsChanged> =>
    core.dispatch("inf:whole-settings:change", [{ id, value }] as never);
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
    if (!answer.ok) throw new Error(`${id} was refused: ${answer.refusal}`);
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
    const left = Object.entries(WHOLE_SETTINGS_TABLE).filter(([, one]) => one.how === "left");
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
      // An empty list with no field's name beside it says nothing: "none" alone under Install a tool reads as a value.
      expect(setting.now, setting.id).not.toEqual(["none"]);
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
      now: ["enabled: on"],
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
    expect(language?.none).toBe("None");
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
    const tooFar = await change("window-wash", { strength: 400 });
    expect(tooFar.ok).toBe(false);
    expect(JSON.stringify(await page())).toBe(before);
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

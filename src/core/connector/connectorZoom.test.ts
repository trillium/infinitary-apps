import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ConnectorAbility } from "@shared/connector";
import type { DeviceView } from "@shared/devices";
import { type Appearance, DEFAULT_APPEARANCE } from "@shared/preferences";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Connector } from "./connector";
import type { ConnectorWindow } from "./zoomTool";

/**
 * FORK-867: the captain asked to "trigger a zoom in the UI. For the MCP tool.
 * For the cards as well. Such that I can tell an agent that the text needs to
 * be bigger." The brief adds: it takes a machine name like the other screen
 * tools, answers the current zoom when given none, and sits behind a setting
 * that is on until the person turns it off (docs/screens.md, "Zoom").
 *
 * The real connector and its kept file; the core's requests are stood in by
 * one table: this computer's own look, and each window's look by device id,
 * which a request carrying a window reaches instead.
 */

const HOME = { name: "Office Mac mini", ownName: "studio-mini" };
const device = (id: string, name: string, kind: DeviceView["kind"], system?: string) =>
  ({
    id,
    name,
    kind,
    pairedAt: 1_797_000_000_000,
    ...(system ? { system } : {}),
  }) as DeviceView;
const DEVICES = [
  device("dev-air", "MacBook Air", "mac", "darwin"),
  device("dev-phone", "Field iPhone", "view", "ios"),
  device("dev-runner", "Build box", "work", "linux"),
];

let dir: string;
let asked: { channel: string; args: unknown[]; window?: ConnectorWindow }[];
let looks: Map<string, Appearance>;

function open(): Connector {
  const connector = new Connector({
    dataDir: dir,
    host: { note: () => ({}), holds: () => new Map(), home: () => HOME },
    raiseCard: () => {},
    reviseCard: () => {},
    withdrawCard: () => {},
  });
  connector.bind(async (channel, args, window) => {
    asked.push({ channel, args, ...(window ? { window } : {}) });
    if (channel === "inf:devices:list") return DEVICES;
    if (channel === "inf:window:run") return { ran: true };
    const where = window?.deviceId ?? "home";
    if (channel === "inf:settings:appearance:get") return looks.get(where);
    if (channel === "inf:settings:appearance:set") {
      looks.set(where, args[0] as Appearance);
      return args[0];
    }
    throw new Error(`unstood channel ${channel}`);
  });
  return connector;
}

const rpc = (id: number, method: string, params: unknown = {}) =>
  JSON.stringify({ jsonrpc: "2.0", id, method, params });

async function connected(abilities: ConnectorAbility[] = ["screens"]): Promise<Connector> {
  const connector = open();
  await connector.handle("kiosk", rpc(1, "tools/list"));
  connector.allow("kiosk", [
    { name: "abilities", values: abilities, changed: true },
    { name: "grants", values: [], changed: true },
  ]);
  return connector;
}

async function call(connector: Connector, name: string, args: unknown) {
  const out = JSON.parse(
    await connector.handle("kiosk", rpc(2, "tools/call", { name, arguments: args })),
  );
  const result = out.result ?? out.error;
  const text = String(result.content?.[0]?.text ?? result.message);
  return result.isError === true || out.error !== undefined
    ? { refused: text }
    : (JSON.parse(text) as Record<string, unknown>);
}

const zoom = (connector: Connector, args: unknown) => call(connector, "zoom", args);

const sets = () => asked.filter((one) => one.channel === "inf:settings:appearance:set");

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "infinitary-connector-zoom-"));
  asked = [];
  looks = new Map([
    ["home", { ...DEFAULT_APPEARANCE }],
    ["dev-air", { ...DEFAULT_APPEARANCE, theme: "light", size: 110 }],
  ]);
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("the zoom tool", () => {
  it("is served and runs only with the screens ability, and describes each argument with an example", async () => {
    const without = await connected(["read"]);
    const plain = JSON.parse(await without.handle("kiosk", rpc(3, "tools/list")));
    expect(plain.result.tools.map((one: { name: string }) => one.name)).not.toContain("zoom");
    expect(await zoom(without, { machine: "MacBook Air", zoom: 150 })).toEqual({
      refused: "kiosk was not allowed to screens; zoom is in that ability",
    });
    expect(asked).toEqual([]);
    const connector = await connected();
    const listed = JSON.parse(await connector.handle("kiosk", rpc(3, "tools/list")));
    const tool = listed.result.tools.find((one: { name: string }) => one.name === "zoom");
    expect(tool.inputSchema.required).toEqual(["machine"]);
    expect(Object.keys(tool.inputSchema.properties)).toEqual(["machine", "zoom"]);
    expect(tool.description).toContain('{"machine": "macbook"}');
    expect(tool.description).toContain('{"machine": "macbook", "zoom": 125}');
    expect(tool.description).toContain('{"machine": "macbook", "zoom": "larger"}');
    expect(tool.description).toContain("too small to read, larger is one step up");
  });

  it("with no zoom, answers this computer's zoom and the zooms it takes, by either of its names", async () => {
    const connector = await connected();
    expect(await zoom(connector, { machine: "office mac MINI" })).toEqual({
      machine: "Office Mac mini",
      zoom: 100,
      zooms: [80, 90, 100, 110, 125, 150],
    });
    expect(await zoom(connector, { machine: "studio-mini" })).toMatchObject({ zoom: 100 });
    expect(sets()).toEqual([]);
    expect(asked.every((one) => one.window === undefined)).toBe(true);
  });

  it("sets this computer's own Size, keeping the rest of its look", async () => {
    const connector = await connected();
    expect(await zoom(connector, { machine: "Office Mac mini", zoom: 125 })).toEqual({
      machine: "Office Mac mini",
      zoom: 125,
      was: 100,
    });
    expect(sets()).toEqual([
      {
        channel: "inf:settings:appearance:set",
        args: [{ theme: "dark", size: 125, washStrength: 40, showCrewModelNames: true }],
      },
    ]);
  });

  it("asks another computer's own window, one step larger from the Size it has there", async () => {
    const connector = await connected();
    const window = { deviceId: "dev-air", name: "MacBook Air", action: "window-size" };
    expect(await zoom(connector, { machine: "macbook air", zoom: "larger" })).toEqual({
      machine: "MacBook Air",
      zoom: 125,
      was: 110,
    });
    const read = { ...DEFAULT_APPEARANCE, theme: "light", size: 110 };
    expect(asked.filter((one) => one.channel.startsWith("inf:settings:"))).toEqual([
      { channel: "inf:settings:appearance:get", args: [], window },
      {
        channel: "inf:settings:appearance:set",
        args: [{ ...read, size: 125 }],
        window: { ...window, read },
      },
    ]);
    expect(looks.get("home")?.size).toBe(100);
  });

  it("steps smaller and back to 100, and asks nothing when the window is already there", async () => {
    const connector = await connected();
    expect(await zoom(connector, { machine: "MacBook Air", zoom: "smaller" })).toMatchObject({
      zoom: 100,
      was: 110,
    });
    expect(await zoom(connector, { machine: "MacBook Air", zoom: "reset" })).toEqual({
      machine: "MacBook Air",
      zoom: 100,
      was: 100,
    });
    looks.set("dev-air", { ...DEFAULT_APPEARANCE, size: 150 });
    expect(await zoom(connector, { machine: "MacBook Air", zoom: "larger" })).toMatchObject({
      zoom: 150,
      was: 150,
    });
    expect(sets()).toHaveLength(1);
  });

  it("refuses a phone, a computer that only runs work, a name it does not know and a zoom it lacks, in words", async () => {
    const connector = await connected();
    expect(await zoom(connector, { machine: "Field iPhone", zoom: "larger" })).toEqual({
      refused:
        "Field iPhone is a phone or tablet: its words follow its own text size setting, and Infinitary keeps no zoom there.",
    });
    expect(await zoom(connector, { machine: "Build box" })).toEqual({
      refused:
        "Build box only runs work: it shows no Infinitary window of this first mate, so it has no zoom here. Infinitary's window is on Office Mac mini, MacBook Air.",
    });
    expect(await zoom(connector, { machine: "Kitchen iMac" })).toEqual({
      refused:
        "No computer is named Kitchen iMac. Infinitary's window is on Office Mac mini, MacBook Air.",
    });
    expect(await zoom(connector, { machine: "MacBook Air", zoom: 120 })).toEqual({
      refused: "zoom: zoom takes 80, 90, 100, 110, 125 or 150, or larger, smaller or reset",
    });
    expect(sets()).toEqual([]);
  });
});

describe("Let programs zoom your windows", () => {
  const file = () => join(dir, "connector", "connector.json");

  it("refuses every zoom while off, asking no window, and keeps off across a restart", async () => {
    const connector = await connected();
    connector.store.setZoomOn(false);
    expect(JSON.parse(readFileSync(file(), "utf8")).zoomOff).toBe(true);
    const again = open();
    expect(again.store.zoomOn()).toBe(false);
    asked = [];
    expect(await zoom(again, { machine: "MacBook Air", zoom: 150 })).toEqual({
      refused:
        "Letting programs zoom Infinitary's windows is off in Settings, Integrations, Connected services: Let programs zoom your windows. Only the person turns it on.",
    });
    expect(asked).toEqual([]);
  });

  // The review of FORK-867: the switch stops every program's zoom, the size keys' window commands included.
  it("refuses window_run's size commands while off, in the zoom tool's words, and runs them while on", async () => {
    const connector = await connected(["screens", "commands"]);
    connector.store.setZoomOn(false);
    const off = await zoom(connector, { machine: "MacBook Air" });
    for (const command of ["size.larger", "size.smaller", "size.reset"])
      expect(await call(connector, "window_run", { command, screen: "MacBook Air" })).toEqual(off);
    expect(asked).toEqual([]);
    connector.store.setZoomOn(true);
    const larger = { command: "size.larger", screen: "MacBook Air" };
    expect(await call(connector, "window_run", larger)).toEqual({ ...larger, ran: "yes" });
    expect(asked.map((one) => one.channel)).toEqual(["inf:window:run"]);
  });

  it("is on for a file from before the switch, and an edit to the file turns it", async () => {
    const connector = await connected();
    const before = JSON.parse(readFileSync(file(), "utf8"));
    expect(before).not.toHaveProperty("zoomOff");
    expect(connector.store.zoomOn()).toBe(true);
    writeFileSync(file(), JSON.stringify({ ...before, zoomOff: true }));
    expect(connector.store.zoomOn()).toBe(false);
    connector.store.setZoomOn(true);
    expect(JSON.parse(readFileSync(file(), "utf8"))).not.toHaveProperty("zoomOff");
  });
});

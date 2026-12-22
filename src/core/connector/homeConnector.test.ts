import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEFAULT_APPEARANCE } from "@shared/preferences";
import { afterEach, beforeEach, expect, it } from "vitest";
import { cardTableRecord } from "../../../tests/helpers/connectorRecord";
import type { BrowserViewer } from "../browser/browserViews";
import { startHomeConnector } from "./homeConnector";

/**
 * FORK-862, the captain: "the screens tool to take arguments so that you can
 * supply, for example, a machine name"; FORK-867's zoom takes one the same
 * way. Both find the first mate's own computer by the name the person chose
 * or its own (docs/screens.md). This starts the home's connector as the core
 * does, so its own name reaches both tools through the wiring itself.
 */

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "infinitary-home-connector-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const rpc = (id: number, method: string, params: unknown = {}) =>
  JSON.stringify({ jsonrpc: "2.0", id, method, params });

it("finds this computer's window by its own name in screens and zoom", async () => {
  const { connector, screens } = startHomeConnector({
    dataDir: dir,
    note: () => ({}),
    record: cardTableRecord(() => []),
    cards: {
      reviseBody: () => {},
      hostCards: { raiseHostCard: () => {}, withdrawHostCard: () => {} },
    },
    activity: () => {},
    integrations: { connectorsThrough: () => {}, changed: () => {} },
    consent: { setConnectorConsent: () => {} },
    settings: { getAdminProgramsOn: () => true, setAdminProgramsOn: () => {} },
    emit: () => {},
    screens: {
      devices: () => [],
      homeName: () => "Office Mac mini",
      ownName: "office-mini",
      now: () => 1_797_000_000_000,
    },
    style: () => "",
  });
  connector.bind(async (channel) => {
    if (channel === "inf:settings:appearance:get") return { ...DEFAULT_APPEARANCE, size: 125 };
    throw new Error(`unstood channel ${channel}`);
  });
  const window: BrowserViewer = { show: () => {}, onGone: () => {} };
  screens.shown(window, undefined, { screen: "window-a", card: "card-release", visible: true });
  await connector.handle("kiosk", rpc(1, "tools/list"));
  connector.allow("kiosk", [
    { name: "abilities", values: ["screens"], changed: true },
    { name: "grants", values: [], changed: true },
  ]);
  const call = async (name: string, args: object) => {
    const out = JSON.parse(
      await connector.handle("kiosk", rpc(2, "tools/call", { name, arguments: args })),
    );
    return JSON.parse(out.result.content[0].text);
  };

  const found = (await call("screens", { machine: "office-mini" })).screens;
  expect(found.map((one: { screen: string; on: string }) => [one.screen, one.on])).toEqual([
    ["window-a", "Office Mac mini"],
  ]);
  expect(await call("zoom", { machine: "office-mini" })).toMatchObject({
    machine: "Office Mac mini",
    zoom: 125,
  });
});

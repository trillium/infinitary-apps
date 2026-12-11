import { describe, expect, it } from "vitest";
import {
  type DeviceUpdateNudgeFacts,
  deviceUpdateActions,
  deviceUpdateBody,
  parseUpdateComputerArg,
  sourceMatchCard,
  updateComputerArg,
} from "./deviceUpdateNudge";

// FORK-182: the captain's phone presses Update it, so a computer this one updates over the
// connection carries the host op, and one that needs a password, a command or a package line
// keeps the open effect only the Mac's Devices page runs.
const facts = (over: Partial<DeviceUpdateNudgeFacts> = {}): DeviceUpdateNudgeFacts => ({
  deviceId: "m1studio1",
  name: "m1studio1",
  system: "macos",
  other: { app: "0.8.16", takesWork: true, updateBy: "connection" },
  homeApp: "0.8.17",
  ...over,
});

const pressed = (over?: Partial<DeviceUpdateNudgeFacts>) =>
  deviceUpdateActions(facts(over)).find((action) => action.default)?.effect;

describe("the computer's update card, from any view", () => {
  it("runs Update it on the home for a computer updated over the connection", () => {
    expect(pressed()).toEqual({ kind: "host", op: "update-computer", arg: "m1studio1" });
  });

  it("runs Update now, which waits for no running work, once the save's limit let the update go", () => {
    expect(pressed({ letGo: ["Fix the footer"] })).toEqual({
      kind: "host",
      op: "update-computer",
      arg: "now:m1studio1",
    });
  });

  it.each([
    ["Remote Login", { remoteLogin: "me@mini.local" }],
    ["its Linux package", { system: "linux" as const, systemPackage: true as const }],
    ["a package install order", { packageOrder: true as const }],
    ["a package line by hand", { packageLine: "sudo apt install infinitary" }],
    ["a command", { other: { app: "0.8.1", takesWork: true, updateBy: "command" as const } }],
    ["a password asked here", { askedHere: true }],
  ])("keeps the open effect for a computer that needs %s", (_why, over) => {
    expect(pressed(over)?.kind).toBe("open");
  });

  it("offers nothing to press for a computer a newer Infinitary is installed on", () => {
    expect(deviceUpdateActions(facts({ system: "windows" })).map((action) => action.label)).toEqual(
      ["Got it"],
    );
  });

  it("names this computer, where the answer is given, once the click's update asked something", () => {
    const asked = "can only be given on";
    expect(deviceUpdateBody(facts({ askedHere: true }))).toContain(asked);
    expect(deviceUpdateBody(facts())).not.toContain(asked);
  });

  it("carries Match as the host op, and the open form once its update asked something", () => {
    const card = { deviceId: "mac-mini", device: "Mac mini", commit: "c".repeat(40) };
    expect(sourceMatchCard(card).actions[0]?.effect).toEqual({
      kind: "host",
      op: "update-computer",
      arg: "mac-mini",
    });
    expect(sourceMatchCard({ ...card, askedHere: true }).actions[0]?.effect).toEqual({
      kind: "open",
      target: "devices",
      update: "mac-mini",
    });
  });

  it("reads the computer and Update now back from the op's argument", () => {
    expect(parseUpdateComputerArg(updateComputerArg("m1studio1", false))).toEqual({
      deviceId: "m1studio1",
      now: false,
    });
    expect(parseUpdateComputerArg(updateComputerArg("m1studio1", true))).toEqual({
      deviceId: "m1studio1",
      now: true,
    });
  });
});

import { describe, expect, it } from "vitest";
import { wordsPassOrigin } from "./wordsAuthority";
import { wordsSettingsLines } from "./wordsSettingsActions";

/**
 * The wake-up seat's tick in the first mate's own settings act
 * (docs/connector.md, "The wake-up seat"): the captain's typed words turn it
 * through `connector-allowed`, as their click in Settings does.
 */
describe("the wake-up seat's tick on the first mate's connector-allowed line", () => {
  const line = wordsSettingsLines["connector-allowed"];
  const reading = (over: Record<string, unknown>) =>
    line.readValue?.({
      connectors: [{ name: "zapier", paused: false, abilities: ["read"], grants: [], ...over }],
    }) ?? {};

  it("reads the seat only while it is on", () => {
    expect(reading({})).toEqual({
      services: [
        {
          name: "zapier",
          paused: false,
          abilities: ["read"],
          grants: [],
          asks: true,
          everything: false,
        },
      ],
    });
    expect(reading({ wakeUps: true })).toMatchObject({ services: [{ wakeUps: true }] });
  });

  it("undoes the tick to what stood, whether or not Allow everything is on", () => {
    const on = { args: ["zapier", { wakeUps: true }] };
    const off = { args: ["zapier", { wakeUps: false }] };
    expect(line.reverse?.(on, reading({}))).toEqual(off);
    expect(line.reverse?.(off, reading({ wakeUps: true }))).toEqual(on);
    // The seat is no tick of what the program may do, so its undo never turns Allow everything on.
    expect(line.reverse?.(on, reading({ everything: true }))).toEqual(off);
  });

  it("tells the first mate the tick, and never runs on words that came through a program", () => {
    expect(line.line).toContain("{wakeUps}");
    const refused = wordsPassOrigin(
      { kind: "connector", service: "zapier" },
      "connector-allowed",
      ["app"],
      () => true,
    );
    expect(refused.ok).toBe(false);
  });
});

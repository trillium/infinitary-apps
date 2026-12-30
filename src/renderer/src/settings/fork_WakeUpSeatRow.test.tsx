import type { ConnectorServiceView } from "@shared/connector";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { WakeUpSeatRow } from "./fork_WakeUpSeatRow";

/**
 * The wake-up seat's switch (docs/connector.md, "The switch"): offered only
 * to a program that can both read and answer the wake-ups that would wait
 * for it, and saying which ticks one lacks.
 */

const service = (over: Partial<ConnectorServiceView> = {}): ConnectorServiceView => ({
  name: "duet",
  state: "connected",
  paused: false,
  abilities: ["read", "talk"],
  grants: [],
  picks: [],
  ...over,
});

const row = (over: Partial<ConnectorServiceView> = {}) =>
  renderToStaticMarkup(<WakeUpSeatRow service={service(over)} onTick={() => {}} />);

const NEEDS =
  "To turn this on, tick “Read your cards, tasks and conversation” and “Talk to your first mate and your crew” for duet.";

describe("the wake-up seat's switch", () => {
  it("is offered to a program that reads and talks, with no line about ticks", () => {
    const html = row();
    expect(html).not.toContain("disabled");
    expect(html).not.toContain("data-connector-wake-ups-needs");
  });

  it.each([
    ["read", ["talk", "notes"]],
    ["talk", ["read", "answer"]],
    ["both", ["run"]],
  ] as const)("is disabled without %s, and names both ticks", (_lacking, abilities) => {
    const html = row({ abilities: [...abilities] });
    expect(html).toMatch(/<input[^>]*disabled=""/);
    expect(html).toContain(NEEDS);
  });

  it("is offered under Allow everything, whatever the program's own ticks", () => {
    const html = row({ abilities: [], everything: true });
    expect(html).not.toContain("disabled");
    expect(html).not.toContain("data-connector-wake-ups-needs");
  });

  it("is disabled for a paused program, whose row already says why", () => {
    const html = row({ paused: true });
    expect(html).toMatch(/<input[^>]*disabled=""/);
    expect(html).not.toContain("data-connector-wake-ups-needs");
  });

  it("stays enabled while it is on, so it can always be switched off", () => {
    const html = row({ abilities: ["read"], wakeUps: true });
    expect(html).toMatch(/<input[^>]*checked=""/);
    expect(html).not.toMatch(/<input[^>]*disabled/);
  });
});

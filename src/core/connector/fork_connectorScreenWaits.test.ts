import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { CardSearchAnswer } from "@shared/cardSearch";
import { CONNECTOR_ABILITIES } from "@shared/connector";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { screenWaits } from "../orchestrator/fork_screenLockWords";
import { Connector } from "./connector";

/**
 * Intent (FORK-1935 and its review): only point-and-click steps take a screen
 * lock, and the guide walks the captain's screen steps from the connector's
 * card rows, so every row, search row and card read carries a step's input,
 * and a pointer step waiting for its screen names the card that holds it, as
 * the window does while Show screen steps is on.
 */

const microphone = {
  id: "card-microphone",
  title: "Allow the microphone for Handy",
  body: "<p>Turn on Handy's microphone in Privacy &amp; Security.</p>",
  offerId: "o1",
  lifecycleId: "l1",
  status: "ready",
  createdAt: 1002,
  taskId: "task-handy",
  actions: [
    { id: "done", label: "Done", default: true },
    { id: "decline", label: "Decline" },
  ],
  screenStep: {
    where: "MacBook",
    kind: "privacy-switch" as const,
    input: "pointer" as const,
    open: "x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone",
    whyOnlyYou: "Only you can turn on a privacy switch.",
  },
};
const dialog = {
  ...microphone,
  id: "card-ci-dialog",
  title: "Approve the macOS dialog for the ci user",
  body: "<p>Approve the ci user's macOS dialog.</p>",
  createdAt: 1003,
  taskId: "task-ci-user",
  screenStep: {
    where: "macbook",
    kind: "by-hand" as const,
    input: "pointer" as const,
    whyOnlyYou: "Only you can answer a macOS dialog.",
  },
};

let dir: string;
let lockOn: boolean;
const cards = [microphone, dialog];
const searchAnswer: CardSearchAnswer = {
  cards: [...cards].reverse().map((one) => ({
    id: one.id,
    title: one.title,
    status: "open",
    from: "crewmate",
    created: one.createdAt,
    updated: one.createdAt,
    offerId: one.offerId,
    lifecycleId: one.lifecycleId,
    screenStep: one.screenStep,
  })),
};

/** The tasks the cards belong to, in two projects, as the board answers. */
const board = {
  tasks: [
    { id: "task-handy", key: "HANDY-4", projectId: "p-handy", title: "Dictate into Handy" },
    {
      id: "task-ci-user",
      key: "CI-12",
      projectId: "p-ci",
      title: "Give the ci user its own login",
    },
  ],
};

/** A connected program; with `project`, a client the captain limited to that project. */
async function guide(
  project?: string,
): Promise<(name: string, args: object) => Promise<Record<string, unknown>>> {
  const connector = new Connector({
    dataDir: dir,
    host: {
      note: () => ({}),
      holds: () => new Map(),
      screenWaits: () => screenWaits(cards, { home: () => "Desk", lockOn: () => lockOn }),
    },
    raiseCard: () => {},
    withdrawCard: () => {},
  });
  connector.bind(async (channel, args) => {
    if (channel === "inf:cards:list") return cards;
    if (channel === "inf:tasks:board") return board;
    if (channel === "inf:cards:search") {
      // The core finds a client's search only among its project's open cards.
      const within = (args[0] as { within?: { open: string[] } }).within;
      return within
        ? { cards: searchAnswer.cards.filter((one) => within.open.includes(one.id)) }
        : searchAnswer;
    }
    throw new Error(`unstood channel ${channel}`);
  });
  await connector.handle("guide", JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }));
  connector.allow("guide", [
    { name: "abilities", values: [...CONNECTOR_ABILITIES], changed: true },
    { name: "grants", values: [], changed: true },
  ]);
  if (project) connector.tick("guide", { project });
  return async (name, args) => {
    const out = JSON.parse(
      await connector.handle(
        "guide",
        JSON.stringify({
          jsonrpc: "2.0",
          id: 2,
          method: "tools/call",
          params: { name, arguments: args },
        }),
      ),
    );
    expect(out.result?.isError, out.result?.content?.[0]?.text).toBeUndefined();
    return JSON.parse(out.result.content[0].text);
  };
}

const stepsOf = (rows: unknown) =>
  Object.fromEntries(
    (rows as { id: string; screen_step: unknown }[]).map((one) => [one.id, one.screen_step]),
  );

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "infinitary-connector-"));
  lockOn = true;
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("a screen step as the guide reads it", () => {
  it("names the card holding a waiting pointer step's screen in every row, search row and card read", async () => {
    const read = await guide();
    const waiting = {
      where: "macbook",
      kind: "by-hand",
      input: "pointer",
      why_only_you: "Only you can answer a macOS dialog.",
      waits_for: "card-microphone",
    };
    const holding = {
      where: "MacBook",
      kind: "privacy-switch",
      input: "pointer",
      open: "x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone",
      why_only_you: "Only you can turn on a privacy switch.",
    };
    expect(stepsOf((await read("cards", {})).cards)).toEqual({
      "card-microphone": holding,
      "card-ci-dialog": waiting,
    });
    expect(stepsOf((await read("cards", { filter: { screen_step: true } })).cards)).toEqual({
      "card-microphone": holding,
      "card-ci-dialog": waiting,
    });
    expect((await read("card", { card: "card-ci-dialog" })).screen_step).toEqual(waiting);
  });

  // The review of FORK-1935: the holding card may be another project's, whose id a client
  // of one project never reads.
  it("names no holder to a client of one project, though its step waits", async () => {
    const read = await guide("p-ci");
    const step = {
      where: "macbook",
      kind: "by-hand",
      input: "pointer",
      why_only_you: "Only you can answer a macOS dialog.",
    };
    expect(stepsOf((await read("cards", {})).cards)).toEqual({ "card-ci-dialog": step });
    expect(stepsOf((await read("cards", { filter: { screen_step: true } })).cards)).toEqual({
      "card-ci-dialog": step,
    });
    expect((await read("card", { card: "card-ci-dialog" })).screen_step).toEqual(step);
  });

  it("names no wait while Show screen steps is off, since the window then holds nothing back", async () => {
    lockOn = false;
    const read = await guide();
    expect((await read("card", { card: "card-ci-dialog" })).screen_step).toEqual({
      where: "macbook",
      kind: "by-hand",
      input: "pointer",
      why_only_you: "Only you can answer a macOS dialog.",
    });
  });
});

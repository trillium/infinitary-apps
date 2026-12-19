import { rmSync } from "node:fs";
import type { Card } from "@shared/cards";
import type { Through } from "@shared/through";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fakeHost, quotaFixture } from "../../tests/helpers/bootedCore";
import { scratchDir } from "../../tests/helpers/scratchDirs";
import { readCardPress } from "./connector/cardPress";
import { type Core, startCore } from "./index";
import { citedWordsForAct } from "./orchestrator/captainOverrides";
import { createAppTools } from "./pi/appTools";
import { catalogRefreshesSettled } from "./pi/modelRuntime";
import type { CardStore } from "./storage/cardStore";

/**
 * FORK-737 part 3, whole core: the captain's cited words press a declared
 * button on an open card as their click. The press leaves the card closed,
 * records the choice as from their words, reads a danger button back before
 * it runs, and answers a stale version with the card as it is now.
 */
describe("the captain's words press a card's button, driven through the whole core", () => {
  let userDataDir: string;
  let core: Core;
  let seq = 1;

  beforeAll(async () => {
    userDataDir = scratchDir("infinitary-card-press-");
    process.env.PI_OFFLINE = "1";
    quotaFixture("infinitary-card-press-quota-", []);
    core = await startCore({ ...fakeHost(userDataDir).host });
  }, 60_000);

  afterAll(async () => {
    await core?.dispose();
    await core?.services.workspace.poolSettled();
    await core?.services.workspace.deletionsSettled();
    await catalogRefreshesSettled();
    rmSync(userDataDir, { recursive: true, force: true });
    delete process.env.INFINITARY_QUOTA_FIXTURE_DIR;
  });

  const cards = () => core.services.supervisor.cards;
  const put = (card: Card | Record<string, unknown>): string =>
    core.services.supervisor.addFirstmateCard({ body: "<p>Choose.</p>", ...card } as never);
  const versionOf = (id: string) => {
    const shown = cards().shown(id);
    return `${shown?.offerId ?? ""}/${shown?.lifecycleId ?? ""}`;
  };

  // The real citation and press path, as the first mate's seat builds it.
  const tool = (mark: Through | undefined = undefined, holds: string[] = []) => {
    const found = createAppTools({
      dispatch: core.dispatch,
      actor: () => ({ kind: "firstmate", wake: "captain" }),
      connectorHolds: (_service, kind) => holds.includes(kind),
      wordsSeq: () => seq,
      words: (cite) =>
        citedWordsForAct(
          {
            canCreate: false,
            asked: ["yes, press it"],
            typed: true,
            seq,
            throughs: () => [mark],
          },
          cite,
          { typedWordsFor: () => ({ ok: false, text: "no saved words here" }) },
          true,
        ),
      press: (value, words) =>
        readCardPress(
          {
            gate: {
              cards: cards(),
              options: { tasks: core.services.tasks },
            },
            showOpenCard: (id) => cards().showOpenCard(id),
            holds: (_service, kind) => holds.includes(kind),
          },
          value,
          words,
        ),
    }).find((each) => each.name === "app_change");
    if (!found) throw new Error("Missing app_change");
    return async (value: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
      (
        await found.run({
          action: "card-press",
          value,
          evidence: "yes, press it",
          from: "turn",
          ...extra,
        })
      ).text;
  };

  const observed = (id: string) =>
    (
      (cards() as unknown as { host: { cardStore: CardStore } }).host.cardStore.observations(
        id,
      ) as { kind: string; payload: Record<string, unknown> }[]
    ).filter((one) => one.kind === "action");

  it("presses the button, closes the card and records the press as from their words", async () => {
    const id = put({ id: "press-ok", title: "Go on?", actions: [{ id: "go", label: "Go on" }] });
    const answer = await tool()({ card: id, version: versionOf(id), button: "go" });
    expect(JSON.parse(answer)).toMatchObject({
      action: "card-press",
      onYourWords: true,
      pressed: "Go on",
    });
    expect(cards().shown(id)).toBeUndefined();
    expect(observed(id).at(-1)?.payload).toMatchObject({
      actionId: "go",
      fromWords: { from: "turn", screen: "the window" },
    });
  });

  it("answers a card read at another version with the card as it is now and presses nothing", async () => {
    const id = put({ id: "press-stale", title: "Stale?", actions: [{ id: "go", label: "Go on" }] });
    const answer = await tool()({ card: id, version: "old/old", button: "go" });
    expect(JSON.parse(answer)).toMatchObject({
      conflict: expect.stringContaining("redrawn"),
      card: { id, version: versionOf(id), buttons: expect.arrayContaining(["go"]) },
    });
    expect(cards().shown(id)).toBeDefined();
  });

  it("refuses a button that goes with typed fields and brings its card to the front", async () => {
    // Only the app's own cards carry a host effect, so the card stack is read
    // through the checker with the card the app would draw.
    const shown: string[] = [];
    const card = {
      id: "ask-keep",
      title: "Keep a secret",
      body: "<p>Keep it.</p>",
      offerId: "o1",
      lifecycleId: "l1",
      author: "host",
      actions: [{ id: "keep", label: "Keep", effect: { kind: "host", op: "secrets-keep" } }],
    };
    const read = readCardPress(
      {
        gate: {
          cards: { shown: () => card, runs: { answerable: () => [] } },
          options: { tasks: core.services.tasks },
        } as never,
        showOpenCard: (id) => shown.push(id),
        holds: () => true,
      },
      { card: "ask-keep", version: "o1/l1", button: "keep" },
      { words: "keep it", from: "turn", screen: { kind: "window" } },
    );
    expect(read).toMatchObject({ ok: false, text: expect.stringContaining("needs the captain") });
    expect(shown).toEqual(["ask-keep"]);
  });

  it("reads a danger button back and presses it only on a newer typed yes", async () => {
    const id = put({
      id: "press-danger",
      title: "Wipe it?",
      actions: [{ id: "wipe", label: "Wipe", danger: true }],
    });
    const run = tool();
    const value = { card: id, version: versionOf(id), button: "wipe" };
    seq = 5;
    const first = JSON.parse(await run(value));
    expect(first.say).toContain('Press "Wipe" on the card "Wipe it?"');
    expect(cards().shown(id)).toBeDefined();
    // A yes no newer than the readback runs nothing.
    const same = JSON.parse(await run(value, { readback: first.readback }));
    expect(same.readback).toBeDefined();
    expect(cards().shown(id)).toBeDefined();
    seq = 6;
    const done = JSON.parse(await run(value, { readback: same.readback }));
    expect(done.pressed).toBe("Wipe");
    expect(cards().shown(id)).toBeUndefined();
  });

  it("presses through a connected program's words only with every tick the button needs", async () => {
    const id = put({
      id: "press-program",
      title: "Wipe it too?",
      actions: [{ id: "wipe", label: "Wipe", danger: true }],
    });
    const value = { card: id, version: versionOf(id), button: "wipe" };
    expect(await tool("connector:zapier", [])(value)).toContain("it holds no");
    expect(cards().shown(id)).toBeDefined();
    seq = 10;
    const run = tool("connector:zapier", ["danger"]);
    const read = JSON.parse(await run(value));
    seq = 11;
    await run(value, { readback: read.readback });
    expect(cards().shown(id)).toBeUndefined();
  });
});

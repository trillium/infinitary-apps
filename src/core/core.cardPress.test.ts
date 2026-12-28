import { rmSync } from "node:fs";
import type { HandoverOffer } from "@shared/actions";
import { ANYTHING_ELSE_ANSWER, type Card, FIRSTMATE_CARD_META } from "@shared/cards";
import { FSEVENTSD_RESTART_OP } from "@shared/hostOps";
import { logLines } from "@shared/logActions";
import type { Through } from "@shared/through";
import type { WordsPassed } from "@shared/wordsAuthority";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeHost, quotaFixture } from "../../tests/helpers/bootedCore";
import { SETTLE_MERGE } from "../../tests/helpers/crewHarness";
import { scratchDir } from "../../tests/helpers/scratchDirs";
import { LOCAL_CLIENT } from "./connection/connection";
import { TERMINAL_STEP_OP } from "@shared/terminalStep";
import { readCardPress } from "./connector/cardPress";
import type { CaptainInputPlace } from "./devices/captainPlaces";
import { type Core, startCore } from "./index";
import { openLogCard } from "./logLinks/openLog";
import { citedWordsForAct } from "./orchestrator/captainOverrides";
import { createAppTools } from "./pi/appTools";
import { catalogRefreshesSettled } from "./pi/modelRuntime";
import type { CardStore } from "./storage/cardStore";
import { seedTask } from "./tasks/seedTask";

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
  let spoken = "yes, press it";
  /** The computer or phone the words are typed on, as the first mate's turn keeps it. */
  let place: CaptainInputPlace | undefined;
  /** What a pressed button asked the captain's window to open. */
  let opened: { target?: string }[] = [];

  beforeAll(async () => {
    userDataDir = scratchDir("infinitary-card-press-");
    process.env.PI_OFFLINE = "1";
    quotaFixture("infinitary-card-press-quota-", []);
    core = await startCore({ ...fakeHost(userDataDir).host, webViewPage: () => "desk:47624" });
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
            asked: [spoken],
            typed: true,
            seq,
            throughs: () => [mark],
            place: () => place,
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
            windowTakes: async () => ({ ran: true, message: "" }),
          },
          value,
          words,
        ),
      openPressed: async (effect) => {
        opened.push(effect);
        return "opened";
      },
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

  // What the connected program holds, as the connector's own file keeps it: the press meets it again at the gate.
  const ticks = (abilities: string[], grants: string[]) => {
    const { store } = core.services.connector;
    store.ensure("zapier", { abilities: [], grants: [] });
    store.allow("zapier", abilities as never, grants as never);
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
    const read = await readCardPress(
      {
        gate: {
          cards: { shown: () => card, runs: { answerable: () => [] } },
          options: { tasks: core.services.tasks },
        } as never,
        showOpenCard: (id) => shown.push(id),
        holds: () => true,
        windowTakes: async () => ({ ran: false, message: "" }),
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
    ticks(["answer"], []);
    expect(await tool("connector:zapier", ["answer"])(value)).toContain("it holds no");
    expect(cards().shown(id)).toBeDefined();
    seq = 10;
    ticks(["answer"], ["danger"]);
    const run = tool("connector:zapier", ["answer", "danger"]);
    const read = JSON.parse(await run(value));
    seq = 11;
    const said = await run(value, { readback: read.readback });
    expect(said).toContain("pressed");
    expect(cards().shown(id)).toBeUndefined();
  });

  it("refuses a connected program's words with no answer ability, even for an ordinary button", async () => {
    const id = put({ id: "press-talk", title: "Plain?", actions: [{ id: "go", label: "Go on" }] });
    const value = { card: id, version: versionOf(id), button: "go" };
    ticks([], []);
    expect(await tool("connector:zapier", [])(value)).toContain("answer cards");
    expect(cards().shown(id)).toBeDefined();
    ticks(["answer"], []);
    const pressed = JSON.parse(await tool("connector:zapier", ["answer"])(value));
    expect(pressed.pressed).toBe("Go on");
    expect(cards().shown(id)).toBeUndefined();
  });

  it("presses with answers quoted from the cited words and refuses ones the words never said", async () => {
    const body =
      '<fieldset><legend>Which one?</legend><label><input type="radio" name="pick" value="a"> Option A</label><label><input type="radio" name="pick" value="b"> Option B</label></fieldset><label for="note">Note</label><textarea id="note" name="note"></textarea>';
    const id = put({
      id: "press-answers",
      title: "Pick one",
      body,
      actions: [{ id: "send", label: "Send" }],
    });
    const run = tool();
    const base = { card: id, version: versionOf(id), button: "send" };
    const invented = await run({
      ...base,
      answers: [
        { name: "pick", values: ["b"] },
        { name: "note", values: ["a lovely poem"] },
      ],
    });
    expect(invented).toContain("not in them");
    expect(cards().shown(id)).toBeDefined();
    const spoken = JSON.parse(
      await run({
        ...base,
        answers: [
          { name: "pick", values: ["b"] },
          { name: "note", values: ["yes, press it"] },
        ],
      }),
    );
    expect(spoken.pressed).toBe("Send");
    expect(observed(id).at(-1)?.payload).toMatchObject({ actionId: "send" });
  });

  it("refuses a button the card's own gate refuses, leaving the card up and saying only that", async () => {
    const id = put({
      id: "press-refused",
      title: "Settle it?",
      taskId: "missing-task",
      actions: [{ id: "toss", label: "Discard", effect: { kind: "settle", mode: "discard" } }],
    });
    const run = tool();
    const value = { card: id, version: versionOf(id), button: "toss" };
    seq = 20;
    const first = JSON.parse(await run(value));
    expect(first.say).toContain('Press "Discard"');
    seq = 21;
    const answer = await run(value, { readback: first.readback });
    // The card's own gate refused the press: the first mate hears the refusal alone.
    expect(answer).toContain("Nothing was pressed");
    expect(answer).not.toContain("onYourWords");
    expect(cards().shown(id)).toBeDefined();
  });

  const fake = (actions: Record<string, unknown>[], body = "<p>Go.</p>") => {
    const shown: string[] = [];
    const card = {
      id: "fake",
      title: "Fake",
      body,
      offerId: "o",
      lifecycleId: "l",
      author: "host",
      actions,
    };
    const host = (ran: boolean, holds = true) => ({
      gate: {
        cards: { shown: () => card, runs: { answerable: () => [] } },
        options: { tasks: core.services.tasks },
      } as never,
      showOpenCard: (id: string) => shown.push(id),
      holds: () => holds,
      windowTakes: async () => ({ ran, message: "no window" }),
    });
    return { shown, host };
  };
  const wordsOf = (screen: WordsPassed["screen"] = { kind: "window" }): WordsPassed => ({
    words: "press it",
    from: "turn",
    screen,
  });

  it("refuses an administrator's password button, bringing its card to the front", async () => {
    const { shown, host } = fake([
      { id: "fix", label: "Restart", effect: { kind: "host", op: FSEVENTSD_RESTART_OP } },
    ]);
    const read = await readCardPress(
      host(true),
      { card: "fake", version: "o/l", button: "fix" },
      wordsOf(),
    );
    expect(read).toMatchObject({ ok: false });
    expect(shown).toEqual(["fake"]);
  });

  // FORK-1293: with Card commands on, Run on opens where the step names, so the captain's typed words press it.
  const runOn = {
    id: "run",
    label: "Run on Studio",
    effect: {
      kind: "host" as const,
      op: TERMINAL_STEP_OP,
      arg: JSON.stringify({ task: "task-1", generation: 1, on: ["dev-studio"] }),
    },
  };

  it("lets the captain's typed words press Run on while Card commands is on, and never a connected program's", async () => {
    const { host } = fake([runOn]);
    const on = { ...host(true), cardCommandsOn: () => true };
    const press = { card: "fake", version: "o/l", button: "run" };
    expect(await readCardPress(on, press, wordsOf())).toMatchObject({ ok: true });
    expect(
      await readCardPress(on, press, wordsOf({ kind: "connector", service: "zapier" })),
    ).toMatchObject({ ok: false });
  });

  it("keeps Run on for the captain at the window when Card commands is off", async () => {
    const { shown, host } = fake([runOn]);
    const read = await readCardPress(
      host(true),
      { card: "fake", version: "o/l", button: "run" },
      wordsOf(),
    );
    expect(read).toMatchObject({ ok: false });
    expect(shown).toEqual(["fake"]);
  });

  it("refuses a page button when no window can open it and presses nothing", async () => {
    const { host } = fake([
      { id: "open", label: "Open settings", effect: { kind: "open", target: "settings" } },
    ]);
    const none = await readCardPress(
      host(false),
      { card: "fake", version: "o/l", button: "open" },
      wordsOf(),
    );
    expect(none).toMatchObject({ ok: false, text: expect.stringContaining("none can open it") });
    const there = await readCardPress(
      host(true),
      { card: "fake", version: "o/l", button: "open" },
      wordsOf(),
    );
    expect(there).toMatchObject({ ok: true });
  });

  it("reads a discard back naming the answers by their labels, and leaves a hidden field out", async () => {
    const { host } = fake(
      [{ id: "toss", label: "Discard", effect: { kind: "settle", mode: "discard" } }],
      '<fieldset><legend>Why?</legend><label><input type="radio" name="why" value="t-91ab"> Too slow</label><label><input type="radio" name="why" value="t-22cd"> Too big</label></fieldset><input type="hidden" name="trace" value="x-77">',
    );
    const read = await readCardPress(
      host(true),
      {
        card: "fake",
        version: "o/l",
        button: "toss",
        answers: [
          { name: "why", values: ["t-91ab"] },
          { name: ANYTHING_ELSE_ANSWER, values: ["try the simpler way"] },
        ],
      },
      { ...wordsOf(), words: "discard it, and try the simpler way" },
    );
    expect(read).toMatchObject({ ok: true, readback: expect.stringContaining("Why?: Too slow") });
    const said = (read as { readback: string }).readback;
    expect(said).toContain("your words: try the simpler way");
    expect(said).not.toContain("t-91ab");
    expect(said).not.toContain("x-77");
  });

  it("refuses a connected program's press of a button that sets what a program may do", async () => {
    const { host } = fake([
      {
        id: "allow",
        label: "Allow",
        effect: { kind: "host", op: "connector-allow", arg: "zapier" },
      },
    ]);
    const read = await readCardPress(
      host(true),
      { card: "fake", version: "o/l", button: "allow" },
      wordsOf({ kind: "connector", service: "zapier" }),
    );
    expect(read).toMatchObject({
      ok: false,
      text: expect.stringContaining("never press a button that sets"),
    });
  });

  it("checks a typed answer against the words it was read back for, and lets a number stay a number", async () => {
    const body =
      '<label for="why">Why</label><input id="why" name="why"><label for="n">How many</label><input id="n" name="n" type="number">';
    const id = put({
      id: "press-readback-answers",
      title: "Drop it?",
      body,
      actions: [{ id: "drop", label: "Drop", danger: true }],
    });
    const run = tool();
    const value = {
      card: id,
      version: versionOf(id),
      button: "drop",
      answers: [
        { name: "why", values: ["too slow"] },
        { name: "n", values: ["5"] },
      ],
    };
    seq = 30;
    spoken = "drop it, why: too slow";
    const first = JSON.parse(await run(value));
    expect(first.say).toContain("Why: too slow");
    // The yes quotes none of the answer; the readback's own words do.
    seq = 31;
    spoken = "yes";
    const done = JSON.parse(await run(value, { readback: first.readback }));
    expect(done.pressed).toBe("Drop");
    spoken = "yes, press it";
  });

  it("keeps the quoted answer when the card is redrawn between the readback and the yes", async () => {
    const body = '<label for="why">Why</label><input id="why" name="why">';
    const make = (note = "") =>
      put({
        id: "press-redrawn",
        title: "Drop it?",
        body: body + note,
        actions: [{ id: "drop", label: "Drop", danger: true }],
      });
    const id = make();
    const run = tool();
    const answers = [{ name: "why", values: ["too slow"] }];
    seq = 40;
    spoken = "drop it, why: too slow";
    const first = JSON.parse(
      await run({ card: id, version: versionOf(id), button: "drop", answers }),
    );
    // The card is redrawn, so the version the yes meets is a new one.
    make("<p>Now with more detail.</p>");
    seq = 41;
    spoken = "yes";
    const again = JSON.parse(
      await run(
        { card: id, version: versionOf(id), button: "drop", answers },
        { readback: first.readback },
      ),
    );
    expect(again, JSON.stringify(again)).toHaveProperty("readback");
    seq = 42;
    const done = JSON.parse(
      await run(
        { card: id, version: versionOf(id), button: "drop", answers },
        { readback: again.readback },
      ),
    );
    expect(done.pressed).toBe("Drop");
    spoken = "yes, press it";
  });

  it("presses a merge by words, and a program's press is kept as the program's", async () => {
    const delivery = vi
      .spyOn(core.services.supervisor.facts, "taskDelivery")
      .mockReturnValue("local-only");
    seedTask(core.services.tasks, {
      id: "ship",
      title: "Ship it",
      status: "idle",
      worktreeDir: "/ship",
    });
    const settling = (
      core.services.supervisor.cardActions as unknown as {
        core: { settling: { settle: { reportCardSettle: (...args: unknown[]) => unknown } } };
      }
    ).core.settling.settle;
    const settled = vi.spyOn(settling, "reportCardSettle").mockResolvedValue(undefined as never);
    const id = put({
      id: "press-merge",
      title: "Merge it?",
      taskId: "ship",
      actions: [{ id: "go", label: "Merge", default: true, effect: SETTLE_MERGE }],
    });
    ticks(["answer"], []);
    const value = { card: id, version: versionOf(id), button: "go" };
    expect(await tool("connector:zapier", ["answer"])(value)).toContain("holds no");
    expect(cards().shown(id)).toBeDefined();
    ticks(["answer"], ["merge"]);
    const pressed = JSON.parse(await tool("connector:zapier", ["answer", "merge"])(value));
    expect(pressed.pressed).toBe("Merge");
    expect(observed(id).at(-1)?.payload).toMatchObject({
      actionId: "go",
      fromWords: { screen: "connector zapier" },
    });
    // The card's resolution names the program that spoke, not a click in the window.
    const store = (cards() as unknown as { host: { cardStore: CardStore } }).host.cardStore;
    expect(store.resolutionOf(id)?.through).toBe("connector:zapier");
    // The press asked the host to settle task ship by merge; the stand-in keeps the test off its real repository.
    expect(settled).toHaveBeenCalledTimes(1);
    // A local-only task merges by landing; a discard would pass "discard" here.
    expect(settled.mock.calls[0]?.slice(0, 2)).toEqual(["ship", "land"]);
    delivery.mockRestore();
    settled.mockRestore();
  });

  it("hands a Secrets approval pressed by words to the home's secrets decision exactly once", async () => {
    // The stand-in replaces the whole decision, where the home asks its own system confirmation;
    // that confirmation is not reached here and stays unproven.
    const decide = vi.fn(async () => {});
    core.services.supervisor.hostOps.setSecretsDecision(decide);
    const cardId = "card-secrets-by-words";
    core.services.supervisor.cards.hostCards.raiseHostCard({
      id: cardId,
      title: "Allow this use of your secrets?",
      body: "<p>Give the staging key to the checked recipient once?</p>",
      meta: FIRSTMATE_CARD_META,
      actions: [
        {
          id: "allow",
          label: "Allow once",
          effect: { kind: "host", op: "secrets-decision", arg: "offer-1" },
        },
      ],
    });
    const pressed = JSON.parse(
      await tool()({ card: cardId, version: versionOf(cardId), button: "allow" }),
    );
    expect(pressed.pressed).toBe("Allow once");
    expect(decide).toHaveBeenCalledExactlyOnceWith("offer-1", undefined);
  });

  // Intent: the captain's ask that the log open on each device they read from with no link made by
  // hand. A press by words reaches the host from the first mate, so without the words' own device the
  // link would be filed as this computer's and replace the one it had.
  describe("Open the log, pressed by words", () => {
    const raise = () => {
      const offer = logLines["open-log"].offer({}, { links: [], page: "desk:47624" });
      const card = openLogCard(offer as HandoverOffer);
      cards().hostCards.raiseHostCard(card);
      return card.id;
    };
    const press = (card: string) => tool()({ card, version: versionOf(card), button: "open-log" });
    const named = () => core.services.logs.links.view().links.map((link) => link.name);
    beforeEach(() => {
      opened = [];
    });
    afterEach(() => {
      place = undefined;
    });

    it("makes the link of the computer the words were typed on, and leaves this computer's", async () => {
      const { links, passes } = core.services.logs;
      links.make("Studio", LOCAL_CLIENT);
      place = { kind: "computer", id: "mb-1", name: "MacBook" };
      const answer = await press(raise());
      expect(JSON.parse(answer)).toMatchObject({ pressed: "Open the log", window: "opened" });
      const { address } = (opened[0] as { cardPage: { address: string } }).cardPage;
      const pass = address.split("#open=")[1] ?? "";
      expect(passes.swap(pass)).not.toBeNull();
      expect(named().sort()).toEqual(["MacBook", "Studio"]);
      expect(answer).not.toContain(pass);
    });

    it("refuses words typed on a phone, which opens a page only from its own press, and stays up", async () => {
      const before = named();
      place = { kind: "phone", name: "iPhone" };
      const id = raise();
      expect(await press(id)).toContain("presses Open the log there once");
      expect(cards().shown(id)).toBeDefined();
      expect(opened).toEqual([]);
      expect(named()).toEqual(before);
    });
  });

  it("counts a paused program as holding no tick", () => {
    ticks(["answer"], ["merge"]);
    const { connector } = core.services;
    expect(connector.holds("zapier", "merge")).toBe(true);
    connector.store.pause("zapier", true);
    expect(connector.holds("zapier", "answer")).toBe(false);
    expect(connector.holds("zapier", "merge")).toBe(false);
    connector.store.pause("zapier", false);
  });
});

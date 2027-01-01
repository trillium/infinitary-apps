import { rmSync } from "node:fs";
import type { ActionName } from "@shared/actions";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { fakeHost, quotaFixture } from "../../tests/helpers/bootedCore";
import { scratchDir } from "../../tests/helpers/scratchDirs";
import { keepsConversations } from "./claude/fork_keptSwitch";
import { type Core, startCore } from "./index";
import { createAppTools } from "./pi/appTools";
import { catalogRefreshesSettled } from "./pi/modelRuntime";

// This file is not about the utility-QoS clamp, so what the product spawns
// runs at this run's own priority (tests/helpers/unclampedQos.ts).
vi.mock("./utilityQos", async (importOriginal) =>
  (await import("../../tests/helpers/unclampedQos")).unclampedQos(importOriginal),
);

/**
 * The fork puts each feature asked for behind a setting on by default in every
 * home, and the first mate turns a setting for the captain as its Settings
 * switch does (core.settingsParity.test.ts holds the rest of that parity).
 * Each line here reads its switch on in a fresh home, turns it off and on
 * through app_change in the whole core, and leaves one Activity line a turn.
 */
describe("the fork's on-by-default switches, turned by the first mate through the whole core", () => {
  let userDataDir: string;
  let core: Core;

  beforeAll(async () => {
    userDataDir = scratchDir("infinitary-fork-switches-");
    process.env.PI_OFFLINE = "1";
    quotaFixture("infinitary-fork-switches-quota-", []);
    core = await startCore(fakeHost(userDataDir).host);
  }, 60_000);

  afterAll(async () => {
    await core?.dispose();
    await core?.services.workspace.poolSettled();
    await core?.services.workspace.deletionsSettled();
    await catalogRefreshesSettled();
    rmSync(userDataDir, { recursive: true, force: true });
    delete process.env.INFINITARY_QUOTA_FIXTURE_DIR;
  });

  const tool = (name: "app_change" | "app_state") => {
    const found = createAppTools({
      dispatch: core.dispatch,
      actor: () => ({ kind: "firstmate", wake: "captain" }),
    }).find((each) => each.name === name);
    if (!found) throw new Error(`Missing ${name}`);
    return found;
  };
  const operations = () => core.services.tasks.list().filter((task) => task.kind === "operation");
  /** Runs one action as the captain asked it; answers the Activity lines it left. */
  const asked = async (action: ActionName, value: Record<string, unknown>) => {
    const before = new Set(operations().map((task) => task.id));
    const answer = await tool("app_change").run({ action, value, evidence: "Please." });
    try {
      JSON.parse(answer.text);
    } catch {
      throw new Error(`${action} was refused: ${answer.text}`);
    }
    return {
      lines: operations()
        .filter((task) => !before.has(task.id))
        .map((task) => task.title),
    };
  };
  const appearance = () => core.dispatch("inf:settings:appearance:get", []);

  // FORK-745: the fork puts each feature asked for behind a setting on by default, and the
  // first mate turns a setting for the captain; this line turns the new count's own switch.
  it("reads the new count opening new cards on, and turns it off and on as its Settings switch does", async () => {
    const line = async () =>
      JSON.parse((await tool("app_state").run({ area: "appearance" })).text).find(
        (each: { action: string }) => each.action === "new-opens-cards",
      ).current;
    const was = await appearance();
    expect(await line()).toEqual({ on: true });
    const off = await asked("new-opens-cards", { on: false });
    expect(await appearance()).toEqual({ ...was, newOpensCards: false });
    expect(off.lines).toEqual(["new count only counts"]);
    expect(await line()).toEqual({ on: false });
    const on = await asked("new-opens-cards", { on: true });
    expect(await appearance()).toEqual(was);
    expect(on.lines).toEqual(["new count opens new cards"]);
  });

  // FORK-1519's approved plan, part chat-beside: the first mate reads and turns Chat beside wide cards.
  it("reads Chat beside wide cards on, and turns it off and on as its Settings switch does", async () => {
    const line = async () =>
      JSON.parse((await tool("app_state").run({ area: "appearance" })).text).find(
        (each: { action: string }) => each.action === "chat-beside",
      ).current;
    const was = await appearance();
    expect(await line()).toEqual({ on: true });
    const off = await asked("chat-beside", { on: false });
    expect(await appearance()).toEqual({ ...was, chatBesideWideCards: false });
    expect(off.lines).toEqual(["chat stays under the card"]);
    expect(await line()).toEqual({ on: false });
    const on = await asked("chat-beside", { on: true });
    expect(await appearance()).toEqual(was);
    expect(on.lines).toEqual(["chat opens beside wide cards"]);
  });

  // The captain's FORK-593 ask behind the fork's rule that a feature asked for ships behind a
  // setting on by default: the first mate reads and turns the switch for a choice leaving at once.
  it("reads a choice leaving its card at once on, and turns it off and on as its Settings switch does", async () => {
    const line = async () =>
      JSON.parse((await tool("app_state").run({ area: "appearance" })).text).find(
        (each: { action: string }) => each.action === "choice-leaves-at-once",
      ).current;
    const was = await appearance();
    expect(await line()).toEqual({ on: true });
    const off = await asked("choice-leaves-at-once", { on: false });
    expect(await appearance()).toEqual({ ...was, choiceLeavesAtOnce: false });
    expect(off.lines).toEqual(["choices wait on their card"]);
    expect(await line()).toEqual({ on: false });
    const on = await asked("choice-leaves-at-once", { on: true });
    expect(await appearance()).toEqual(was);
    expect(on.lines).toEqual(["choices move to the next card at once"]);
  });

  // The captain's "card back" ask behind the fork's rule that a feature asked for ships behind a
  // setting on by default: the first mate reads and turns the switch for going back to a card.
  it("reads going back to the last card used on, and turns it off and on as its Settings switch does", async () => {
    const line = async () =>
      JSON.parse((await tool("app_state").run({ area: "appearance" })).text).find(
        (each: { action: string }) => each.action === "card-back",
      ).current;
    const was = await appearance();
    expect(await line()).toEqual({ on: true });
    const off = await asked("card-back", { on: false });
    expect(await appearance()).toEqual({ ...was, cardBack: false });
    expect(off.lines).toEqual(["going back to the last card used off"]);
    expect(await line()).toEqual({ on: false });
    const on = await asked("card-back", { on: true });
    expect(await appearance()).toEqual(was);
    expect(on.lines).toEqual(["going back to the last card used on"]);
  });

  // The captain's SCR-1799 ask behind the fork's rule that a feature asked for ships behind a
  // setting on by default: the first mate reads and turns the switch for the app finishing what
  // a crewmate declared.
  it("reads the app finishing declared requests on, and turns it off and on as its Settings switch does", async () => {
    const line = async () =>
      JSON.parse((await tool("app_state").run({ area: "general" })).text).find(
        (each: { action: string }) => each.action === "crew-finishes-declared",
      ).current;
    const was = await appearance();
    expect(await line()).toEqual({ on: true });
    const off = await asked("crew-finishes-declared", { on: false });
    expect(await appearance()).toEqual({ ...was, crewFinishesDeclared: false });
    expect(off.lines).toEqual(["the app leaves what a crewmate declared"]);
    expect(await line()).toEqual({ on: false });
    const on = await asked("crew-finishes-declared", { on: true });
    expect(await appearance()).toEqual(was);
    expect(on.lines).toEqual(["the app finishes what a crewmate declared"]);
  });

  // The approved screen-steps plan (FORK-1511), behind the fork's rule that a feature asked for
  // ships behind a setting on by default: the first mate reads and turns the switch.
  it("reads the screen steps switch on, and turns it off and on as its Settings switch does", async () => {
    const line = async () =>
      JSON.parse((await tool("app_state").run({ area: "general" })).text).find(
        (each: { action: string }) => each.action === "screen-steps",
      ).current;
    const was = await appearance();
    expect(await line()).toEqual({ on: true });
    const off = await asked("screen-steps", { on: false });
    expect(await appearance()).toEqual({ ...was, screenSteps: false });
    expect(off.lines).toEqual(["screen steps hidden"]);
    expect(await line()).toEqual({ on: false });
    const on = await asked("screen-steps", { on: true });
    expect(await appearance()).toEqual(was);
    expect(on.lines).toEqual(["screen steps shown"]);
  });

  // INA-167's approved plan, "The ability to do this should be gated behind a flag in settings", behind
  // the fork's rule that a feature asked for ships behind a setting on by default: the first mate reads
  // and turns Read cards aloud.
  it("reads Read cards aloud on, and turns it off and on as its Settings switch does", async () => {
    const line = async () =>
      JSON.parse((await tool("app_state").run({ area: "appearance" })).text).find(
        (each: { action: string }) => each.action === "read-cards-aloud",
      ).current;
    const was = await appearance();
    expect(await line()).toEqual({ on: true });
    const off = await asked("read-cards-aloud", { on: false });
    expect(await appearance()).toEqual({ ...was, readCardsAloud: false });
    expect(off.lines).toEqual(["cards are not read aloud"]);
    expect(await line()).toEqual({ on: false });
    const on = await asked("read-cards-aloud", { on: true });
    expect(await appearance()).toEqual(was);
    expect(on.lines).toEqual(["cards offer Read aloud"]);
  });

  // The ask for a plain-words list of what landed in each build, behind the fork's rule that a
  // feature asked for ships behind a setting on by default: the first mate reads and turns the
  // list's switch.
  it("reads the list of what's in this build shown, and hides and shows it as its Settings switch does", async () => {
    const line = async () =>
      JSON.parse((await tool("app_state").run({ area: "general" })).text).find(
        (each: { action: string }) => each.action === "build-contents",
      ).current;
    const was = await appearance();
    expect(await line()).toEqual({ on: true });
    const off = await asked("build-contents", { on: false });
    expect(await appearance()).toEqual({ ...was, buildContents: false });
    expect(off.lines).toEqual(["what's in this build hidden in Settings"]);
    expect(await line()).toEqual({ on: false });
    const on = await asked("build-contents", { on: true });
    expect(await appearance()).toEqual(was);
    expect(on.lines).toEqual(["what's in this build listed in Settings"]);
  });

  // FORK-741 under the captain's standing rule that the fork puts each feature asked for behind
  // a setting on by default: the first mate reads and turns the sent message's own switch.
  it("reads a sent message opening the conversation on, and turns it off and on as its Settings switch does", async () => {
    const line = async () =>
      JSON.parse((await tool("app_state").run({ area: "appearance" })).text).find(
        (each: { action: string }) => each.action === "send-opens-conversation",
      ).current;
    const was = await appearance();
    expect(await line()).toEqual({ on: true });
    const off = await asked("send-opens-conversation", { on: false });
    expect(await appearance()).toEqual({ ...was, sendOpensConversation: false });
    expect(off.lines).toEqual(["sending leaves the conversation closed"]);
    expect(await line()).toEqual({ on: false });
    const on = await asked("send-opens-conversation", { on: true });
    expect(await appearance()).toEqual(was);
    expect(on.lines).toEqual(["sending opens the conversation"]);
  });

  // FORK-1265 (fast-path-press): the first mate reads the Fast path presses on and turns them
  // off and on as their Settings switch does.
  it("reads the Fast path presses on, and turns them off and on as their Settings switch does", async () => {
    const line = async () =>
      JSON.parse((await tool("app_state").run({ area: "appearance" })).text).find(
        (each: { action: string }) => each.action === "fast-path-presses",
      ).current;
    const was = await appearance();
    expect(await line()).toEqual({ on: true });
    const off = await asked("fast-path-presses", { on: false });
    expect(await appearance()).toEqual({ ...was, fastPathPresses: false });
    expect(off.lines).toEqual(["the Fast path presses hidden"]);
    expect(await line()).toEqual({ on: false });
    const on = await asked("fast-path-presses", { on: true });
    expect(await appearance()).toEqual(was);
    expect(on.lines).toEqual(["the Fast path presses drawn"]);
  });

  // FORK-910, the captain's "a line height toggle inside Infinitary to make it so that the hats
  // sit outside of the text", reached by typed words: the first mate reads it on in a fresh home
  // and turns it off and on as its Settings switch does.
  it("reads the line height for hats on, and turns it off and on as its Settings switch does", async () => {
    const line = async () =>
      JSON.parse((await tool("app_state").run({ area: "appearance" })).text).find(
        (each: { action: string }) => each.action === "hats-line-height",
      ).current;
    const was = await appearance();
    expect(await line()).toEqual({ on: true });
    const off = await asked("hats-line-height", { on: false });
    expect(await appearance()).toEqual({ ...was, hatsLineHeight: false });
    expect(off.lines).toEqual(["line height for hats off"]);
    expect(await line()).toEqual({ on: false });
    const on = await asked("hats-line-height", { on: true });
    expect(await appearance()).toEqual(was);
    expect(on.lines).toEqual(["line height for hats on"]);
  });

  // The December 2026 ask that work a limit stopped goes on by itself once a reading shows the
  // limit reset early, behind the fork's rule that a feature asked for ships behind a setting on
  // by default: the first mate reads and turns the switch in Settings, Intelligence.
  it("reads work going on after an early reset on, and turns it off and on as its Settings switch does", async () => {
    const saved = () => core.dispatch("inf:settings:early-reset:get", []);
    const line = async () =>
      JSON.parse((await tool("app_state").run({ area: "intelligence" })).text).find(
        (each: { action: string }) => each.action === "early-reset",
      ).current;
    expect(await saved()).toBe(true);
    expect(await line()).toEqual({ enabled: true });
    const off = await asked("early-reset", { enabled: false });
    expect(await saved()).toBe(false);
    expect(off.lines).toEqual(["do not restart work when a limit resets early"]);
    expect(await line()).toEqual({ enabled: false });
    const on = await asked("early-reset", { enabled: true });
    expect(await saved()).toBe(true);
    expect(on.lines).toEqual(["restart work when a limit resets early"]);
  });

  // The December 2026 ask to try a saved setup token before the sign-in-once-more card, behind the
  // fork's rule that a feature asked for ships behind a setting on by default.
  it("reads trying a saved setup token first on, and turns it off and on as its Settings switch does", async () => {
    const saved = () => core.dispatch("inf:settings:saved-token-first:get", []);
    const line = async () =>
      JSON.parse((await tool("app_state").run({ area: "intelligence" })).text).find(
        (each: { action: string }) => each.action === "saved-token-first",
      ).current;
    expect(await saved()).toBe(true);
    expect(await line()).toEqual({ enabled: true });
    const off = await asked("saved-token-first", { enabled: false });
    expect(await saved()).toBe(false);
    expect(off.lines).toEqual(["do not try a saved setup token before asking to sign in"]);
    const on = await asked("saved-token-first", { enabled: true });
    expect(await saved()).toBe(true);
    expect(on.lines).toEqual(["try a saved setup token before asking to sign in"]);
  });

  // The Dec 29, 2026 ask that retiring a hold wakes the work held for it, behind the fork's rule
  // that a feature asked for ships behind a setting on by default: Settings, General.
  it("reads telling the first mate of work a retired direction held on, and turns it off and on as its Settings switch does", async () => {
    const saved = () => core.dispatch("inf:settings:retired-direction-wakes:get", []);
    const line = async () =>
      JSON.parse((await tool("app_state").run({ area: "general" })).text).find(
        (each: { action: string }) => each.action === "retired-direction-wakes",
      ).current;
    expect(await saved()).toBe(true);
    expect(await line()).toEqual({ enabled: true });
    const off = await asked("retired-direction-wakes", { enabled: false });
    expect(await saved()).toBe(false);
    expect(off.lines).toEqual(["do not tell the first mate of work a retired direction held"]);
    expect(await line()).toEqual({ enabled: false });
    const on = await asked("retired-direction-wakes", { enabled: true });
    expect(await saved()).toBe(true);
    expect(on.lines).toEqual(["tell the first mate of work a retired direction held"]);
  });

  // The account model rules (docs/fork_account-models.md), under the standing rule that a fork
  // feature sits behind a setting on by default.
  it("reads the account model rules on, and turns them off and on as their Settings switch does", async () => {
    const applied = async () => (await core.dispatch("inf:accounts:model-rules:read", [])).on;
    const line = async () =>
      JSON.parse((await tool("app_state").run({ area: "intelligence" })).text).find(
        (each: { action: string }) => each.action === "model-account-rules",
      ).current;
    expect(await applied()).toBe(true);
    expect(await line()).toEqual({ enabled: true });
    const off = await asked("model-account-rules", { enabled: false });
    expect(await applied()).toBe(false);
    expect(await line()).toEqual({ enabled: false });
    expect(off.lines).toEqual(["account model rules off"]);
    const on = await asked("model-account-rules", { enabled: true });
    expect(await applied()).toBe(true);
    expect(on.lines).toEqual(["account model rules on"]);
  });

  // The December 2026 ask that an update no longer starts every Claude crewmate's conversation
  // over, "behind the new fork setting Update without stopping the crew (on by default; off keeps
  // today's renewal)": the first mate reads and turns the switch in Settings, General, and the
  // reader a crewmate's session asks at its open follows the saved switch in the whole core.
  it("reads keeping conversations across an update on, and turns it off and on as its Settings switch does", async () => {
    const saved = () => core.dispatch("inf:settings:update-keeps-crew:get", []);
    const line = async () =>
      JSON.parse((await tool("app_state").run({ area: "general" })).text).find(
        (each: { action: string }) => each.action === "update-keeps-crew",
      ).current;
    expect(await saved()).toBe(true);
    expect(await line()).toEqual({ enabled: true });
    expect(keepsConversations()).toBe(true);
    const off = await asked("update-keeps-crew", { enabled: false });
    expect(await saved()).toBe(false);
    expect(off.lines).toEqual(["start Claude crew conversations over after an update"]);
    expect(await line()).toEqual({ enabled: false });
    expect(keepsConversations()).toBe(false);
    const on = await asked("update-keeps-crew", { enabled: true });
    expect(await saved()).toBe(true);
    expect(on.lines).toEqual(["keep Claude crew conversations across an update"]);
    expect(keepsConversations()).toBe(true);
  });

  // FORK-1321's plan, under the standing rule that a fork feature sits behind a setting on by
  // default: the first mate reads Cursorless using the card cursor on and turns it off and on.
  it("reads Cursorless using the card cursor on, and turns it off and on as its Settings switch does", async () => {
    const line = async () =>
      JSON.parse((await tool("app_state").run({ area: "appearance" })).text).find(
        (each: { action: string }) => each.action === "cursorless-card-cursor",
      ).current;
    const was = await appearance();
    expect(await line()).toEqual({ on: true });
    const off = await asked("cursorless-card-cursor", { on: false });
    expect(await appearance()).toEqual({ ...was, cursorlessCardCursor: false });
    expect(off.lines).toEqual(["Cursorless uses the card cursor off"]);
    expect(await line()).toEqual({ on: false });
    const on = await asked("cursorless-card-cursor", { on: true });
    expect(await appearance()).toEqual(was);
    expect(on.lines).toEqual(["Cursorless uses the card cursor on"]);
  });

  // The captain's line enders ask: the words that auto submit are a setting, on by default
  // with their own words, which the first mate reads and changes as Settings, Keyboard does.
  it("reads line enders on with the captain's words, and turns them off and on as its Settings row does", async () => {
    const line = async () =>
      JSON.parse((await tool("app_state").run({ area: "general" })).text).find(
        (each: { action: string }) => each.action === "line-enders",
      ).current;
    const words = ["bravely", "beverly", "gravely", "briefly", "lap"];
    expect(await line()).toEqual({ enabled: true, words });
    const off = await asked("line-enders", { enabled: false });
    expect(await line()).toEqual({ enabled: false, words });
    expect(off.lines).toEqual(["line enders off"]);
    const on = await asked("line-enders", { enabled: true });
    expect(await core.dispatch("inf:settings:line-enders:get", [])).toEqual({
      enabled: true,
      words,
    });
    expect(on.lines).toEqual(["line enders on"]);
  });

  // FORK-1519's plan, part 1, under the same standing rule: the first mate reads Two columns on
  // wide cards on and turns it off and on.
  it("reads Two columns on wide cards on, and turns it off and on as its Settings switch does", async () => {
    const line = async () =>
      JSON.parse((await tool("app_state").run({ area: "appearance" })).text).find(
        (each: { action: string }) => each.action === "magazine-columns",
      ).current;
    const was = await appearance();
    expect(await line()).toEqual({ on: true });
    const off = await asked("magazine-columns", { on: false });
    expect(await appearance()).toEqual({ ...was, magazineColumns: false });
    expect(off.lines).toEqual(["two columns on wide cards off"]);
    expect(await line()).toEqual({ on: false });
    const on = await asked("magazine-columns", { on: true });
    expect(await appearance()).toEqual(was);
    expect(on.lines).toEqual(["two columns on wide cards on"]);
  });

  // FORK-1812: the crew and account use read is a Settings, Integrations switch on by default;
  // every door's read is refused while it is off, and served again when it is on.
  it("serves the usage read in a fresh home, and refuses it, naming the switch, while the row is off", async () => {
    expect(await core.dispatch("inf:connector:usage:get", [])).toEqual({ on: true });
    const read = await core.dispatch("inf:usage:now", []);
    expect(read.crew).toMatchObject({ working: 0, idle: 0, queued: 0, working_now: [] });
    expect(read.accounts).toEqual(expect.any(Array));
    expect(await core.dispatch("inf:connector:usage:set", [false])).toEqual({ on: false });
    await expect(core.dispatch("inf:usage:now", [])).rejects.toThrow(
      "turned off in Settings, Integrations",
    );
    expect(await core.dispatch("inf:connector:usage:set", [true])).toEqual({ on: true });
    expect(await core.dispatch("inf:usage:now", [])).toMatchObject({ crew: { working: 0 } });
  });

  // FORK-1286, the captain's "swap the visualization of this type of thing and have like
  // different ones ... as like appearance options": the first mate reads a fresh home's tradeoff
  // charts as bars and switches them to the radar and back as Settings' choice does.
  it("reads tradeoff charts drawn as bars, and switches them to the radar and back as its Settings choice does", async () => {
    const line = async () =>
      JSON.parse((await tool("app_state").run({ area: "appearance" })).text).find(
        (each: { action: string }) => each.action === "tradeoff-chart",
      ).current;
    const was = await appearance();
    expect(await line()).toEqual({ chart: "bars" });
    const radar = await asked("tradeoff-chart", { chart: "radar" });
    expect(await appearance()).toEqual({ ...was, tradeoffChart: "radar" });
    expect(radar.lines).toEqual(["tradeoff charts drawn as the radar"]);
    expect(await line()).toEqual({ chart: "radar" });
    const bars = await asked("tradeoff-chart", { chart: "bars" });
    expect(await appearance()).toEqual(was);
    expect(bars.lines).toEqual(["tradeoff charts drawn as bars"]);
  });

  // FORK-1661, the captain's "I want to be locked out of infintary until i confrin i ahve done my
  // 3 minute money visualization every day", behind the fork's on-by-default switch.
  it("reads the daily lock on, and turns it off and on as its Settings switch does", async () => {
    const line = async () =>
      JSON.parse((await tool("app_state").run({ area: "general" })).text).find(
        (each: { action: string }) => each.action === "daily-lock",
      ).current;
    const locked = async () => (await core.dispatch("inf:daily-lock:get", [])).locked;
    expect(await line()).toEqual({ on: true });
    expect(await locked()).toBe(true);
    const off = await asked("daily-lock", { on: false });
    expect(await locked()).toBe(false);
    expect(off.lines).toEqual(["daily lock off"]);
    expect(await line()).toEqual({ on: false });
    const on = await asked("daily-lock", { on: true });
    expect(await locked()).toBe(true);
    expect(on.lines).toEqual(["daily lock on"]);
  });

  // The captain's ask for a window title that names the view and a Next tab that follows it, reached
  // by typed words: the first mate reads each on in a fresh home and turns it off and on as its
  // Settings switch does.
  it.each([
    ["window-title-names-view", "windowTitleNamesView", "window title naming the view"],
    ["next-tab-follows-view", "nextTabFollowsView", "Next tab following the view"],
  ] as const)(
    "reads %s on, and turns it off and on as its Settings switch does",
    async (action, field, words) => {
      const line = async () =>
        JSON.parse((await tool("app_state").run({ area: "appearance" })).text).find(
          (each: { action: string }) => each.action === action,
        ).current;
      const was = await appearance();
      expect(await line()).toEqual({ on: true });
      const off = await asked(action, { on: false });
      expect(await appearance()).toEqual({ ...was, [field]: false });
      expect(off.lines).toEqual([`${words} off`]);
      expect(await line()).toEqual({ on: false });
      const on = await asked(action, { on: true });
      expect(await appearance()).toEqual(was);
      expect(on.lines).toEqual([`${words} on`]);
    },
  );
  // FORK-712 under the captain's standing rule that the fork puts each feature asked for behind
  // a setting on by default: the first mate reads and turns the computer links' own switch.
  it("reads computer links in cards on, and turns them off and on as their Settings switch does", async () => {
    const line = async () =>
      JSON.parse((await tool("app_state").run({ area: "appearance" })).text).find(
        (each: { action: string }) => each.action === "computer-links",
      ).current;
    const was = await appearance();
    expect(await line()).toEqual({ on: true });
    const off = await asked("computer-links", { on: false });
    expect(await appearance()).toEqual({ ...was, computerLinks: false });
    expect(off.lines).toEqual(["computer addresses in cards left as words"]);
    expect(await line()).toEqual({ on: false });
    const on = await asked("computer-links", { on: true });
    expect(await appearance()).toEqual(was);
    expect(on.lines).toEqual(["computer addresses in cards linked"]);
  });

  // FORK-909, the captain's "I like greedy hat reallocation in cursorless", and his standing
  // direction that the first mate changes a setting for him: it reads Hat stability greedy in a
  // fresh home and sets it as the Settings row does, keeping the rest of the hats row as saved.
  // Each Activity line names the whole line's value, Show hats at start among it, so a change to
  // that switch is said too.
  it("reads hat stability greedy, sets it to balanced and back as its Settings row does, and says Show hats at start", async () => {
    const line = async () =>
      JSON.parse((await tool("app_state").run({ area: "general" })).text).find(
        (each: { action: string }) => each.action === "hats",
      ).current;
    const hats = () => core.dispatch("inf:settings:hats:get", []);
    const was = await hats();
    expect(await line()).toEqual({ enabled: true, showOnStart: true, stability: "greedy" });
    const balanced = await asked("hats", { stability: "balanced" });
    expect(await hats()).toEqual({ ...was, stability: "balanced" });
    expect(balanced.lines).toEqual(["Cursorless hats on, shown at start, hat stability balanced"]);
    expect(await line()).toEqual({ enabled: true, showOnStart: true, stability: "balanced" });
    const greedy = await asked("hats", { stability: "greedy" });
    expect(await hats()).toEqual({ ...was, stability: "greedy" });
    expect(greedy.lines).toEqual(["Cursorless hats on, shown at start, hat stability greedy"]);
    const hidden = await asked("hats", { showOnStart: false });
    expect(await hats()).toEqual({ ...was, showOnStart: false, stability: "greedy" });
    expect(hidden.lines).toEqual(["Cursorless hats on, hidden at start, hat stability greedy"]);
    const shown = await asked("hats", { showOnStart: true });
    expect(await hats()).toEqual({ ...was, stability: "greedy" });
    expect(shown.lines).toEqual(["Cursorless hats on, shown at start, hat stability greedy"]);
  });

  // The captain's "I would like every card to have a mini-map similar to the way that VS Code does
  // it", under the same standing rule: the first mate reads the card mini-map on and turns it off and on.
  it("reads the card mini-map on, and turns it off and on as its Settings switch does", async () => {
    const line = async () =>
      JSON.parse((await tool("app_state").run({ area: "appearance" })).text).find(
        (each: { action: string }) => each.action === "card-mini-map",
      ).current;
    const was = await appearance();
    expect(await line()).toEqual({ on: true });
    const off = await asked("card-mini-map", { on: false });
    expect(await appearance()).toEqual({ ...was, cardMiniMap: false });
    expect(off.lines).toEqual(["card mini-map off"]);
    expect(await line()).toEqual({ on: false });
    const on = await asked("card-mini-map", { on: true });
    expect(await appearance()).toEqual(was);
    expect(on.lines).toEqual(["card mini-map on"]);
  });

  // The captain's answer to how a Wide card makes room for its mini-map, "Put it behind a
  // configuration setting": the first mate reads the widening on and turns it off and on.
  it("reads wide cards growing for the mini-map on, and turns it off and on as its Settings switch does", async () => {
    const line = async () =>
      JSON.parse((await tool("app_state").run({ area: "appearance" })).text).find(
        (each: { action: string }) => each.action === "card-mini-map-widens",
      ).current;
    const was = await appearance();
    expect(await line()).toEqual({ on: true });
    const off = await asked("card-mini-map-widens", { on: false });
    expect(await appearance()).toEqual({ ...was, cardMiniMapWidens: false });
    expect(off.lines).toEqual(["wide cards stay 800 px beside the mini-map"]);
    expect(await line()).toEqual({ on: false });
    const on = await asked("card-mini-map-widens", { on: true });
    expect(await appearance()).toEqual(was);
    expect(on.lines).toEqual(["wide cards grow to fit the mini-map"]);
  });

  // FORK-860, approved part empty-box-hats, behind the fork's rule that a feature asked for ships
  // behind a setting on by default: the first mate reads and turns Hats on empty boxes.
  it("reads hats on empty boxes on, and turns them off and on as their Settings switch does", async () => {
    const line = async () =>
      JSON.parse((await tool("app_state").run({ area: "general" })).text).find(
        (each: { action: string }) => each.action === "hats-empty-boxes",
      ).current;
    const hats = () => core.dispatch("inf:settings:hats:get", []);
    const was = await hats();
    expect(await line()).toEqual({ on: true, noHintBox: "name", hatWrites: "every-box" });
    const off = await asked("hats-empty-boxes", { on: false });
    expect(await hats()).toEqual({ ...was, emptyBoxes: false });
    expect(off.lines).toEqual(["empty-box hats off, no hint: its name, writes in every box"]);
    expect(await line()).toEqual({ on: false, noHintBox: "name", hatWrites: "every-box" });
    const on = await asked("hats-empty-boxes", { on: true });
    expect(await hats()).toEqual({ ...was, emptyBoxes: true });
    expect(on.lines).toEqual(["empty-box hats on, no hint: its name, writes in every box"]);
    const bare = await asked("hats-empty-boxes", { noHintBox: "bare", hatWrites: "message-boxes" });
    expect(await hats()).toEqual({
      ...was,
      emptyBoxes: true,
      noHintBox: "bare",
      hatWrites: "message-boxes",
    });
    expect(bare.lines).toEqual(["empty-box hats on, no hint: no hat, writes in message boxes"]);
  });
});

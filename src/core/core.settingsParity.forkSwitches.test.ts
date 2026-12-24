import { rmSync } from "node:fs";
import type { ActionName } from "@shared/actions";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { fakeHost, quotaFixture } from "../../tests/helpers/bootedCore";
import { scratchDir } from "../../tests/helpers/scratchDirs";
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
});

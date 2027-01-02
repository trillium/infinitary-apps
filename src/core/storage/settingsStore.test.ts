import { mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { DEFAULT_DICTATION, dictationKeySchema } from "@shared/dictation";
import { DEFAULT_HATS, hatsSettingsSchema } from "@shared/hats";
import { DEFAULT_LIVE_VOICE_STYLE } from "@shared/liveVoiceStyle";
import { appearanceSchema, DEFAULT_CREW_LABELS } from "@shared/preferences";
import { describe, expect, it } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { ComputerDictation } from "./computerDictation";
import { openInMemoryDatabase } from "./db";
import { SettingsStore } from "./settingsStore";

/**
 * The captain's presentation choices live in the core's `settings` table
 * (src/shared/preferences.ts), which is what makes them survive a relaunch
 * with a fresh window profile. A row the schema does not recognise is not a
 * reason to fail: the store answers the default, the way every other KV here
 * does, so a value written by a future version cannot brick the window.
 */
describe("SettingsStore preferences", () => {
  function store(): SettingsStore {
    return new SettingsStore(openInMemoryDatabase());
  }

  // INF-6406: the sound button's on/off is the switch's, so music an older
  // build saved paused reads as off and never starts playing after the update.
  it("reads music an older build saved paused as off, and the next save drops the pause", () => {
    const db = openInMemoryDatabase();
    const settings = new SettingsStore(db);
    settings.setAppearance({ theme: "dark", ambientMusic: true, ambientVolume: 65 });
    db.prepare("INSERT INTO settings (key, value) VALUES (?, ?)").run("ambient-paused", "true");
    const readRow = (key: string) =>
      (
        db.prepare("SELECT value FROM settings WHERE key = ?").get(key) as
          | { value: string }
          | undefined
      )?.value;
    const read = new SettingsStore(db).getAppearance();
    expect(read).toMatchObject({ ambientMusic: false, ambientVolume: 65 });
    expect(read).not.toHaveProperty("ambientPaused");
    expect(readRow("ambient-paused")).toBe("true");

    settings.setAppearance({ theme: "light" });
    expect(readRow("ambient-paused")).toBeUndefined();
    expect(JSON.parse(readRow("ambient-music") ?? "null")).toEqual({ on: false, volume: 65 });

    // An older view's pause button still sends one; it is saved as off.
    settings.setAppearance({ theme: "light", ambientMusic: true, ambientPaused: true });
    expect(new SettingsStore(db).getAppearance()).toMatchObject({ ambientMusic: false });
    expect(readRow("ambient-paused")).toBeUndefined();
  });

  // The ambient styles (INF-5056's kept choices): the chosen style lives in
  // its own row, so an older build still reads the switch and volume, and a
  // style a newer build saved survives a save from this one.
  it("keeps the ambient style in its own row beside the older ambient-music row", () => {
    const db = openInMemoryDatabase();
    const settings = new SettingsStore(db);
    settings.setAppearance({ theme: "dark", ambientMusic: true, ambientVolume: 65 });
    const readRow = (key: string) =>
      db.prepare("SELECT value FROM settings WHERE key = ?").get(key);
    const music = readRow("ambient-music");
    expect(new SettingsStore(db).getAppearance().ambientStyle).toBeUndefined();
    settings.setAppearance({ theme: "dark", ambientStyle: "harbor-dawn" });
    expect(readRow("ambient-music")).toEqual(music);
    expect(new SettingsStore(db).getAppearance()).toMatchObject({
      ambientMusic: true,
      ambientVolume: 65,
      ambientStyle: "harbor-dawn",
    });
    settings.setAppearance({ theme: "dark", ambientStyle: "a-newer-style" });
    settings.setAppearance({ theme: "light" });
    expect(new SettingsStore(db).getAppearance().ambientStyle).toBe("a-newer-style");
  });

  // INF-5541's approved plan: a person's own styles live in their own row,
  // so an older build never meets them, a save that leaves them out keeps
  // them, and removing the last one removes the row.
  it("keeps a person's own ambient styles in their own row", () => {
    const db = openInMemoryDatabase();
    const settings = new SettingsStore(db);
    settings.setAppearance({ theme: "dark", ambientMusic: true, ambientVolume: 65 });
    const readRow = (key: string) =>
      db.prepare("SELECT value FROM settings WHERE key = ?").get(key);
    const music = readRow("ambient-music");
    const warm = {
      id: "own-warm-sleep",
      name: "Warm sleep",
      words: "Like Cold sleep, but warmer and a little faster, in a major key, with no heartbeat",
      like: "cold-sleep" as const,
      bpm: 60,
      key: "G" as const,
      scale: "lydian" as const,
      mix: { kick: -60 },
    };
    settings.setOwnList({ styles: [warm] });
    settings.setAppearance({ theme: "dark", ambientStyle: warm.id });
    expect(readRow("ambient-music")).toEqual(music);
    settings.setAppearance({ theme: "light" });
    expect(new SettingsStore(db).getAppearance()).toMatchObject({
      ambientStyle: warm.id,
      ambientOwnStyles: [warm],
    });
    // INF-9312's approved plan, part 2: the list is one, and a look carrying
    // an older copy of it, as a window's save does, changes nothing.
    settings.setAppearance({ theme: "light", ambientOwnStyles: [] });
    expect(new SettingsStore(db).getOwnList().styles).toEqual([warm]);
    settings.setOwnList({ styles: [] });
    expect(readRow("ambient-own-styles")).toBeUndefined();
    expect(new SettingsStore(db).getAppearance().ambientOwnStyles).toBeUndefined();
  });

  // INF-5528's answer, the captain's choice: the music pauses while nobody
  // is at the computer unless Keep playing was chosen, kept in its own row
  // so an older build still reads the switch and volume.
  it("keeps playing while away only in its own row, and only while chosen", () => {
    const db = openInMemoryDatabase();
    const settings = new SettingsStore(db);
    settings.setAppearance({ theme: "dark", ambientMusic: true, ambientVolume: 65 });
    const readRow = (key: string) =>
      db.prepare("SELECT value FROM settings WHERE key = ?").get(key);
    const music = readRow("ambient-music");
    expect(new SettingsStore(db).getAppearance().ambientPlaysWhenAway).toBeUndefined();
    settings.setAppearance({ theme: "dark", ambientPlaysWhenAway: true });
    expect(readRow("ambient-music")).toEqual(music);
    settings.setAppearance({ theme: "light" });
    expect(new SettingsStore(db).getAppearance().ambientPlaysWhenAway).toBe(true);
    settings.setAppearance({ theme: "light", ambientPlaysWhenAway: false });
    expect(readRow("ambient-away-plays")).toBeUndefined();
    expect(new SettingsStore(db).getAppearance().ambientPlaysWhenAway).toBeUndefined();
  });

  // INF-6955's plan: grouping the crew animation by project is off on a
  // fresh or older install and kept in its own row, which an older build's
  // stricter look never meets; a later write of the look keeps the choice.
  it("keeps grouping the crew animation by project only in its own row, and only while chosen", () => {
    const db = openInMemoryDatabase();
    const settings = new SettingsStore(db);
    const readRow = (key: string) =>
      db.prepare("SELECT value FROM settings WHERE key = ?").get(key);
    expect(settings.getAppearance().crewGrouping).toBeUndefined();
    settings.setAppearance({ theme: "dark", crewGrouping: "project" });
    expect(readRow("crew-grouping")).toBeDefined();
    expect(String((readRow("appearance") as { value: string }).value)).not.toContain(
      "crewGrouping",
    );
    settings.setAppearance({ theme: "light", washStrength: 30 });
    expect(new SettingsStore(db).getAppearance().crewGrouping).toBe("project");
    settings.setAppearance({ theme: "light", crewGrouping: "computer" });
    expect(readRow("crew-grouping")).toBeUndefined();
    expect(new SettingsStore(db).getAppearance().crewGrouping).toBeUndefined();
  });

  // INF-14053's plan: No grouping is kept in the same row, never in the look
  // an older build reads strictly, and By computer removes the row again.
  it("keeps No grouping in the crew grouping row, and drops the row for By computer", () => {
    const db = openInMemoryDatabase();
    const settings = new SettingsStore(db);
    const readRow = (key: string) =>
      db.prepare("SELECT value FROM settings WHERE key = ?").get(key);
    settings.setAppearance({ theme: "dark", crewGrouping: "none" });
    expect(new SettingsStore(db).getAppearance().crewGrouping).toBe("none");
    expect(String((readRow("appearance") as { value: string }).value)).not.toContain("none");
    settings.setAppearance({ theme: "dark", crewGrouping: "computer" });
    expect(readRow("crew-grouping")).toBeUndefined();
  });

  // FORK-1519's plan, part 1: Two columns on wide cards is on by default, so only its off is
  // saved, in a row of its own that the stricter look of an older build never meets.
  it("keeps two columns on wide cards turned off only in their own row, and reads on without one", () => {
    const db = openInMemoryDatabase();
    const settings = new SettingsStore(db);
    const readRow = (key: string) =>
      db.prepare("SELECT value FROM settings WHERE key = ?").get(key);
    expect(settings.getAppearance().magazineColumns).toBeUndefined();
    settings.setAppearance({ theme: "dark", magazineColumns: false });
    expect(readRow("magazine-columns")).toBeDefined();
    expect(String((readRow("appearance") as { value: string }).value)).not.toContain(
      "magazineColumns",
    );
    settings.setAppearance({ theme: "light", washStrength: 30 });
    expect(new SettingsStore(db).getAppearance().magazineColumns).toBe(false);
    settings.setAppearance({ theme: "light", magazineColumns: true });
    expect(readRow("magazine-columns")).toBeUndefined();
    expect(new SettingsStore(db).getAppearance().magazineColumns).toBeUndefined();
  });

  // INF-10197's approved plan: "Show views side by side on wide windows" is
  // on by default and its off is kept in its own row, which an older build's
  // stricter look never meets; a later write of the look keeps the choice.
  it("keeps side-by-side views turned off only in their own row, and reads on without one", () => {
    const db = openInMemoryDatabase();
    const settings = new SettingsStore(db);
    const readRow = (key: string) =>
      db.prepare("SELECT value FROM settings WHERE key = ?").get(key);
    expect(settings.getAppearance().sideBySideViews).toBeUndefined();
    settings.setAppearance({ theme: "dark", sideBySideViews: false });
    expect(readRow("side-by-side-views")).toBeDefined();
    expect(String((readRow("appearance") as { value: string }).value)).not.toContain(
      "sideBySideViews",
    );
    settings.setAppearance({ theme: "light", washStrength: 30 });
    expect(new SettingsStore(db).getAppearance().sideBySideViews).toBe(false);
    settings.setAppearance({ theme: "light", sideBySideViews: true });
    expect(readRow("side-by-side-views")).toBeUndefined();
    expect(new SettingsStore(db).getAppearance().sideBySideViews).toBeUndefined();
  });

  // FORK-1560's approved plan: "More room for cards" is on by default, and its off is kept in its own row.
  it("keeps more room for cards turned off only in its own row, and reads on without one", () => {
    const db = openInMemoryDatabase();
    const settings = new SettingsStore(db);
    const readRow = (key: string) =>
      db.prepare("SELECT value FROM settings WHERE key = ?").get(key);
    expect(settings.getAppearance().cardsRoom).toBeUndefined();
    settings.setAppearance({ theme: "dark", cardsRoom: false });
    expect(readRow("cards-room")).toBeDefined();
    expect(String((readRow("appearance") as { value: string }).value)).not.toContain("cardsRoom");
    settings.setAppearance({ theme: "light", washStrength: 30 });
    expect(new SettingsStore(db).getAppearance().cardsRoom).toBe(false);
    settings.setAppearance({ theme: "light", cardsRoom: true });
    expect(readRow("cards-room")).toBeUndefined();
  });

  // FORK-745 under the fork's rule that a new feature ships on in every instance: the new count
  // opens cards unless turned off, and the off is kept in its own row an older build never meets.
  it("keeps the new count opening no cards only in its own row, and reads on without one", () => {
    const db = openInMemoryDatabase();
    const settings = new SettingsStore(db);
    const readRow = (key: string) =>
      db.prepare("SELECT value FROM settings WHERE key = ?").get(key);
    expect(settings.getAppearance().newOpensCards).toBeUndefined();
    settings.setAppearance({ theme: "dark", newOpensCards: false });
    expect(readRow("new-opens-cards")).toBeDefined();
    expect(String((readRow("appearance") as { value: string }).value)).not.toContain(
      "newOpensCards",
    );
    settings.setAppearance({ theme: "light", washStrength: 30 });
    expect(new SettingsStore(db).getAppearance().newOpensCards).toBe(false);
    settings.setAppearance({ theme: "light", newOpensCards: true });
    expect(readRow("new-opens-cards")).toBeUndefined();
    expect(new SettingsStore(db).getAppearance().newOpensCards).toBeUndefined();
  });

  // FORK-1519's approved plan, part chat-beside: Chat beside wide cards is on unless turned off,
  // and the off is kept in its own `chat-beside` row an older build never meets.
  it("keeps Chat beside wide cards off only in its own row, and reads on without one", () => {
    const db = openInMemoryDatabase();
    const settings = new SettingsStore(db);
    const readRow = (key: string) =>
      db.prepare("SELECT value FROM settings WHERE key = ?").get(key);
    expect(settings.getAppearance().chatBesideWideCards).toBeUndefined();
    settings.setAppearance({ theme: "dark", chatBesideWideCards: false });
    expect(readRow("chat-beside")).toBeDefined();
    expect(String((readRow("appearance") as { value: string }).value)).not.toContain(
      "chatBesideWideCards",
    );
    settings.setAppearance({ theme: "light", washStrength: 30 });
    expect(new SettingsStore(db).getAppearance().chatBesideWideCards).toBe(false);
    settings.setAppearance({ theme: "light", chatBesideWideCards: true });
    expect(readRow("chat-beside")).toBeUndefined();
    expect(new SettingsStore(db).getAppearance().chatBesideWideCards).toBeUndefined();
  });

  // The captain's answer to how a Wide card makes room for its mini-map, "Put it behind a
  // configuration setting": the widening is on unless turned off, and the off is kept in its own
  // `card-mini-map-widens` row an older build never meets.
  it("keeps wide cards at 800 px beside the mini-map only in its own row, and reads on without one", () => {
    const db = openInMemoryDatabase();
    const settings = new SettingsStore(db);
    const readRow = (key: string) =>
      db.prepare("SELECT value FROM settings WHERE key = ?").get(key);
    expect(settings.getAppearance().cardMiniMapWidens).toBeUndefined();
    settings.setAppearance({ theme: "dark", cardMiniMapWidens: false });
    expect(readRow("card-mini-map-widens")).toBeDefined();
    expect(String((readRow("appearance") as { value: string }).value)).not.toContain(
      "cardMiniMapWidens",
    );
    settings.setAppearance({ theme: "light", washStrength: 30 });
    expect(new SettingsStore(db).getAppearance().cardMiniMapWidens).toBe(false);
    settings.setAppearance({ theme: "light", cardMiniMapWidens: true });
    expect(readRow("card-mini-map-widens")).toBeUndefined();
    expect(new SettingsStore(db).getAppearance().cardMiniMapWidens).toBeUndefined();
  });

  // The captain's FORK-593 ask under the fork's rule that a feature asked for ships on in every
  // instance: a choice leaves its card at once unless turned off, and the off is kept in its own
  // row an older build never meets.
  it("keeps a choice waiting on its card only in its own row, and reads on without one", () => {
    const db = openInMemoryDatabase();
    const settings = new SettingsStore(db);
    const readRow = (key: string) =>
      db.prepare("SELECT value FROM settings WHERE key = ?").get(key);
    expect(settings.getAppearance().choiceLeavesAtOnce).toBeUndefined();
    settings.setAppearance({ theme: "dark", choiceLeavesAtOnce: false });
    expect(readRow("choice-leaves-at-once")).toBeDefined();
    expect(String((readRow("appearance") as { value: string }).value)).not.toContain(
      "choiceLeavesAtOnce",
    );
    settings.setAppearance({ theme: "light", washStrength: 30 });
    expect(new SettingsStore(db).getAppearance().choiceLeavesAtOnce).toBe(false);
    settings.setAppearance({ theme: "light", choiceLeavesAtOnce: true });
    expect(readRow("choice-leaves-at-once")).toBeUndefined();
    expect(new SettingsStore(db).getAppearance().choiceLeavesAtOnce).toBeUndefined();
  });

  // The captain's "card back" ask under the fork's rule that a feature asked for ships on in every
  // instance: going back works unless turned off, and the off is kept in its own row.
  it("keeps going back to the last card off only in its own row, and reads on without one", () => {
    const db = openInMemoryDatabase();
    const settings = new SettingsStore(db);
    const readRow = (key: string) =>
      db.prepare("SELECT value FROM settings WHERE key = ?").get(key);
    expect(settings.getAppearance().cardBack).toBeUndefined();
    settings.setAppearance({ theme: "dark", cardBack: false });
    expect(readRow("card-back")).toBeDefined();
    expect(String((readRow("appearance") as { value: string }).value)).not.toContain("cardBack");
    settings.setAppearance({ theme: "light", washStrength: 30 });
    expect(new SettingsStore(db).getAppearance().cardBack).toBe(false);
    settings.setAppearance({ theme: "light", cardBack: true });
    expect(readRow("card-back")).toBeUndefined();
    expect(new SettingsStore(db).getAppearance().cardBack).toBeUndefined();
  });

  // The captain's ask that a spoken "chat" reach a task card's Crewmate box, under the fork's rule
  // that a feature asked for ships on in every instance: the reply keys reach it unless turned off,
  // and the off is kept in its own row an older build never meets.
  it("keeps the reply keys' reach of the Crewmate box off only in its own row, and reads on without one", () => {
    const db = openInMemoryDatabase();
    const settings = new SettingsStore(db);
    const readRow = (key: string) =>
      db.prepare("SELECT value FROM settings WHERE key = ?").get(key);
    expect(settings.getAppearance().replyKeyCrewmate).toBeUndefined();
    settings.setAppearance({ theme: "dark", replyKeyCrewmate: false });
    expect(readRow("reply-key-crewmate")).toBeDefined();
    expect(String((readRow("appearance") as { value: string }).value)).not.toContain(
      "replyKeyCrewmate",
    );
    expect(new SettingsStore(db).getAppearance().replyKeyCrewmate).toBe(false);
    settings.setAppearance({ theme: "light", replyKeyCrewmate: true });
    expect(readRow("reply-key-crewmate")).toBeUndefined();
    expect(new SettingsStore(db).getAppearance().replyKeyCrewmate).toBeUndefined();
  });

  // The captain's SCR-1799 ask under the fork's rule that a feature asked for ships on in every
  // instance: the app finishes what a crewmate declared unless turned off, and the off is kept in
  // its own row an older build never meets.
  it("keeps the app's finishing of declared requests off only in its own row, and reads on without one", () => {
    const db = openInMemoryDatabase();
    const settings = new SettingsStore(db);
    const readRow = (key: string) =>
      db.prepare("SELECT value FROM settings WHERE key = ?").get(key);
    expect(settings.getAppearance().crewFinishesDeclared).toBeUndefined();
    settings.setAppearance({ theme: "dark", crewFinishesDeclared: false });
    expect(readRow("crew-finishes-declared")).toBeDefined();
    expect(String((readRow("appearance") as { value: string }).value)).not.toContain(
      "crewFinishesDeclared",
    );
    expect(new SettingsStore(db).getAppearance().crewFinishesDeclared).toBe(false);
    settings.setAppearance({ theme: "light", crewFinishesDeclared: true });
    expect(readRow("crew-finishes-declared")).toBeUndefined();
    expect(new SettingsStore(db).getAppearance().crewFinishesDeclared).toBeUndefined();
  });

  // The approved screen-steps plan (FORK-1511) under the fork's rule that a feature asked for ships on
  // in every instance: the tag and the command show unless turned off, and the off is kept in its own
  // row an older build never meets.
  it("keeps the screen steps switch off only in its own row, and reads on without one", () => {
    const db = openInMemoryDatabase();
    const settings = new SettingsStore(db);
    const readRow = (key: string) =>
      db.prepare("SELECT value FROM settings WHERE key = ?").get(key);
    expect(settings.getAppearance().screenSteps).toBeUndefined();
    settings.setAppearance({ theme: "dark", screenSteps: false });
    expect(readRow("screen-steps")).toBeDefined();
    expect(String((readRow("appearance") as { value: string }).value)).not.toContain("screenSteps");
    expect(new SettingsStore(db).getAppearance().screenSteps).toBe(false);
    settings.setAppearance({ theme: "light", screenSteps: true });
    expect(readRow("screen-steps")).toBeUndefined();
    expect(new SettingsStore(db).getAppearance().screenSteps).toBeUndefined();
  });

  // FORK-860 part 1 under the fork's rule that a feature asked for ships on: type at the cursor
  // is on unless turned off, and the off is its own row, leaving the hats row as older builds read it.
  it("keeps type at the cursor off only in its own row, and reads on without one", () => {
    const db = openInMemoryDatabase();
    const settings = new SettingsStore(db);
    const readRow = (key: string) =>
      db.prepare("SELECT value FROM settings WHERE key = ?").get(key);
    expect(settings.getTypeAtCursor()).toBe(true);
    settings.setTypeAtCursor(false);
    expect(new SettingsStore(db).getTypeAtCursor()).toBe(false);
    expect(readRow("hats")).toBeUndefined();
    settings.setTypeAtCursor(true);
    expect(readRow("type-at-cursor")).toBeUndefined();
    expect(new SettingsStore(db).getTypeAtCursor()).toBe(true);
  });

  // FORK-860, approved part empty-box-hats (docs/saved-data/fork_hats-empty-boxes.md): the
  // empty-box switch and answers never go in the hats row an older build reads strictly, and a row
  // saved without them, as an older view saves one, keeps the saved ones.
  it("keeps the empty-box switch and answers in their own row, and keeps them through a save without them", () => {
    const db = openInMemoryDatabase();
    const settings = new SettingsStore(db);
    const readRow = (key: string) =>
      (
        db.prepare("SELECT value FROM settings WHERE key = ?").get(key) as
          | { value: string }
          | undefined
      )?.value;
    expect(settings.getHats()).toEqual(DEFAULT_HATS);
    settings.setHats({
      ...DEFAULT_HATS,
      emptyBoxes: false,
      noHintBox: "tag",
      hatWrites: "message-boxes",
    });
    expect(JSON.parse(readRow("hats") ?? "null")).toEqual(DEFAULT_HATS);
    expect(JSON.parse(readRow("hats-empty-boxes") ?? "null")).toEqual({
      emptyBoxes: false,
      noHintBox: "tag",
      hatWrites: "message-boxes",
    });
    settings.setHats({ ...DEFAULT_HATS, sizeAdjustment: 20 });
    settings.setHats({ ...DEFAULT_HATS, sizeAdjustment: 20, noHintBox: "bare" });
    expect(new SettingsStore(db).getHats()).toEqual({
      ...DEFAULT_HATS,
      sizeAdjustment: 20,
      emptyBoxes: false,
      noHintBox: "bare",
      hatWrites: "message-boxes",
    });
  });

  // INA-167's approved plan, "The ability to do this should be gated behind a flag in settings", under
  // the fork's rule that a feature asked for ships on in every instance: cards offer Read aloud unless
  // turned off, and the off is kept in its own row an older build never meets.
  it("keeps Read cards aloud off only in its own row, and reads on without one", () => {
    const db = openInMemoryDatabase();
    const settings = new SettingsStore(db);
    const readRow = (key: string) =>
      db.prepare("SELECT value FROM settings WHERE key = ?").get(key);
    expect(settings.getAppearance().readCardsAloud).toBeUndefined();
    settings.setAppearance({ theme: "dark", readCardsAloud: false });
    expect(readRow("read-cards-aloud")).toBeDefined();
    expect(String((readRow("appearance") as { value: string }).value)).not.toContain(
      "readCardsAloud",
    );
    settings.setAppearance({ theme: "light", washStrength: 30 });
    expect(new SettingsStore(db).getAppearance().readCardsAloud).toBe(false);
    settings.setAppearance({ theme: "light", readCardsAloud: true });
    expect(readRow("read-cards-aloud")).toBeUndefined();
    expect(new SettingsStore(db).getAppearance().readCardsAloud).toBeUndefined();
  });

  // The ask for a plain-words list of what landed in each build, under the fork's rule that a
  // feature asked for ships on in every instance: the list shows unless turned off, and the off is
  // kept in its own row an older build never meets.
  it("keeps the list of what's in this build hidden only in its own row, and reads shown without one", () => {
    const db = openInMemoryDatabase();
    const settings = new SettingsStore(db);
    const readRow = (key: string) =>
      db.prepare("SELECT value FROM settings WHERE key = ?").get(key);
    expect(settings.getAppearance().buildContents).toBeUndefined();
    settings.setAppearance({ theme: "dark", buildContents: false });
    expect(readRow("build-contents")).toBeDefined();
    expect(String((readRow("appearance") as { value: string }).value)).not.toContain(
      "buildContents",
    );
    settings.setAppearance({ theme: "light", washStrength: 30 });
    expect(new SettingsStore(db).getAppearance().buildContents).toBe(false);
    settings.setAppearance({ theme: "light", buildContents: true });
    expect(readRow("build-contents")).toBeUndefined();
    expect(new SettingsStore(db).getAppearance().buildContents).toBeUndefined();
  });

  // FORK-741 under the captain's standing rule that the fork ships each feature asked for on in
  // every instance: a sent message opens the conversation unless turned off, and the off is kept
  // in its own row an older build never meets.
  it("keeps a sent message opening no conversation only in its own row, and reads on without one", () => {
    const db = openInMemoryDatabase();
    const settings = new SettingsStore(db);
    const readRow = (key: string) =>
      db.prepare("SELECT value FROM settings WHERE key = ?").get(key);
    expect(settings.getAppearance().sendOpensConversation).toBeUndefined();
    settings.setAppearance({ theme: "dark", sendOpensConversation: false });
    expect(readRow("send-opens-conversation")).toBeDefined();
    expect(String((readRow("appearance") as { value: string }).value)).not.toContain(
      "sendOpensConversation",
    );
    settings.setAppearance({ theme: "light", washStrength: 30 });
    expect(new SettingsStore(db).getAppearance().sendOpensConversation).toBe(false);
    settings.setAppearance({ theme: "light", sendOpensConversation: true });
    expect(readRow("send-opens-conversation")).toBeUndefined();
    expect(new SettingsStore(db).getAppearance().sendOpensConversation).toBeUndefined();
  });

  // FORK-1265 (fast-path-press) under the same rule: the Fast path presses read on in a home
  // that never chose, and their off is kept in a row of its own an older build never meets.
  it("keeps the Fast path presses off only in their own row, and reads on without one", () => {
    const db = openInMemoryDatabase();
    const settings = new SettingsStore(db);
    const readRow = (key: string) =>
      db.prepare("SELECT value FROM settings WHERE key = ?").get(key);
    expect(settings.getAppearance().fastPathPresses).toBeUndefined();
    settings.setAppearance({ theme: "dark", fastPathPresses: false });
    expect(readRow("fast-path-presses")).toBeDefined();
    expect(String((readRow("appearance") as { value: string }).value)).not.toContain(
      "fastPathPresses",
    );
    expect(new SettingsStore(db).getAppearance().fastPathPresses).toBe(false);
    settings.setAppearance({ theme: "light", fastPathPresses: true });
    expect(readRow("fast-path-presses")).toBeUndefined();
    expect(new SettingsStore(db).getAppearance().fastPathPresses).toBeUndefined();
  });

  // The captain's ask for a line height toggle so Cursorless hats sit outside the text, under the
  // standing rule that the fork ships each feature on in every instance: the line height reads on
  // in a home that never chose, and its off is kept in a row of its own an older build never meets.
  it("keeps the line height for hats off only in its own row, and reads on without one", () => {
    const db = openInMemoryDatabase();
    const settings = new SettingsStore(db);
    const readRow = (key: string) =>
      db.prepare("SELECT value FROM settings WHERE key = ?").get(key);
    expect(settings.getAppearance().hatsLineHeight).toBeUndefined();
    settings.setAppearance({ theme: "dark", hatsLineHeight: false });
    expect(readRow("hats-line-height")).toBeDefined();
    expect(String((readRow("appearance") as { value: string }).value)).not.toContain(
      "hatsLineHeight",
    );
    settings.setAppearance({ theme: "light", washStrength: 30 });
    expect(new SettingsStore(db).getAppearance().hatsLineHeight).toBe(false);
    settings.setAppearance({ theme: "light", hatsLineHeight: true });
    expect(readRow("hats-line-height")).toBeUndefined();
    expect(new SettingsStore(db).getAppearance().hatsLineHeight).toBeUndefined();
  });

  // The captain's ask for a window title that names the view and a Next tab that follows it, for
  // voice tools that choose commands by the title, under the standing rule that the fork ships each
  // feature on in every instance: each reads on in a home that never chose, and its off is kept in a
  // row of its own an older build never meets.
  it.each([
    ["windowTitleNamesView", "window-title-names-view"],
    ["nextTabFollowsView", "next-tab-follows-view"],
  ] as const)("keeps %s off only in its own row, and reads on without one", (field, row) => {
    const db = openInMemoryDatabase();
    const settings = new SettingsStore(db);
    const readRow = (key: string) =>
      db.prepare("SELECT value FROM settings WHERE key = ?").get(key);
    expect(settings.getAppearance()[field]).toBeUndefined();
    settings.setAppearance({ theme: "dark", [field]: false });
    expect(readRow(row)).toBeDefined();
    expect(String((readRow("appearance") as { value: string }).value)).not.toContain(field);
    settings.setAppearance({ theme: "light", washStrength: 30 });
    expect(new SettingsStore(db).getAppearance()[field]).toBe(false);
    settings.setAppearance({ theme: "light", [field]: true });
    expect(readRow(row)).toBeUndefined();
    expect(new SettingsStore(db).getAppearance()[field]).toBeUndefined();
  });

  // FORK-712 under the captain's standing rule that the fork ships each feature asked for on in
  // every instance: a computer's short name in a card is a link unless turned off, and the off is
  // kept in its own row an older build never meets.
  it("keeps computer links turned off only in their own row, and reads on without one", () => {
    const db = openInMemoryDatabase();
    const settings = new SettingsStore(db);
    const readRow = (key: string) =>
      db.prepare("SELECT value FROM settings WHERE key = ?").get(key);
    expect(settings.getAppearance().computerLinks).toBeUndefined();
    settings.setAppearance({ theme: "dark", computerLinks: false });
    expect(readRow("computer-links")).toBeDefined();
    expect(String((readRow("appearance") as { value: string }).value)).not.toContain(
      "computerLinks",
    );
    settings.setAppearance({ theme: "light", washStrength: 30 });
    expect(new SettingsStore(db).getAppearance().computerLinks).toBe(false);
    settings.setAppearance({ theme: "light", computerLinks: true });
    expect(readRow("computer-links")).toBeUndefined();
    expect(new SettingsStore(db).getAppearance().computerLinks).toBeUndefined();
  });

  // FORK-905's approved plan: the Zen mode switch is on by default and kept in its own row only
  // while off; a window's Zen state is its own row only while on, and never outlives the switch.
  it("keeps the Zen switch only while off and a window's Zen only while on, each in its own row", () => {
    const db = openInMemoryDatabase();
    const settings = new SettingsStore(db);
    const readRow = (key: string) =>
      db.prepare("SELECT value FROM settings WHERE key = ?").get(key);
    expect(settings.getAppearance().zenOffered).toBeUndefined();
    expect(settings.getAppearance().zen).toBeUndefined();
    settings.setAppearance({ theme: "dark", zen: true });
    expect(readRow("zen-mode")).toBeDefined();
    expect(readRow("zen-mode-offered")).toBeUndefined();
    expect(String((readRow("appearance") as { value: string }).value)).not.toContain("zen");
    settings.setAppearance({ theme: "light", washStrength: 30, zen: true });
    expect(new SettingsStore(db).getAppearance().zen).toBe(true);
    settings.setAppearance({ theme: "light", zen: false });
    expect(readRow("zen-mode")).toBeUndefined();
    expect(new SettingsStore(db).getAppearance().zen).toBeUndefined();
    settings.setAppearance({ theme: "light", zenOffered: false });
    expect(readRow("zen-mode-offered")).toBeDefined();
    expect(new SettingsStore(db).getAppearance().zenOffered).toBe(false);
    settings.setAppearance({ theme: "light", zenOffered: true });
    expect(readRow("zen-mode-offered")).toBeUndefined();
    expect(new SettingsStore(db).getAppearance().zenOffered).toBeUndefined();
  });

  it("drops a window's Zen state while the switch is off, so it never reopens in a mode it cannot leave", () => {
    const db = openInMemoryDatabase();
    const settings = new SettingsStore(db);
    settings.setAppearance({ theme: "light", zen: true, zenOffered: false });
    expect(db.prepare("SELECT value FROM settings WHERE key = ?").get("zen-mode")).toBeUndefined();
    expect(new SettingsStore(db).getAppearance()).toMatchObject({ zenOffered: false });
    expect(new SettingsStore(db).getAppearance().zen).toBeUndefined();
  });

  // FORK-89's approved plan: Task keys is off by default, and its on is kept
  // in its own row, which an older build's stricter look never meets.
  it("keeps task keys drawn with project names only in their own row, and reads off without one", () => {
    const db = openInMemoryDatabase();
    const settings = new SettingsStore(db);
    const readRow = (key: string) =>
      db.prepare("SELECT value FROM settings WHERE key = ?").get(key);
    expect(settings.getAppearance().taskKeyNames).toBeUndefined();
    settings.setAppearance({ theme: "dark", taskKeyNames: true });
    expect(readRow("task-key-names")).toBeDefined();
    expect(String((readRow("appearance") as { value: string }).value)).not.toContain(
      "taskKeyNames",
    );
    settings.setAppearance({ theme: "light", washStrength: 30 });
    expect(new SettingsStore(db).getAppearance().taskKeyNames).toBe(true);
    settings.setAppearance({ theme: "light", taskKeyNames: false });
    expect(readRow("task-key-names")).toBeUndefined();
    expect(new SettingsStore(db).getAppearance().taskKeyNames).toBeUndefined();
  });

  // Hiding personal details on screen is on from the start (docs/private-details.md); showing them is kept in its own
  // row only while on, so an older build's strict read of the appearance row never meets it.
  it("keeps personal details shown only in their own row, and hides them without one", () => {
    const db = openInMemoryDatabase();
    const settings = new SettingsStore(db);
    const readRow = (key: string) =>
      db.prepare("SELECT value FROM settings WHERE key = ?").get(key);
    expect(settings.getAppearance().privateDetailsShown).toBeUndefined();
    settings.setAppearance({ theme: "dark", privateDetailsShown: true });
    expect(readRow("private-details-shown")).toBeDefined();
    expect(String((readRow("appearance") as { value: string }).value)).not.toContain(
      "privateDetailsShown",
    );
    settings.setAppearance({ theme: "light", washStrength: 30 });
    expect(new SettingsStore(db).getAppearance().privateDetailsShown).toBe(true);
    settings.setAppearance({ theme: "light", privateDetailsShown: false });
    expect(readRow("private-details-shown")).toBeUndefined();
    expect(new SettingsStore(db).getAppearance().privateDetailsShown).toBeUndefined();
  });

  // FORK-1286: tradeoff charts draw as bars unless the captain chooses Radar in
  // Appearance, and Radar is kept in its own row, which an older build's
  // stricter look never meets.
  it("keeps tradeoff charts drawn as the radar only in their own row, and reads bars without one", () => {
    const db = openInMemoryDatabase();
    const settings = new SettingsStore(db);
    const readRow = (key: string) =>
      db.prepare("SELECT value FROM settings WHERE key = ?").get(key);
    expect(settings.getAppearance().tradeoffChart).toBeUndefined();
    settings.setAppearance({ theme: "dark", tradeoffChart: "radar" });
    expect(readRow("tradeoff-chart")).toBeDefined();
    expect(String((readRow("appearance") as { value: string }).value)).not.toContain(
      "tradeoffChart",
    );
    settings.setAppearance({ theme: "light", washStrength: 30 });
    expect(new SettingsStore(db).getAppearance().tradeoffChart).toBe("radar");
    settings.setAppearance({ theme: "light", tradeoffChart: "bars" });
    expect(readRow("tradeoff-chart")).toBeUndefined();
    expect(new SettingsStore(db).getAppearance().tradeoffChart).toBeUndefined();
  });

  // #430's approved plan: Size gains 90% and 80%, kept in a row of their own
  // while the appearance row keeps 100, because an older build reads that row
  // strictly and would reset the whole look on a size it does not know.
  // Bounded check: every saved size (or none) followed by every size chosen.
  it("reads back every size it saved, and leaves the appearance row a size an older build knows", () => {
    const OLDER_BUILD_SIZES = [100, 110, 125, 150];
    const CHOSEN = [80, 90, 100, 110, 125, 150] as const;
    for (const before of [undefined, ...CHOSEN]) {
      for (const size of CHOSEN) {
        const db = openInMemoryDatabase();
        const settings = new SettingsStore(db);
        const row = (key: string) => {
          const read = db.prepare("SELECT value FROM settings WHERE key = ?").get(key) as
            | { value: string }
            | undefined;
          return read && JSON.parse(read.value);
        };
        if (before !== undefined) settings.setAppearance({ theme: "dark", size: before });
        settings.setAppearance({ theme: "light", size });
        const where = `${before ?? "none"} then ${size}`;
        expect(new SettingsStore(db).getAppearance().size, where).toBe(size);
        expect(OLDER_BUILD_SIZES, where).toContain(row("appearance").size);
        expect(row("smaller-size"), where).toBe(size < 100 ? size : undefined);
        // A later write without a size, such as a theme switch, keeps it.
        settings.setAppearance({ theme: "dark" });
        expect(new SettingsStore(db).getAppearance().size, `${where}, theme switched`).toBe(size);
      }
    }
  });

  it("lets a size an older build chose since win over a kept size below 100", () => {
    const db = openInMemoryDatabase();
    const settings = new SettingsStore(db);
    const write = (value: unknown) =>
      db
        .prepare("UPDATE settings SET value = ? WHERE key = 'appearance'")
        .run(JSON.stringify(value));
    settings.setAppearance({ theme: "dark", size: 90 });
    // An older build switched the theme: the row still holds 100, so 90 stays.
    write({ theme: "light", size: 100 });
    expect(new SettingsStore(db).getAppearance()).toMatchObject({ theme: "light", size: 90 });
    // An older build chose 125.
    write({ theme: "light", size: 125 });
    expect(new SettingsStore(db).getAppearance().size).toBe(125);
  });

  // INF-8704's plan: "the app reopens in List" once List is chosen; a saved
  // look without the choice reads as the stack, and the choice lives in its
  // own row, which an older build's stricter look never meets.
  it("keeps the card list view in its own row across a relaunch, and only while chosen", () => {
    const db = openInMemoryDatabase();
    const settings = new SettingsStore(db);
    const readRow = (key: string) =>
      db.prepare("SELECT value FROM settings WHERE key = ?").get(key);
    expect(settings.getAppearance().cardView).toBeUndefined();
    settings.setAppearance({ theme: "dark", cardView: "list" });
    expect(readRow("card-view")).toBeDefined();
    expect(String((readRow("appearance") as { value: string }).value)).not.toContain("cardView");
    settings.setAppearance({ theme: "light", washStrength: 30 });
    expect(new SettingsStore(db).getAppearance().cardView).toBe("list");
    settings.setAppearance({ theme: "light", cardView: "stack" });
    expect(readRow("card-view")).toBeUndefined();
    expect(new SettingsStore(db).getAppearance().cardView).toBeUndefined();
  });

  it("persists an OpenRouter decision pick and versioned consent without a credential", () => {
    const settings = store();
    const decisions = {
      version: 1 as const,
      answerer: { kind: "openrouter" as const, model: "typesafe/jev-1.13" },
      egress: {
        openrouter: { enabled: true, consentedVersion: 1 },
        jev: { enabled: true, consentedVersion: 1 },
      },
    };
    settings.setDecisions(decisions);
    expect(settings.getDecisions()).toEqual(decisions);
  });

  // Intent: a bug report that the window was unreadable over a bright
  // desktop; the fix moves saved 0% to the 40% default once. Saved 20% went
  // to 0% on an earlier move, so it lands at 40% too.
  it.each([
    { washStrength: 0, answered: 40 },
    { washStrength: 19, answered: 19 },
    { washStrength: 20, answered: 40 },
    { washStrength: 21, answered: 21 },
    { washStrength: 35, answered: 35 },
    { washStrength: 100, answered: 100 },
  ])(
    "moves saved 0 to the 40 default once (saved $washStrength answers $answered)",
    ({ washStrength, answered }) => {
      const db = openInMemoryDatabase();
      const settings = new SettingsStore(db);
      const appearance = { theme: "light", washStrength, size: 150, showCrewModelNames: false };
      const write = db.prepare("INSERT INTO settings (key, value) VALUES (?, ?)");
      write.run("appearance", JSON.stringify(appearance));
      write.run("wash-opacity-v2", "true");
      const expected = { ...appearance, washStrength: answered };
      expect(settings.getAppearance()).toEqual(expected);
      expect(
        JSON.parse(
          (
            db.prepare("SELECT value FROM settings WHERE key = ?").get("appearance") as {
              value: string;
            }
          ).value,
        ),
      ).toEqual(expected);
      for (const flag of ["wash-default-zero-v1", "wash-default-forty-v1"])
        expect(db.prepare("SELECT value FROM settings WHERE key = ?").get(flag)).toEqual({
          value: "true",
        });
      settings.setAppearance({ theme: "light", washStrength: 0 });
      expect(new SettingsStore(db).getAppearance().washStrength).toBe(0);
      settings.setAppearance({ theme: "light", washStrength: 20 });
      expect(new SettingsStore(db).getAppearance().washStrength).toBe(20);
    },
  );

  it("keeps a 20% chosen after the earlier move to 0% when the move to 40% runs", () => {
    const db = openInMemoryDatabase();
    const write = db.prepare("INSERT INTO settings (key, value) VALUES (?, ?)");
    write.run("appearance", JSON.stringify({ theme: "dark", washStrength: 20 }));
    write.run("wash-opacity-v2", "true");
    write.run("wash-default-zero-v1", "true");
    expect(new SettingsStore(db).getAppearance().washStrength).toBe(20);
    expect(
      db.prepare("SELECT value FROM settings WHERE key = ?").get("wash-default-forty-v1"),
    ).toEqual({ value: "true" });
  });

  it("records the move on a fresh install before a later 0% choice", () => {
    const db = openInMemoryDatabase();
    const settings = new SettingsStore(db);
    expect(settings.getAppearance().washStrength).toBe(40);
    expect(
      db.prepare("SELECT value FROM settings WHERE key = ?").get("wash-default-forty-v1"),
    ).toEqual({ value: "true" });
    settings.setAppearance({ theme: "dark", washStrength: 0 });
    expect(new SettingsStore(db).getAppearance().washStrength).toBe(0);
    settings.setAppearance({ theme: "dark", washStrength: 20 });
    expect(new SettingsStore(db).getAppearance().washStrength).toBe(20);
  });

  it("answers the 40% default when a saved appearance never recorded a wash", () => {
    const db = openInMemoryDatabase();
    const settings = new SettingsStore(db);
    const write = db.prepare("INSERT INTO settings (key, value) VALUES (?, ?)");
    write.run("appearance", JSON.stringify({ theme: "light" }));
    write.run("wash-opacity-v2", "true");
    expect(settings.getAppearance()).toEqual({
      theme: "light",
      washStrength: 40,
      size: 100,
      showCrewModelNames: true,
      crewLabels: DEFAULT_CREW_LABELS,
    });
  });

  it("preserves a chosen wash when only the theme changes", () => {
    const settings = store();
    settings.setAppearance({ theme: "dark", washStrength: 35 });
    settings.setAppearance({ theme: "light" });
    expect(settings.getAppearance()).toEqual({
      theme: "light",
      washStrength: 35,
      size: 100,
      showCrewModelNames: true,
      crewLabels: DEFAULT_CREW_LABELS,
    });
  });

  it("converts legacy wash values once, moving the former default through 20% and 0% to 40%", () => {
    const db = openInMemoryDatabase();
    const settings = new SettingsStore(db);
    db.prepare("INSERT INTO settings (key, value) VALUES (?, ?)").run(
      "appearance",
      JSON.stringify({ theme: "light", washStrength: 100 }),
    );
    expect(settings.getAppearance()).toEqual({
      theme: "light",
      washStrength: 40,
      size: 100,
      showCrewModelNames: true,
      crewLabels: DEFAULT_CREW_LABELS,
    });
    settings.setAppearance({ theme: "light", washStrength: 100 });
    expect(settings.getAppearance()).toEqual({
      theme: "light",
      washStrength: 100,
      size: 100,
      showCrewModelNames: true,
      crewLabels: DEFAULT_CREW_LABELS,
    });
  });

  it("preserves a non-default legacy wash as its approximate actual opacity", () => {
    const db = openInMemoryDatabase();
    const settings = new SettingsStore(db);
    db.prepare("INSERT INTO settings (key, value) VALUES (?, ?)").run(
      "appearance",
      JSON.stringify({ theme: "dark", washStrength: 50 }),
    );
    expect(settings.getAppearance()).toEqual({
      theme: "dark",
      washStrength: 39,
      size: 100,
      showCrewModelNames: true,
      crewLabels: DEFAULT_CREW_LABELS,
    });
    expect(settings.getAppearance()).toEqual({
      theme: "dark",
      washStrength: 39,
      size: 100,
      showCrewModelNames: true,
      crewLabels: DEFAULT_CREW_LABELS,
    });
  });

  it("persists hidden crew names without losing the choice on partial appearance writes", () => {
    const db = openInMemoryDatabase();
    const settings = new SettingsStore(db);
    settings.setAppearance({ theme: "dark", showCrewModelNames: false });
    expect(new SettingsStore(db).getAppearance().showCrewModelNames).toBe(false);
    settings.setAppearance({ theme: "light", washStrength: 60 });
    expect(settings.getAppearance()).toEqual({
      theme: "light",
      washStrength: 60,
      size: 100,
      showCrewModelNames: false,
    });
    settings.setAppearance({ theme: "light", showCrewModelNames: true });
    expect(new SettingsStore(db).getAppearance().showCrewModelNames).toBe(true);
  });

  // The captain's ask (INF-13224): crew labels show the model, the task key, a
  // short title, or nothing. A key or short choice keeps its own row, so an
  // older build reading only the switch still shows labels.
  it("keeps a key or short title label choice through restarts and partial writes", () => {
    const db = openInMemoryDatabase();
    const settings = new SettingsStore(db);
    settings.setAppearance({ theme: "dark", crewLabels: "short", showCrewModelNames: true });
    expect(new SettingsStore(db).getAppearance()).toMatchObject({
      crewLabels: "short",
      showCrewModelNames: true,
    });
    settings.setAppearance({ theme: "light", washStrength: 60 });
    expect(new SettingsStore(db).getAppearance()).toMatchObject({
      theme: "light",
      crewLabels: "short",
      showCrewModelNames: true,
    });
    settings.setAppearance({ theme: "light", crewLabels: "off", showCrewModelNames: false });
    const off = new SettingsStore(db).getAppearance();
    expect(off.showCrewModelNames).toBe(false);
    expect(off.crewLabels).toBeUndefined();
    settings.setAppearance({ theme: "light", crewLabels: "key", showCrewModelNames: true });
    expect(new SettingsStore(db).getAppearance()).toMatchObject({
      crewLabels: "key",
      showCrewModelNames: true,
    });
    settings.setAppearance({ theme: "light", crewLabels: "model", showCrewModelNames: true });
    const model = new SettingsStore(db).getAppearance();
    expect(model.showCrewModelNames).toBe(true);
    expect(model.crewLabels).toBeUndefined();
  });

  it("persists size and preserves it through partial appearance writes", () => {
    const db = openInMemoryDatabase();
    const settings = new SettingsStore(db);
    settings.setAppearance({ theme: "dark", size: 150 });
    settings.setAppearance({ theme: "light", washStrength: 35 });
    expect(new SettingsStore(db).getAppearance()).toMatchObject({
      size: 150,
      theme: "light",
      washStrength: 35,
    });
  });

  // The captain's ask (INF-3152): once a card is maximized, every card stays
  // maximized until one is restored, and that lasts through a restart; an
  // older build still reads theme, size and wash from the appearance row.
  it("keeps Keep cards maximized and the maximized state apart from the row an older build reads", () => {
    const db = openInMemoryDatabase();
    const settings = new SettingsStore(db);
    settings.setAppearance({ theme: "light", size: 125, washStrength: 35 });
    expect(settings.getAppearance().keepCardsMaximized).toBeUndefined();
    settings.setAppearance({ theme: "light", keepCardsMaximized: true, cardsMaximized: true });
    // A later write without them, such as a theme change, keeps them.
    settings.setAppearance({ theme: "dark" });
    expect(new SettingsStore(db).getAppearance()).toEqual({
      theme: "dark",
      size: 125,
      washStrength: 35,
      showCrewModelNames: true,
      crewLabels: DEFAULT_CREW_LABELS,
      keepCardsMaximized: true,
      cardsMaximized: true,
    });
    const row = JSON.parse(
      (
        db.prepare("SELECT value FROM settings WHERE key = ?").get("appearance") as {
          value: string;
        }
      ).value,
    );
    const olderBuild = appearanceSchema.omit({ keepCardsMaximized: true, cardsMaximized: true });
    expect(olderBuild.parse(row)).toEqual({
      theme: "dark",
      size: 125,
      washStrength: 35,
      showCrewModelNames: true,
    });
    settings.setAppearance({ theme: "dark", cardsMaximized: false });
    expect(new SettingsStore(db).getAppearance()).toMatchObject({
      keepCardsMaximized: true,
      cardsMaximized: false,
    });
  });

  // The approved Wrapped plan (INF-8916): "The app remembers" Wrapped's
  // options, in a row an older build never meets, and an older view's look,
  // which lacks them, keeps them.
  it("keeps Wrapped's options in their own row, through a look written without them", () => {
    const db = openInMemoryDatabase();
    const settings = new SettingsStore(db);
    const usageWrapped = {
      look: "orbit",
      colors: "ember",
      period: "all",
      name: "@ada",
      order: ["peak", "tasks", "cost"],
    };
    settings.setAppearance({ theme: "dark", size: 125, usageWrapped });
    settings.setAppearance({ theme: "light", size: 125 });
    expect(new SettingsStore(db).getAppearance()).toMatchObject({ theme: "light", usageWrapped });
    const row = JSON.parse(
      (
        db.prepare("SELECT value FROM settings WHERE key = ?").get("appearance") as {
          value: string;
        }
      ).value,
    );
    // The store writes its own defaults with the look.
    expect(appearanceSchema.omit({ usageWrapped: true }).strict().parse(row)).toEqual({
      theme: "light",
      size: 125,
      washStrength: 40,
      showCrewModelNames: true,
    });
  });

  // INF-9541's plan, part 1: the top bar's December door turns to an icon once
  // Wrapped opened that December, so the day it opened is kept in a row an
  // older build never meets, and a look written without it keeps it.
  it("keeps the day Wrapped last opened in its own row, through a look written without it", () => {
    const db = openInMemoryDatabase();
    const settings = new SettingsStore(db);
    settings.setAppearance({ theme: "dark", size: 125, usageWrappedOpened: "2026-12-05" });
    settings.setAppearance({ theme: "light", size: 125 });
    expect(new SettingsStore(db).getAppearance()).toMatchObject({
      theme: "light",
      usageWrappedOpened: "2026-12-05",
    });
    const row = JSON.parse(
      (
        db.prepare("SELECT value FROM settings WHERE key = ?").get("appearance") as {
          value: string;
        }
      ).value,
    );
    expect(row).not.toHaveProperty("usageWrappedOpened");
  });

  // The approved plan (INF-3674): a Settings choice overrides the computer's
  // language, and an older build still reads the rest of the look.
  it("keeps the language choice in its own row, and a look without one follows the computer", () => {
    const db = openInMemoryDatabase();
    const settings = new SettingsStore(db);
    settings.setAppearance({ theme: "light", size: 125, language: "ja" });
    // A theme change writes the whole look it read, language included.
    settings.setAppearance({ ...settings.getAppearance(), theme: "dark" });
    expect(new SettingsStore(db).getAppearance()).toMatchObject({
      theme: "dark",
      size: 125,
      language: "ja",
    });
    const row = JSON.parse(
      (
        db.prepare("SELECT value FROM settings WHERE key = ?").get("appearance") as {
          value: string;
        }
      ).value,
    );
    expect(appearanceSchema.omit({ language: true }).safeParse(row).success).toBe(true);
    expect(row.language).toBeUndefined();
    const { language: _chosen, ...followComputer } = settings.getAppearance();
    settings.setAppearance(followComputer);
    expect(new SettingsStore(db).getAppearance().language).toBeUndefined();
    expect(new SettingsStore(db).getAppearance().theme).toBe("dark");
  });

  // The approved plan for color themes (INF-6888, part 1): the theme is its own row beside
  // its base, an older build reads the appearance row unchanged, and when that older build
  // switches Dark or Light the base wins and the theme is dropped.
  it("keeps the color theme in its own row, and drops it when an older build switches the base", () => {
    const db = openInMemoryDatabase();
    const settings = new SettingsStore(db);
    settings.setAppearance({ theme: "dark", washStrength: 30, colorTheme: "dracula" });
    expect(new SettingsStore(db).getAppearance()).toMatchObject({
      theme: "dark",
      washStrength: 30,
      colorTheme: "dracula",
    });
    const readRow = (key: string) =>
      JSON.parse(
        (db.prepare("SELECT value FROM settings WHERE key = ?").get(key) as { value: string })
          .value,
      );
    expect(readRow("color-theme")).toEqual({ theme: "dracula", base: "dark" });
    const row = readRow("appearance");
    expect(row.colorTheme).toBeUndefined();
    expect(appearanceSchema.omit({ colorTheme: true }).safeParse(row).success).toBe(true);

    // An older build knows only the appearance row: it switches to Light there.
    db.prepare("UPDATE settings SET value = ? WHERE key = ?").run(
      JSON.stringify({ ...row, theme: "light" }),
      "appearance",
    );
    expect(new SettingsStore(db).getAppearance().theme).toBe("light");
    expect(new SettingsStore(db).getAppearance().colorTheme).toBeUndefined();

    // Picking Dark or Light is a look with no color theme: the row goes.
    settings.setAppearance({ theme: "dark", colorTheme: "tokyo-night" });
    settings.setAppearance({ theme: "light" });
    expect(db.prepare("SELECT 1 FROM settings WHERE key = ?").get("color-theme")).toBeUndefined();
  });

  // The approved plan for color themes (INF-6888, part 2): the person's own themes are a row
  // of their own, a look without them keeps them, an empty list removes the row, and an
  // older build still reads the appearance row.
  it("keeps the person's own color themes in their own row", () => {
    const db = openInMemoryDatabase();
    const settings = new SettingsStore(db);
    const terminal = {
      id: "own-old-terminal",
      name: "Old terminal",
      colors: {
        background: "#020a03",
        text: "#3ddc5a",
        accent: "#8dff9c",
        hot: "#ffd23d",
        danger: "#ff5a4d",
        captain: "#b99aff",
      },
    };
    settings.setOwnList({ themes: [terminal] });
    settings.setAppearance({ theme: "dark", colorTheme: "own-old-terminal" });
    const readRow = (key: string) =>
      JSON.parse(
        (db.prepare("SELECT value FROM settings WHERE key = ?").get(key) as { value: string })
          .value,
      );
    expect(readRow("own-color-themes")).toEqual({ themes: [terminal] });
    expect(
      appearanceSchema
        .omit({ colorTheme: true, ownColorThemes: true })
        .safeParse(readRow("appearance")).success,
    ).toBe(true);
    expect(readRow("appearance").ownColorThemes).toBeUndefined();

    // A look sent without them, as a view that does not read them sends it, keeps them.
    settings.setAppearance({ theme: "light" });
    expect(new SettingsStore(db).getAppearance()).toMatchObject({
      theme: "light",
      ownColorThemes: [terminal],
    });
    // INF-9312's approved plan, part 2: a look carrying an older copy of the list changes nothing.
    settings.setAppearance({ theme: "light", ownColorThemes: [] });
    expect(new SettingsStore(db).getOwnList().themes).toEqual([terminal]);
    settings.setOwnList({ themes: [] });
    expect(new SettingsStore(db).getAppearance().ownColorThemes).toBeUndefined();
    expect(
      db.prepare("SELECT 1 FROM settings WHERE key = ?").get("own-color-themes"),
    ).toBeUndefined();
  });

  // The approved plan (INF-3982, direction B): any installed font for the
  // app, reading and code, kept across a restart, while an older build,
  // which reads the appearance row strictly, still reads the rest of the look.
  it("keeps the font choice in its own row, and a look without one takes Infinitary's own", () => {
    const db = openInMemoryDatabase();
    const settings = new SettingsStore(db);
    settings.setAppearance({ theme: "light", fonts: { app: "Inter", code: "ui-monospace" } });
    settings.setAppearance({ ...settings.getAppearance(), theme: "dark" });
    expect(new SettingsStore(db).getAppearance()).toMatchObject({
      theme: "dark",
      fonts: { app: "Inter", code: "ui-monospace" },
    });
    const row = JSON.parse(
      (
        db.prepare("SELECT value FROM settings WHERE key = ?").get("appearance") as {
          value: string;
        }
      ).value,
    );
    expect(appearanceSchema.omit({ fonts: true, language: true }).safeParse(row).success).toBe(
      true,
    );
    const { fonts: _chosen, ...ownFonts } = settings.getAppearance();
    settings.setAppearance(ownFonts);
    expect(new SettingsStore(db).getAppearance().fonts).toBeUndefined();
    expect(new SettingsStore(db).getAppearance().theme).toBe("dark");
  });

  it("keeps the panels the captain moved", () => {
    const settings = store();
    settings.setLayout({
      collapsedPanels: { activity: false, now: true },
      hiddenPanels: {},
      placements: {},
    });
    expect(settings.getLayout()).toEqual({
      collapsedPanels: { activity: false, now: true },
      hiddenPanels: {},
      placements: {},
    });
  });

  // INF-2344: the arrangement lives in a row of its own, because a build
  // from before it reads the `layout` row strictly and would drop every
  // collapse choice on a key it does not know (docs/saved-data-compatibility.md).
  it("keeps the arrangement and the More pick out of the layout row an older build reads", () => {
    const db = openInMemoryDatabase();
    const settings = new SettingsStore(db);
    const arrangement = {
      left: { top: [], bottom: ["activity"] },
      right: { top: ["tokyo-clock"], bottom: ["now", "knowledge"] },
    };
    settings.setLayout({
      collapsedPanels: { now: true },
      hiddenPanels: {},
      placements: {},
      arrangement,
      morePick: "tokyo-clock",
    });
    const row = (key: string) =>
      JSON.parse(
        (db.prepare("SELECT value FROM settings WHERE key = ?").get(key) as { value: string })
          .value,
      );
    // The keys the layout row held before the arrangement existed.
    expect(Object.keys(row("layout")).sort()).toEqual([
      "collapsedPanels",
      "hiddenPanels",
      "placements",
    ]);
    expect(row("panel-arrangement")).toEqual({ arrangement, morePick: "tokyo-clock" });
    // A write without an arrangement, as an older build makes, keeps it.
    settings.setLayout({ collapsedPanels: {}, hiddenPanels: { now: true }, placements: {} });
    expect(settings.getLayout()).toEqual({
      collapsedPanels: {},
      hiddenPanels: { now: true },
      placements: {},
      arrangement,
      morePick: "tokyo-clock",
    });
  });

  // INF-12223: each panel's projects live in a row of their own for the same
  // reason, and Reset to defaults and an older build's writes keep them.
  it("keeps each panel's projects out of the layout row an older build reads, and through a write that carries none", () => {
    const db = openInMemoryDatabase();
    const settings = new SettingsStore(db);
    const row = (key: string) =>
      (
        db.prepare("SELECT value FROM settings WHERE key = ?").get(key) as
          | { value: string }
          | undefined
      )?.value;
    settings.setLayout({
      collapsedPanels: {},
      hiddenPanels: {},
      placements: {},
      panelProjects: { now: ["proj-api", "proj-site"] },
    });
    expect(Object.keys(JSON.parse(row("layout") ?? "{}")).sort()).toEqual([
      "collapsedPanels",
      "hiddenPanels",
      "placements",
    ]);
    expect(JSON.parse(row("panel-projects") ?? "null")).toEqual({
      panels: { now: ["proj-api", "proj-site"] },
    });
    settings.setLayout({ collapsedPanels: { now: true }, hiddenPanels: {}, placements: {} });
    expect(new SettingsStore(db).getLayout()).toEqual({
      collapsedPanels: { now: true },
      hiddenPanels: {},
      placements: {},
      panelProjects: { now: ["proj-api", "proj-site"] },
    });
    // Every panel back on All projects leaves no row.
    settings.setLayout({
      collapsedPanels: {},
      hiddenPanels: {},
      placements: {},
      panelProjects: {},
    });
    expect(row("panel-projects")).toBeUndefined();
    expect(settings.getLayout().panelProjects).toBeUndefined();
  });

  it("answers the default for an unreadable row rather than throwing", () => {
    const db = openInMemoryDatabase();
    const settings = new SettingsStore(db);
    const write = db.prepare("INSERT INTO settings (key, value) VALUES (?, ?)");
    write.run("appearance", JSON.stringify({ theme: "sepia" }));
    write.run("layout", "{not json");
    expect(settings.getAppearance()).toEqual({
      theme: "dark",
      washStrength: 40,
      size: 100,
      showCrewModelNames: true,
      crewLabels: DEFAULT_CREW_LABELS,
    });
    expect(settings.getLayout()).toEqual({ collapsedPanels: {}, hiddenPanels: {}, placements: {} });
  });
});

describe("dictation", () => {
  // A move carries the first mate's database, never the microphone choice (docs/view.md).
  it("keeps the old switch, key and first hold on the original computer alone", async () => {
    const db = openInMemoryDatabase();
    const dir = scratchDir("dictation-previous-");
    const previous = { enabled: false, key: "MetaRight" };
    db.prepare("INSERT INTO settings (key, value) VALUES (?, ?)").run(
      "dictation",
      JSON.stringify(previous),
    );
    new SettingsStore(db).setFlag("voice-mic-primed", true);
    const original = await new SettingsStore(db).openDictation(dir);
    expect(original.choice).toEqual(previous);
    expect((await original.read()).primed).toBe(true);
    const destination = await new SettingsStore(db, "ControlRight").openDictation(
      scratchDir("dictation-destination-"),
    );
    expect(destination.choice).toEqual({ enabled: true, key: "ControlRight" });
    expect((await destination.read()).primed).toBe(false);
    const reopened = await new SettingsStore(db).openDictation(dir);
    expect(reopened.choice).toEqual(previous);
    expect((await reopened.read()).primed).toBe(true);
    db.close();
  });

  it("defaults on and retains the selected key while off, including in a fresh store", async () => {
    const db = openInMemoryDatabase();
    const dir = scratchDir("dictation-choice-");
    const settings = await new SettingsStore(db).openDictation(dir);
    expect(settings.choice).toEqual(DEFAULT_DICTATION);
    await settings.set({ enabled: false, key: "ControlRight" });
    const reopened = await new SettingsStore(db).openDictation(dir);
    expect(reopened.choice).toEqual({ enabled: false, key: "ControlRight" });
    db.close();
  });

  // The first hold and a handoff to a view can arrive while settings are saving (docs/saved-data-compatibility.md).
  it("keeps a first hold between two edits in order through an immediate reopen", async () => {
    const choices = dictationKeySchema.options.flatMap((key) =>
      [false, true].map((enabled) => ({ enabled, key })),
    );
    for (const first of choices) {
      for (const last of choices) {
        const dir = scratchDir("dictation-handoff-");
        const local = await ComputerDictation.open(dir, "AltRight");
        const [, , between, , reopened] = await Promise.all([
          local.set(first),
          local.prime(),
          local.read(),
          local.set(last),
          ComputerDictation.open(dir, "AltRight"),
        ]);
        expect(between).toMatchObject({ choice: first, primed: first.enabled });
        expect(local.choice).toEqual(last);
        expect(await reopened.read()).toMatchObject({ choice: last, primed: first.enabled });
      }
    }
  });

  it("never enables the microphone from an unreadable file or a failed save, then accepts a later edit", async () => {
    const dir = scratchDir("dictation-unreadable-");
    const path = join(dir, "dictation.json");
    await mkdir(path);
    const local = await ComputerDictation.open(dir, "AltRight");
    expect(local.choice.enabled).toBe(false);
    await expect(local.set(DEFAULT_DICTATION)).rejects.toThrow();
    expect(local.choice.enabled).toBe(false);
    await rm(path, { recursive: true });
    await local.set(DEFAULT_DICTATION);
    expect(local.choice).toEqual(DEFAULT_DICTATION);
  });
});

// FORK-909 (the captain: "I like greedy hat reallocation in cursorless"): Hat stability is kept
// in a row of its own, so the hats row stays the one a build from before it strictly reads, a
// hats row that build saved still reads with its other choices, and a view from before it, which
// saves the hats row without the field, leaves the captain's pick as it was.
it("keeps hat stability beside the hats row an older build reads, and through its saves", () => {
  const db = openInMemoryDatabase();
  try {
    const settings = new SettingsStore(db);
    const readRow = (key: string) =>
      (
        db.prepare("SELECT value FROM settings WHERE key = ?").get(key) as
          | { value: string }
          | undefined
      )?.value;
    const older = { ...DEFAULT_HATS, sizeAdjustment: 20 };
    settings.setHats(older);
    expect(new SettingsStore(db).getHats()).toEqual(older);
    settings.setHats({ ...older, stability: "balanced" });
    expect(new SettingsStore(db).getHats()).toEqual({ ...older, stability: "balanced" });
    const kept = hatsSettingsSchema.omit({ stability: true }).strict();
    expect(kept.parse(JSON.parse(readRow("hats") ?? "null"))).toEqual(older);
    settings.setHats({ ...older, sizeAdjustment: 30 });
    expect(new SettingsStore(db).getHats()).toEqual({
      ...older,
      sizeAdjustment: 30,
      stability: "balanced",
    });
  } finally {
    db.close();
  }
});

it("keeps personal resources off until explicitly enabled and persists the choice", () => {
  const db = openInMemoryDatabase();
  try {
    const settings = new SettingsStore(db);
    expect(settings.getPersonalResourcesEnabled()).toBe(false);
    settings.setPersonalResourcesEnabled(true);
    expect(new SettingsStore(db).getPersonalResourcesEnabled()).toBe(true);
    settings.setPersonalResourcesEnabled(false);
    expect(new SettingsStore(db).getPersonalResourcesEnabled()).toBe(false);
  } finally {
    db.close();
  }
});

/**
 * Intent (FORK-907 part cheatsheet-panel): the Cheatsheet panel switch is on in
 * every home, is a saved row of its own, and never touches the strict `hats`
 * row, which a build that does not know a new key resets to its defaults.
 */
describe("SettingsStore Cheatsheet panel switch", () => {
  it("is on in a home that never saved it, and when its row cannot be read", () => {
    const db = openInMemoryDatabase();
    const settings = new SettingsStore(db);
    expect(settings.getCursorlessCheatsheet()).toEqual({ enabled: true });
    db.prepare("INSERT INTO settings (key, value) VALUES (?, ?)").run(
      "cursorlessCheatsheet",
      '{"enabled":"later"}',
    );
    expect(settings.getCursorlessCheatsheet()).toEqual({ enabled: true });
  });

  it("saves off without changing the hats row", () => {
    const settings = new SettingsStore(openInMemoryDatabase());
    const hats = { ...settings.getHats(), enabled: true };
    settings.setHats(hats);
    settings.setCursorlessCheatsheet({ enabled: false });
    expect(settings.getCursorlessCheatsheet()).toEqual({ enabled: false });
    expect(settings.getHats()).toEqual(hats);
  });
});

/**
 * Intent: word separators are a setting (the captain's answer on the Cursorless
 * hats card, Dec 17), kept in a row of their own so a build that does not know
 * them never resets the strict `hats` row, and VS Code's default (`_`) where
 * nothing readable was saved.
 */
describe("SettingsStore Cursorless word separators", () => {
  const VS_CODE_DEFAULT = { wordSeparators: ["_"] };

  it("reads VS Code's default in a home that never saved them, and when the row cannot be read", () => {
    const db = openInMemoryDatabase();
    const settings = new SettingsStore(db);
    expect(settings.getCursorlessEngine()).toEqual(VS_CODE_DEFAULT);
    db.prepare("INSERT INTO settings (key, value) VALUES (?, ?)").run(
      "cursorlessEngine",
      '{"wordSeparators":["__"]}',
    );
    expect(settings.getCursorlessEngine()).toEqual(VS_CODE_DEFAULT);
  });

  it("keeps its own values when a later build saved a key this one does not know", () => {
    const db = openInMemoryDatabase();
    db.prepare("INSERT INTO settings (key, value) VALUES (?, ?)").run(
      "cursorlessEngine",
      '{"wordSeparators":["_","-"],"decorationDebounceDelayMs":80}',
    );
    expect(new SettingsStore(db).getCursorlessEngine()).toEqual({ wordSeparators: ["_", "-"] });
  });

  it("saves the separators without changing the hats row", () => {
    const settings = new SettingsStore(openInMemoryDatabase());
    const hats = { ...settings.getHats(), sizeAdjustment: 20 };
    settings.setHats(hats);
    settings.setCursorlessEngine({ wordSeparators: ["_", "-"] });
    expect(settings.getCursorlessEngine()).toEqual({ wordSeparators: ["_", "-"] });
    expect(settings.getHats()).toEqual(hats);
  });
});

/**
 * INF-16688's plan keeps how calls sound in a row of its own, `live-voice-style`,
 * apart from `live-voice`, whose strict schema in older builds would read an
 * extra key as no pick (docs/saved-data/how-calls-sound.md).
 */
describe("how calls sound, saved", () => {
  const write = (db: ReturnType<typeof openInMemoryDatabase>, key: string, value: unknown) =>
    db
      .prepare("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)")
      .run(key, JSON.stringify(value));
  const row = (db: ReturnType<typeof openInMemoryDatabase>, key: string) =>
    JSON.parse(
      (db.prepare("SELECT value FROM settings WHERE key = ?").get(key) as { value: string }).value,
    );

  it("reads Standard with no speaker when nothing was saved, and when a later build's value cannot be read", () => {
    const db = openInMemoryDatabase();
    const settings = new SettingsStore(db);
    expect(settings.getLiveVoiceStyle()).toEqual({
      version: 1,
      pace: "standard",
      wait: "standard",
      speakers: {},
    });
    write(db, "live-voice-style", { version: 2, pace: "slowest" });
    expect(settings.getLiveVoiceStyle()).toEqual(DEFAULT_LIVE_VOICE_STYLE);
  });

  it("writes its own row and leaves the pick's row as an older build reads it", () => {
    const db = openInMemoryDatabase();
    const settings = new SettingsStore(db);
    const pick = {
      version: 1,
      pick: { source: "xai", model: "grok-voice-latest" },
      approvals: { xai: 1 },
    };
    settings.setLiveVoice(pick as Parameters<SettingsStore["setLiveVoice"]>[0]);
    settings.setLiveVoiceStyle({
      ...DEFAULT_LIVE_VOICE_STYLE,
      pace: "slower",
      speakers: { "xai/grok-voice-latest": "ara" },
    });
    expect(row(db, "live-voice")).toEqual(pick);
    expect(row(db, "live-voice-style")).toEqual({
      version: 1,
      pace: "slower",
      wait: "standard",
      speakers: { "xai/grok-voice-latest": "ara" },
    });
  });

  it("keeps a later build's own keys through this build's read and write", () => {
    const db = openInMemoryDatabase();
    const settings = new SettingsStore(db);
    write(db, "live-voice-style", {
      version: 1,
      pace: "faster",
      wait: "longer",
      speakers: {},
      refused: { "xai/grok-voice-latest": { pace: "faster", wait: "standard", loudness: "soft" } },
      laterKey: { kept: true },
    });
    settings.setLiveVoiceStyle({ ...settings.getLiveVoiceStyle(), pace: "standard" });
    expect(row(db, "live-voice-style")).toEqual({
      version: 1,
      pace: "standard",
      wait: "longer",
      speakers: {},
      refused: { "xai/grok-voice-latest": { pace: "faster", wait: "standard", loudness: "soft" } },
      laterKey: { kept: true },
    });
  });
});

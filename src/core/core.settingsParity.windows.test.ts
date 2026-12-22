import type { SavedOwnStyle } from "@shared/ambientOwn";
import { knownPanels } from "@shared/panelArrangement";
import type { Appearance, Layout } from "@shared/preferences";
import type { UpdateStatus } from "@shared/update";
import { answerKeyReminders, answerWindowAsk } from "@shared/windowAnswer";
import { WINDOW_ASK_WORDS } from "@shared/windowAsks";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  device,
  parityTools,
  startParityCore,
  stopParityCore,
} from "../../tests/helpers/settingsParity";
import type { Core } from "./index";
import { panelChange } from "./personal/panelChange";

// This file is not about the utility-QoS clamp, so what the product spawns
// runs at this run's own priority (tests/helpers/unclampedQos.ts).
vi.mock("./utilityQos", async (importOriginal) =>
  (await import("../../tests/helpers/unclampedQos")).unclampedQos(importOriginal),
);

/**
 * The captain's ask (INF-5326, piece 1 INF-5354), for a computer's own window: the first
 * mate's Settings changes that a Mac's window answers and reads back, from the same
 * requests the whole core takes.
 */
describe("the first mate's Settings actions in a named computer's window", () => {
  let userDataDir: string;
  let core: Core;
  const { tool, operations, asked, appearance } = parityTools(() => core);

  beforeAll(async () => {
    ({ core, userDataDir } = await startParityCore());
  }, 60_000);

  afterAll(async () => {
    await stopParityCore(core, userDataDir);
  });

  /**
   * The captain's pick on the review (add-window-target): what the first mate
   * changes of a window's own Settings goes to the window the captain names.
   * A Mac's window answers the live frame here through the window's own
   * answer (`answerWindowAsk`), from a look and key reminder of its own, as
   * `ViewBackend` answers from that Mac's own look.
   */
  const playWindow = (
    deviceId: string,
    own: {
      appearance: Appearance;
      layout?: Layout;
      reminders?: boolean;
      typingMark?: boolean;
      update?: UpdateStatus;
      /** The window's own Settings edit, made after the first mate read its look. */
      editsAfterRead?: (appearance: Appearance) => Appearance;
      /** The window's own Settings edit, made after the first mate read its layout. */
      layoutEditsAfterRead?: (layout: Layout) => Layout;
    },
  ) =>
    vi
      .spyOn(core.services.workDevices, "liveToView")
      .mockImplementation((to, channel, payload, change, one) => {
        if (to !== deviceId || channel !== "inf:view:ask" || change !== "window-asks" || !one)
          return false;
        void answerWindowAsk(
          payload,
          deviceId,
          async (asked, args) => {
            if (asked === "inf:settings:appearance:get") return own.appearance;
            if (asked === "inf:settings:appearance:set") {
              own.appearance = args[0] as Appearance;
              return own.appearance;
            }
            if (asked === "inf:settings:layout:get" && own.layout) return own.layout;
            if (asked === "inf:settings:layout:set") {
              own.layout = args[0] as Layout;
              return own.layout;
            }
            if ((asked === "inf:update:check" || asked === "inf:update:status") && own.update)
              return own.update;
            return answerKeyReminders(
              {
                current: () => ({
                  on: own.reminders ?? true,
                  pressed: {},
                  typingMark: own.typingMark,
                }),
                change: (next) => {
                  if (typeof next === "boolean") own.reminders = next;
                  else own.typingMark = next.typingMark;
                  return { on: own.reminders ?? true, pressed: {}, typingMark: own.typingMark };
                },
              },
              asked,
              args,
            );
          },
          (id, answer) =>
            core.dispatch("inf:view:answer", [id, answer], { kind: "captain", view: deviceId }),
        ).then(() => {
          // The window's own Settings change something after its look was read.
          if (own.editsAfterRead) {
            own.appearance = own.editsAfterRead(own.appearance);
            own.editsAfterRead = undefined;
          }
          if (own.layoutEditsAfterRead && own.layout) {
            own.layout = own.layoutEditsAfterRead(own.layout);
            own.layoutEditsAfterRead = undefined;
          }
        });
        return true;
      });

  // The approved plan's part 1 (panel setting changes from another computer's window): a
  // window's own setting pressed in a panel there changes that window and, as the first
  // mate's change there does, its Activity line names the computer. A run of presses there
  // settles as one line (docs/orchestrator-contract.md, "Settled runs"), apart from this
  // computer's own run on the same setting.
  it("changes the look of the Mac whose panel was pressed, naming that Mac on Activity", async () => {
    const devices = vi
      .spyOn(core.services.computers, "list")
      .mockReturnValue([device({ id: "studio", name: "Studio" })]);
    const theirs: Parameters<typeof playWindow>[1] = {
      appearance: { ...(await appearance()), usageUnit: "tokens" },
    };
    const window = playWindow("studio", theirs);
    const was = await appearance();
    try {
      await core.dispatch("inf:settings:appearance:set", [{ ...was, usageUnit: "usd" }]);
      const here = await appearance();
      const before = operations().length;
      const titles = () =>
        operations()
          .slice(before)
          .map((task) => task.title);
      const press = (unit: string, where?: { view: string }) =>
        panelChange(
          core.dispatch,
          () => "Look",
          "look",
          "usage-unit",
          { unit },
          where,
          async (view) => (view === "studio" ? { deviceId: "studio", name: "Studio" } : null),
        );
      expect(await press("usd", { view: "studio" })).toEqual({ ok: true });
      expect(theirs.appearance.usageUnit).toBe("usd");
      expect(await appearance()).toEqual(here);
      expect(titles()).toEqual(["usage shown in usd on Studio"]);
      expect(await press("tokens", { view: "studio" })).toEqual({ ok: true });
      expect(theirs.appearance.usageUnit).toBe("tokens");
      expect(titles()).toEqual([]);
      expect(await press("tokens")).toEqual({ ok: true });
      expect(await press("usd", { view: "studio" })).toEqual({ ok: true });
      expect(titles()).toEqual(["usage shown in tokens", "usage shown in usd on Studio"]);
    } finally {
      await core.dispatch("inf:settings:appearance:set", [was]);
      window.mockRestore();
      devices.mockRestore();
    }
  });

  it("changes the named Mac's own look through its window, and leaves this computer's alone", async () => {
    const devices = vi
      .spyOn(core.services.computers, "list")
      .mockReturnValue([device({ id: "studio", name: "Studio" })]);
    const theirs: Parameters<typeof playWindow>[1] = {
      appearance: { ...(await appearance()), usageUnit: "tokens" },
    };
    const window = playWindow("studio", theirs);
    try {
      const here = await appearance();
      const before = operations().length;
      const answer = await tool("app_change").run({
        action: "usage-unit",
        value: { unit: "usd" },
        evidence: "Show dollars on this Mac.",
        computer: "studio",
      });
      expect(JSON.parse(answer.text).current).toEqual({ unit: "usd" });
      expect(theirs.appearance.usageUnit).toBe("usd");
      expect(await appearance()).toEqual(here);
      expect(
        operations()
          .slice(before)
          .map((task) => task.title),
      ).toEqual(["usage shown in usd on Studio"]);
      // A setting of the first mate's computer is never asked of a window.
      const refused = await tool("app_change").run({
        action: "decision-use-off",
        value: { use: "anything" },
        evidence: "Turn it off there.",
        computer: "Studio",
      });
      expect(refused.text).toContain("only for a window's own setting");
      const unknown = await tool("app_change").run({
        action: "usage-unit",
        value: { unit: "tokens" },
        evidence: "Tokens on the laptop.",
        computer: "Laptop",
      });
      expect(unknown.text).toContain("No computer that controls this one is named Laptop");

      // Its own Settings switch to a light theme after the first mate read its look:
      // the first mate's change of the usage unit keeps that edit, and its one
      // Activity line is the usage unit alone, never the window's own theme.
      theirs.appearance = { ...theirs.appearance, theme: "dark" };
      theirs.editsAfterRead = (look) => ({ ...look, theme: "light" });
      const overlapped = operations().length;
      await tool("app_change").run({
        action: "usage-unit",
        value: { unit: "tokens" },
        evidence: "Back to tokens on Studio.",
        computer: "Studio",
      });
      expect(theirs.appearance).toMatchObject({ theme: "light", usageUnit: "tokens" });
      expect(await appearance()).toEqual(here);
      expect(
        operations()
          .slice(overlapped)
          .map((task) => task.title),
      ).toEqual(["usage shown in tokens on Studio"]);

      // Its own Settings change the music after the first mate read it.
      const playThere = async (value: Record<string, unknown>) => {
        const was = operations().length;
        const answer = await tool("app_change").run({
          action: "ambient-music",
          value,
          evidence: "The music on Studio, please.",
          computer: "Studio",
        });
        return {
          text: answer.text,
          lines: operations()
            .slice(was)
            .map((task) => task.title),
        };
      };
      // Asked to play with no volume named while it moved from 40 to 70 there:
      // it plays, keeping that volume.
      theirs.appearance = { ...theirs.appearance, ambientMusic: false, ambientVolume: 40 };
      theirs.editsAfterRead = (look) => ({ ...look, ambientVolume: 70 });
      const played = await playThere({ on: true });
      expect(theirs.appearance).toMatchObject({ ambientMusic: true, ambientVolume: 70 });
      expect(played.lines).toHaveLength(1);
      // Asked to play at 40 while it moved from 40 to 70 there: nothing changes there.
      theirs.appearance = { ...theirs.appearance, ambientMusic: false, ambientVolume: 40 };
      theirs.editsAfterRead = (look) => ({ ...look, ambientVolume: 70 });
      const atForty = await playThere({ on: true, volume: 40 });
      expect(atForty.text).toContain(WINDOW_ASK_WORDS.changedThere(["ambientVolume"]));
      expect(atForty.lines).toEqual([]);
      expect(theirs.appearance).toMatchObject({ ambientMusic: false, ambientVolume: 70 });
      // Asked to keep playing music it switched off there: nothing changes there.
      theirs.appearance = { ...theirs.appearance, ambientMusic: true };
      theirs.editsAfterRead = (look) => ({ ...look, ambientMusic: false });
      const resumed = await playThere({ on: true });
      expect(resumed.text).toContain(WINDOW_ASK_WORDS.changedThere(["ambientMusic"]));
      expect(resumed.lines).toEqual([]);
      expect(theirs.appearance).toMatchObject({ ambientMusic: false });
      // Asked to play music it already started there: that part is done, and the volume is set.
      theirs.appearance = { ...theirs.appearance, ambientMusic: false, ambientVolume: 40 };
      theirs.editsAfterRead = (look) => ({ ...look, ambientMusic: true });
      const started = await playThere({ on: true, volume: 60 });
      expect(theirs.appearance).toMatchObject({ ambientMusic: true, ambientVolume: 60 });
      expect(started.lines).toHaveLength(1);

      // Its own Settings turn keep-maximized on after the read: the card size still changes.
      theirs.appearance = {
        ...theirs.appearance,
        defaultCardSize: "usual",
        keepCardsMaximized: false,
      };
      theirs.editsAfterRead = (look) => ({ ...look, keepCardsMaximized: true });
      const sized = await tool("app_change").run({
        action: "card-size",
        value: { size: "wide" },
        evidence: "Open cards wide on Studio.",
        computer: "Studio",
      });
      expect(sized.text).not.toContain(WINDOW_ASK_WORDS.changedThere(["keepCardsMaximized"]));
      expect(theirs.appearance).toMatchObject({
        defaultCardSize: "wide",
        keepCardsMaximized: true,
      });

      // Its own Settings hide another panel after the read: the move still runs, and
      // the hidden panel stays hidden.
      const [moved, other] = knownPanels(core.services.personal.snapshot());
      if (!moved || !other) throw new Error("The core knows fewer than two panels");
      theirs.layout = await core.dispatch("inf:settings:layout:get", []);
      theirs.layoutEditsAfterRead = (layout) => ({
        ...layout,
        hiddenPanels: { ...layout.hiddenPanels, [other.id]: true },
      });
      const homeLayout = await core.dispatch("inf:settings:layout:get", []);
      const move = await tool("app_change").run({
        action: "panel",
        value: { surface: moved.id, rail: moved.preferred.x === "left" ? "right" : "left" },
        evidence: "Move it across on Studio.",
        computer: "Studio",
      });
      expect(move.text).not.toContain("changed in this computer's own Settings");
      expect(theirs.layout?.hiddenPanels[other.id]).toBe(true);
      expect(theirs.layout?.arrangement).not.toEqual(homeLayout.arrangement);
      expect(await core.dispatch("inf:settings:layout:get", [])).toEqual(homeLayout);

      // Check for updates there checks that Mac's own app, and says where.
      theirs.update = {
        ...(await core.dispatch("inf:update:status", [])),
        currentVersion: "1.0.0",
        latestVersion: "1.0.1",
        updateAvailable: true,
      };
      const checked = operations().length;
      const update = await tool("app_change").run({
        action: "update-check",
        value: {},
        evidence: "Check for updates on Studio.",
        computer: "Studio",
      });
      expect(JSON.parse(update.text).answer).toMatchObject({ latest: "1.0.1", available: true });
      expect(
        operations()
          .slice(checked)
          .map((task) => task.title),
      ).toEqual(["checked for updates: 1.0.1 is ready on Studio"]);
    } finally {
      window.mockRestore();
      devices.mockRestore();
    }
  });

  it("asks this computer's own window for its key reminder, and says when no window answers", async () => {
    const window = playWindow("local", { appearance: await appearance(), reminders: true });
    try {
      const switched = await asked("key-reminders", { on: false });
      expect(switched.reply.current).toEqual({ on: false, typingMark: false });
      expect(switched.lines).toEqual(["key reminders off on this computer"]);
      // The approved keyboard mark uses the same action without changing the other switch.
      const mark = await asked("key-reminders", { typingMark: true });
      expect(mark.reply.current).toEqual({ on: false, typingMark: true });
      expect(mark.lines).toEqual(["letter shortcut mark enabled on this computer"]);
    } finally {
      window.mockRestore();
    }
    const unanswered = await tool("app_change").run({
      action: "key-reminders",
      value: { on: true },
      evidence: "Turn key reminders on.",
    });
    expect(unanswered.text).toContain("is not connected now");
  });

  // INF-9312 Part 1: app_state takes computer so the first mate reads the
  // remote window's values, and answers noWindow when disconnected. Part 2:
  // own styles and themes are one list kept here, so their lines and reads
  // answer this computer's list whichever window is named, and a read refuses computer.
  it("reads window settings from a named computer's window, own styles and themes from the one list, and refuses when disconnected", async () => {
    const devices = vi
      .spyOn(core.services.computers, "list")
      .mockReturnValue([device({ id: "studio", name: "Studio" })]);
    const studioStyle: SavedOwnStyle = {
      id: "own-studio-rain",
      name: "Studio rain",
      words: "soft rain on Studio",
      like: "deep-drift",
      bpm: 72,
    };
    const studioTheme = {
      id: "own-studio-moss",
      name: "Studio moss",
      colors: {
        background: "#08120c",
        text: "#d6f2df",
        accent: "#52d18a",
        hot: "#f2c14e",
        danger: "#e85d5d",
        captain: "#7db7ff",
      },
    };
    core.services.preferences.setOwnList({ styles: [studioStyle], themes: [studioTheme] });
    const theirs: Parameters<typeof playWindow>[1] = {
      appearance: {
        ...(await appearance()),
        usageUnit: "usd",
        ambientOwnStyles: [studioStyle],
        ambientStyle: studioStyle.id,
        ownColorThemes: [studioTheme],
        colorTheme: studioTheme.id,
      },
    };
    const window = playWindow("studio", theirs);
    const list = {
      style: { saved: [{ id: studioStyle.id, name: studioStyle.name }] },
      theme: { saved: [{ id: studioTheme.id, name: studioTheme.name }] },
    };
    try {
      // app_state with computer reads Studio's window values, and the one list for its lines.
      const studioLook = JSON.parse(
        (await tool("app_state").run({ area: "appearance", computer: "Studio" })).text,
      ) as Array<{ action: string; current: unknown }>;
      expect(studioLook.find((line) => line.action === "usage-unit")?.current).toEqual({
        unit: "usd",
      });
      expect(studioLook.find((line) => line.action === "ambient-music")?.current).toMatchObject({
        style: studioStyle.id,
      });
      expect(studioLook.find((line) => line.action === "ambient-own-style")?.current).toEqual(
        list.style,
      );
      expect(studioLook.find((line) => line.action === "own-theme")?.current).toEqual(list.theme);

      // Omitting computer reads this computer's window values and the same list.
      const homeLook = JSON.parse(
        (await tool("app_state").run({ area: "appearance" })).text,
      ) as Array<{ action: string; current: unknown }>;
      expect(homeLook.find((line) => line.action === "usage-unit")?.current).not.toEqual({
        unit: "usd",
      });
      expect(homeLook.find((line) => line.action === "ambient-own-style")?.current).toEqual(
        list.style,
      );

      // ambient.own-style and theme.own-theme read the one list, and refuse a computer.
      const readStyle = JSON.parse(
        (await tool("app_state").run({ read: "ambient.own-style", args: { name: "Studio rain" } }))
          .text,
      ).value;
      expect(readStyle).toEqual(studioStyle);
      const readTheme = JSON.parse(
        (await tool("app_state").run({ read: "theme.own-theme", args: { name: "Studio moss" } }))
          .text,
      ).value;
      expect(readTheme).toEqual(studioTheme);
      await expect(
        tool("app_state").run({
          read: "theme.own-theme",
          args: { name: "Studio moss" },
          computer: "Studio",
        }),
      ).rejects.toThrow(
        "Reads answer the first mate's computer; computer names a window only for a window's own setting.",
      );
    } finally {
      window.mockRestore();
    }

    // A disconnected window answers the existing noWindow words for app_state.
    try {
      const disconnectedState = await tool("app_state").run({
        area: "appearance",
        computer: "Studio",
      });
      expect(disconnectedState.text).toBe(WINDOW_ASK_WORDS.noWindow("Studio"));
    } finally {
      devices.mockRestore();
      core.services.preferences.setOwnList({ styles: [], themes: [] });
    }
  });

  // INF-9312 Part 1: every captain input path through the real core dispatcher
  // carries the paired computer it came from to the first mate, and omits it
  // when no other device is paired.
  it("carries captainPlace from a paired Mac through the core dispatcher on converse, card reply, /feedback, and suggest-tags", async () => {
    const studio = device({ id: "studio", name: "Studio" });
    const devices = vi.spyOn(core.services.devices, "list").mockReturnValue([studio]);
    const converse = vi.spyOn(core.services.firstmate, "converse").mockResolvedValue(undefined);
    const fromStudio = { kind: "captain" as const, view: studio.id };
    try {
      await core.dispatch("inf:converse", [{ text: "write me rain music" }], fromStudio);
      expect(converse.mock.calls.at(-1)?.[0]).toMatchObject({
        captainPlace: { kind: "computer", id: "studio", name: "Studio" },
      });

      const cardId = core.services.supervisor.addFirstmateCard({
        title: "Music style",
        body: "<p>Adjust tempo.</p>",
        actions: [{ id: "ok", label: "OK", default: true }],
      });
      await core.dispatch("inf:cards:reply", [cardId, "make it slower"], fromStudio);
      expect(converse.mock.calls.at(-1)?.[0]).toMatchObject({
        captainPlace: { kind: "computer", id: "studio", name: "Studio" },
      });

      await core.dispatch(
        "inf:task:steer",
        ["task-feedback-1", "/feedback rain is too loud"],
        fromStudio,
      );
      expect(converse.mock.calls.at(-1)?.[0]).toMatchObject({
        captainPlace: { kind: "computer", id: "studio", name: "Studio" },
      });

      const project = core.services.tasks.projects.scratch();
      if (!core.services.tagging) throw new Error("expected tagging service");
      const suggestion = vi.spyOn(core.services.tagging.tagger, "suggestion").mockReturnValue({
        projectId: project.id,
        key: project.key,
        name: project.name,
        reaches: { open: 1, week: 1, all: 1 },
        auto: false,
        answerer: null,
      });
      try {
        await core.dispatch(
          "inf:projects:suggest-tags",
          [{ projectId: project.id, words: "suggest tags" }],
          fromStudio,
        );
        expect(converse.mock.calls.at(-1)?.[0]).toMatchObject({
          captainPlace: { kind: "computer", id: "studio", name: "Studio" },
        });
      } finally {
        suggestion.mockRestore();
      }

      // With no paired devices, captainPlace is omitted.
      devices.mockReturnValue([]);
      await core.dispatch("inf:converse", [{ text: "switch to light" }]);
      expect((converse.mock.calls.at(-1)?.[0] as { captainPlace?: unknown })?.captainPlace).toBe(
        undefined,
      );
    } finally {
      converse.mockRestore();
      devices.mockRestore();
    }
  });
});

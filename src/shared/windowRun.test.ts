import { describe, expect, it } from "vitest";
import { COMMAND_IDS, KEYBOARD_COMMANDS, type PanelCommand, panelCommandId } from "./keyboard";
import {
  WINDOW_PRESS_COMMANDS,
  WINDOW_TARGETS,
  windowRunRefusal,
  windowTargetOf,
} from "./windowRun";

/**
 * `infinitary-axi window run` takes every command of the keyboard catalog
 * and every panel's, as the captain asked on the plan for driving every
 * Infinitary screen: a close, an edit and a change of state run as pressing
 * the key would, and the screen says why not when it cannot.
 */
describe("which window commands run from outside the window", () => {
  it("takes every catalog command, whatever its risk and scope", () => {
    for (const id of COMMAND_IDS) expect(windowRunRefusal(id), id).toBeNull();
  });

  it("takes the ones that closed, edited or changed state before", () => {
    for (const id of [
      "cards.done",
      "cards.decline",
      "cards.choice-1",
      "automation.pause-all",
      "updates.now",
      "message.take-back",
    ])
      expect(windowRunRefusal(id), id).toBeNull();
  });

  it("refuses a name no catalog or panel has", () => {
    expect(windowRunRefusal("nothing.here")).toContain("not a window command");
  });

  it("lets a panel's command through unseen, and judges it once the window names its panels", () => {
    const id = panelCommandId("tasks", "next");
    const panel: PanelCommand = { id, label: "Next task", panel: "Tasks", keys: [] };
    expect(windowRunRefusal(id)).toBeNull();
    expect(windowRunRefusal(id, [panel])).toBeNull();
    expect(windowRunRefusal(id, [])).toContain("not a window command");
  });

  it("names what each go-to command goes to, and that only those take a target", () => {
    expect(windowTargetOf("cards.go-to")).toBe("card");
    expect(windowTargetOf("tasks.go-to")).toBe("task");
    expect(windowTargetOf("panels.go-to")).toBe("panel");
    expect(windowTargetOf("cards.next")).toBeUndefined();
    for (const id of Object.keys(WINDOW_TARGETS)) expect(COMMAND_IDS).toContain(id);
  });

  it("lists the commands that press a card's button, all in the catalog", () => {
    for (const id of WINDOW_PRESS_COMMANDS) expect(KEYBOARD_COMMANDS).toHaveProperty(id);
  });
});

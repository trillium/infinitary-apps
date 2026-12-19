import * as m from "@shared/i18n/messages.generated";
import type { WindowRunAnswer } from "@shared/windowRun";
import { expect, test } from "vitest";
import { fakeBridge } from "./bridge";
import { freshHome, subscribed } from "./freshHome";
import { messageBox } from "./prompt";
import { openSize, openWindow } from "./window";

/**
 * Moving the window by name from outside it, as the captain asked for
 * `infinitary-axi window run <id>`: the shell page answers each ask the main
 * process sends as command search would: every catalog command runs as its
 * key would, refused only in the screen's own words, and the list holds each
 * command with why it cannot run now (docs/keyboard.md, "From outside the
 * window").
 */

const screenLabel = () =>
  document.querySelector("[data-screen-label]")?.getAttribute("data-screen-label");

test("a window command asked from outside runs, a card's button is refused only in the screen's own words, and the list holds every command", async () => {
  const bridge = fakeBridge(subscribed(freshHome()));
  bridge.answer("inf:keyboard:run-answer", { ok: true });
  bridge.answer("inf:keyboard:run", { ok: true });
  await openSize();
  await openWindow(bridge);
  await expect.poll(() => messageBox()?.disabled).toBe(false);

  const answered = async (id: string): Promise<WindowRunAnswer> => {
    await expect
      .poll(() => bridge.requests("inf:keyboard:run-answer").filter(([got]) => got === id).length)
      .toBe(1);
    return bridge
      .requests("inf:keyboard:run-answer")
      .find(([got]) => got === id)?.[1] as WindowRunAnswer;
  };

  // Section: Settings opens, as the Settings command's own key would.
  bridge.push("inf:keyboard:run-asked", {
    id: "open",
    ask: { kind: "run", command: "settings.open" },
  });
  expect(await answered("open")).toEqual({ ran: true, message: "ran" });
  await expect.poll(screenLabel).toBe("Settings");

  // Section: a card's button is asked as its key would be, and Settings being
  // open refuses it in the screen's own words, so nothing is pressed.
  bridge.push("inf:keyboard:run-asked", {
    id: "choice",
    ask: { kind: "run", command: "cards.choice-1" },
  });
  expect(await answered("choice")).toEqual({ ran: false, message: m.refuseSettingsIsOpen() });
  expect(bridge.requests("inf:cards:act")).toEqual([]);

  // Section: a name that is no window command.
  bridge.push("inf:keyboard:run-asked", {
    id: "nope",
    ask: { kind: "run", command: "nothing.here" },
  });
  expect(((await answered("nope")) as { ran: boolean }).ran).toBe(false);

  // Section: a focus move runs in the page, and a command only the main
  // process runs is asked of it by its id, as command search asks.
  bridge.push("inf:keyboard:run-asked", {
    id: "message",
    ask: { kind: "run", command: "focus.main-message" },
  });
  expect(await answered("message")).toEqual({ ran: true, message: "ran" });
  await expect.poll(() => document.activeElement === messageBox()).toBe(true);
  bridge.push("inf:keyboard:run-asked", {
    id: "larger",
    ask: { kind: "run", command: "size.larger" },
  });
  expect(await answered("larger")).toEqual({ ran: true, message: "ran" });
  expect(bridge.requests("inf:keyboard:run")).toEqual([["size.larger"]]);

  // Section: the list holds every command, a card's button and search
  // included, each with why it cannot run now: the focus move above went
  // home, where no card is shown.
  bridge.push("inf:keyboard:run-asked", { id: "list", ask: { kind: "list" } });
  const { commands } = (await answered("list")) as { commands: { id: string; refusal?: string }[] };
  const rows = new Map(commands.map((row) => [row.id, row]));
  expect(rows.has("settings.open")).toBe(true);
  expect(rows.get("cards.choice-1")?.refusal).toBe(m.refuseNoCardIsShown());
  expect(rows.has("commands.search")).toBe(true);
  expect([...new Set(bridge.unanswered)]).toEqual([]);
});

import { type CursorlessEngineSettings, DEFAULT_CURSORLESS_ENGINE } from "@shared/cursorlessEngine";
import { DEFAULT_HATS, HATS_LINE_HEIGHT_MARK, type HatsSettings } from "@shared/hats";
import type { Appearance } from "@shared/preferences";
import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import * as m from "../../src/shared/i18n/messages.generated";
import { fakeBridge } from "./bridge";
import { shown } from "./devicesTab";
import { freshHome, subscribed } from "./freshHome";
import { openSize, openWindow } from "./window";

/**
 * Intent: the captain's January 2027 ask about the two hats commands that command search greyed out
 * while Cursorless was off: "Regardless of what the settings say, that should be able to toggle it
 * on" (docs/hats.md, "Hats commands turn Cursorless on"). Each can be picked while Cursorless is off
 * and turns it on with what it names, and the Settings switch gives the refusal back.
 */

const row = (id: string) => document.querySelector<HTMLElement>(`[data-command="${id}"]`);
const refusal = (id: string) => row(id)?.querySelector("[data-command-refusal]")?.textContent;
const hats = () => document.querySelectorAll("[data-hats-overlay] [data-hat]").length;
const spaced = () => document.documentElement.hasAttribute(HATS_LINE_HEIGHT_MARK);

test("the hats commands turn Cursorless on from command search, and are refused only with their switch off", async () => {
  const home = subscribed(freshHome());
  const read = home["inf:settings:appearance:get"];
  if (!read || typeof read === "function") throw new Error("The home reads no appearance");
  const bridge = fakeBridge(home);
  let look: Appearance = { ...read, hatsLineHeight: false };
  bridge.answer("inf:settings:appearance:get", () => look);
  bridge.answer("inf:settings:appearance:set", (next) => {
    look = next;
    return look;
  });
  // Show hats at start is off, so hats that show came from the command itself.
  const off: HatsSettings = { ...DEFAULT_HATS, enabled: false, showOnStart: false };
  let saved = off;
  bridge.answer("inf:settings:hats:get", () => saved);
  bridge.answer("inf:settings:hats:set", (next: HatsSettings) => {
    saved = next;
    return saved;
  });
  let engine: CursorlessEngineSettings = DEFAULT_CURSORLESS_ENGINE;
  bridge.answer("inf:settings:cursorless-engine:get", () => engine);
  bridge.answer("inf:settings:cursorless-engine:set", (next) => {
    engine = next;
    return engine;
  });
  const turnOff = () => {
    saved = off;
    bridge.push("inf:settings:hats", off);
  };
  const search = async (id: string, words: string) => {
    bridge.push("inf:keyboard:command", { command: "commands.search" });
    await userEvent.fill(await shown("[data-command-search] input"), words);
    await expect.poll(() => row(id)?.ariaSelected).toBe("true");
  };
  await openSize();
  await openWindow(bridge);
  await shown("[data-prompt-dock] textarea");
  expect(hats()).toBe(0);

  // Section: Show or hide hats turns Cursorless on and shows the hats.
  await search("hats.toggle", m.commandHatsToggle());
  expect(row("hats.toggle")?.ariaDisabled).not.toBe("true");
  expect(refusal("hats.toggle")).toBeUndefined();
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => saved).toEqual({ ...off, enabled: true });
  await expect.poll(hats).toBeGreaterThan(0);
  expect(spaced()).toBe(false);

  // Section: with Cursorless on it hides them again and leaves Cursorless on.
  await search("hats.toggle", m.commandHatsToggle());
  await userEvent.keyboard("{Enter}");
  await expect.poll(hats).toBe(0);
  expect(saved.enabled).toBe(true);

  // Section: Turn line height for hats on or off turns both on, and the lines are spaced once hats show.
  turnOff();
  await search("hats.line-height", m.commandHatsLineHeight());
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => saved.enabled).toBe(true);
  await expect.poll(() => look.hatsLineHeight).toBe(true);
  bridge.push("inf:keyboard:command", { command: "hats.toggle" });
  await expect.poll(spaced).toBe(true);

  // Section: with the line height saved on already, the command keeps it on instead of flipping it off.
  turnOff();
  await expect.poll(spaced).toBe(false);
  bridge.push("inf:keyboard:command", { command: "hats.line-height" });
  await expect.poll(() => saved.enabled).toBe(true);
  bridge.push("inf:keyboard:command", { command: "hats.toggle" });
  await expect.poll(spaced).toBe(true);
  expect(look.hatsLineHeight).toBe(true);

  // Section: a save the home refuses leaves Cursorless off and says why.
  turnOff();
  await expect.poll(hats).toBe(0);
  bridge.answer("inf:settings:hats:set", () => {
    throw new Error("The settings could not be saved.");
  });
  bridge.push("inf:keyboard:command", { command: "hats.toggle" });
  await expect
    .poll(() => document.querySelector('[data-composer-notice="press"]')?.textContent ?? "")
    .toContain("The settings could not be saved.");
  expect(hats()).toBe(0);

  // Section: the Settings switch, usable while Cursorless is off, gives both refusals back.
  await userEvent.click(page.getByRole("button", { name: "Settings", exact: true }));
  await userEvent.click(page.getByRole("tab", { name: m.panelSettingsKeyboard(), exact: true }));
  const toggle = page.getByRole("switch", { name: m.settingsKeyboardCursorlessCommandsTurnOn() });
  await expect.element(toggle).toBeChecked();
  await userEvent.click(toggle);
  await expect.poll(() => engine.hatsCommandsTurnOn).toBe(false);
  await userEvent.keyboard("{Escape}");
  await expect.element(toggle).not.toBeInTheDocument();
  for (const [id, words] of [
    ["hats.toggle", m.commandHatsToggle()],
    ["hats.line-height", m.commandHatsLineHeight()],
  ] as const) {
    await search(id, words);
    expect(row(id)?.ariaDisabled).toBe("true");
    expect(refusal(id)).toBe(m.refuseCursorlessIsOff());
    await userEvent.keyboard("{Escape}");
  }
});

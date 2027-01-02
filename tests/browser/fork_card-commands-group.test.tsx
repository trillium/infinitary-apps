import type { CardCommandsView } from "@shared/fork_cardCommands";
import * as m from "@shared/i18n/messages.generated";
import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { ADDRESSES, held, openDevices, refusedAs, shown } from "./devicesTab";
import { freshHome } from "./freshHome";
import { openSize, openWindow } from "./window";

/**
 * Settings, Devices, Card commands (docs/required-actions.md, "Run on a
 * computer from any window"). The bug fixed: a switch turn or a terminal pick
 * showed only after the home answered, and a refused one went back with no
 * words. The class of `inf:card-commands:set` says the window draws the press
 * over the group's saved view (primitives/predicted-changes.md, "Classing a
 * change"), so the group shows a press before the home answers and takes a
 * refused one back with the home's reason.
 */

const STUDIO: CardCommandsView = {
  on: true,
  computers: [
    {
      id: "studio",
      name: "Studio",
      connected: true,
      current: true,
      installed: ["herdr", "wezterm", "system"],
      terminal: "herdr",
    },
  ],
};

const picked = () =>
  document.querySelector<HTMLInputElement>('input[name="card-commands-terminal-studio"]:checked')
    ?.value;

test("a press shows before the home answers, and one the home refuses goes back with its reason", async () => {
  const bridge = fakeBridge(freshHome());
  bridge.answer("inf:devices:list", []);
  bridge.answer("inf:devices:addresses", ADDRESSES);
  bridge.answer("inf:devices:sign-ins", []);
  bridge.answer("inf:devices:nearby", { state: "off", user: null, macs: [] });
  bridge.answer("inf:card-commands:get", STUDIO);
  const pick = held<CardCommandsView>();
  bridge.answer("inf:card-commands:set", () => pick.promise);
  await openSize();
  await openWindow(bridge);
  await openDevices();
  await shown('[data-card-commands="on"]');
  expect(picked()).toBe("herdr");

  await userEvent.click(page.getByRole("radio", { name: m.settingsCardCommandsWezterm() }));
  await expect.poll(picked).toBe("wezterm");
  expect(bridge.requests("inf:card-commands:set")).toEqual([
    [{ computer: "studio", terminal: "wezterm" }],
  ]);

  pick.reject(refusedAs("inf:card-commands:set", "Studio has no WezTerm."));
  await expect.poll(picked).toBe("herdr");
  const said = await shown('[data-setting="card-commands-terminal-studio"] [role="alert"]');
  expect(said.textContent).toContain("Studio has no WezTerm.");

  const turn = held<CardCommandsView>();
  bridge.answer("inf:card-commands:set", () => turn.promise);
  await userEvent.click(page.getByRole("switch", { name: m.settingsCardCommandsOn() }));
  await shown('[data-card-commands="off"]');
  expect(picked()).toBeUndefined();
  expect(bridge.requests("inf:card-commands:set")[1]).toEqual([{ on: false }]);
  turn.resolve({ ...STUDIO, on: false });
});

import type { CardCommandsSaved, CardTerminal } from "@shared/fork_cardCommands";
import { describe, expect, it } from "vitest";
import { CardCommandsHome } from "./fork_cardCommandsHome";

// FORK-1305 review: a words line naming a computer the home does not know is
// refused with the ids it does know, never saved and reported as set.

function homeHolding(
  saved: { value: CardCommandsSaved },
  installed: { here: CardTerminal[]; there: CardTerminal[] } = {
    here: ["wezterm", "system"],
    there: ["wezterm"],
  },
): CardCommandsHome {
  return new CardCommandsHome({
    saved: () => saved.value,
    save: (next) => {
      saved.value = next;
    },
    computers: () => [
      { id: "this-mac", name: "Studio", opens: true, connected: true, current: true },
      { id: "dev-2", name: "Laptop", opens: true, connected: true, current: true },
    ],
    isHome: (id) => id === "this-mac",
    localInstalled: () => installed.here,
    ask: async () => installed.there,
  });
}

describe("changing a computer's terminal", () => {
  it("saves the pick for a computer the home knows", async () => {
    const saved = { value: { on: true, terminals: {} } as CardCommandsSaved };
    await homeHolding(saved).change({ computer: "dev-2", terminal: "iterm" });
    expect(saved.value.terminals).toEqual({ "dev-2": "iterm" });
  });

  it("refuses an unknown computer, naming the known ids, and saves nothing", async () => {
    const saved = { value: { on: true, terminals: {} } as CardCommandsSaved };
    await expect(
      homeHolding(saved).change({ computer: "dev-9", terminal: "iterm" }),
    ).rejects.toThrow("The computers are: this-mac, dev-2.");
    expect(saved.value.terminals).toEqual({});
  });
});

// Captain, by voice: run in Herdr, not the standard macOS Terminal. The home names the terminal a computer will open.
describe("the terminal a card names for a computer", () => {
  const none = { value: { on: true, terminals: {} } as CardCommandsSaved };

  it("is Herdr for a computer not asked yet, then its own default once it has said what it has", async () => {
    const home = homeHolding(none, { here: ["herdr", "system"], there: ["wezterm", "system"] });
    expect(home.terminal("dev-2")).toBe("herdr");
    expect(await home.learn("dev-2")).toBe(true);
    expect(home.terminal("dev-2")).toBe("wezterm");
  });

  it("reads the home computer's own list without asking, and keeps a picked terminal", () => {
    const home = homeHolding(none, { here: ["wezterm", "system"], there: [] });
    expect(home.terminal("this-mac")).toBe("wezterm");
    const picked = { value: { on: true, terminals: { "this-mac": "iterm" } } as CardCommandsSaved };
    expect(homeHolding(picked).terminal("this-mac")).toBe("iterm");
  });
});

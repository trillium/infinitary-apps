import type { CardCommandsSaved } from "@shared/cardCommands";
import { describe, expect, it } from "vitest";
import { CardCommandsHome } from "./cardCommandsHome";

// FORK-1305 review: a words line naming a computer the home does not know is
// refused with the ids it does know, never saved and reported as set.

function homeHolding(saved: { value: CardCommandsSaved }): CardCommandsHome {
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
    localInstalled: () => ["wezterm", "system"],
    ask: async () => ["wezterm"],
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

import { describe, expect, it } from "vitest";
import { homeScreenStepComputers } from "./fork_homeScreenSteps";
import { screenWaits } from "./orchestrator/fork_screenLockWords";

/**
 * Intent (FORK-1935 and its review): no two point-and-click steps at one
 * computer ask the captain at once, whichever of the computer's names each
 * step gives, and with Show screen steps off nothing waits.
 */

const devices = () => [
  { id: "dev-7a21c9", name: "MacBook", ownName: "MacBook Air" },
  { id: "dev-3f9a20", name: "Desk" },
];
const pointerAt = (id: string, createdAt: number, taskId: string, where: string) => ({
  id,
  createdAt,
  taskId,
  screenStep: {
    where,
    kind: "by-hand" as const,
    input: "pointer" as const,
    whyOnlyYou: "Only you can answer a macOS dialog.",
  },
});

describe("the first mate's computer's screen-step facts", () => {
  it("takes a listed computer's name, own name and id, and the first mate's chosen and system names, as one screen each", () => {
    const computers = homeScreenStepComputers({
      home: () => "Studio",
      system: "Mac Studio",
      devices,
      appearance: () => ({}),
    });
    expect(
      Object.fromEntries(
        screenWaits(
          [
            pointerAt("card-microphone", 1, "task-handy", "MacBook"),
            pointerAt("card-ci-dialog", 2, "task-ci-user", "MacBook Air"),
            pointerAt("card-ci-keys", 3, "task-ci-keys", "dev-7a21c9"),
            pointerAt("card-keychain", 4, "task-heartbeat", "studio"),
            pointerAt("card-login", 5, "task-login", "Mac Studio"),
            pointerAt("card-desk", 6, "task-desk", "Desk"),
          ],
          computers,
        ),
      ),
    ).toEqual({
      "card-ci-dialog": "card-microphone",
      "card-ci-keys": "card-microphone",
      "card-login": "card-keychain",
    });
  });

  it("holds nothing while Show screen steps is off", () => {
    const computers = homeScreenStepComputers({
      home: () => "Studio",
      system: "Mac Studio",
      devices,
      appearance: () => ({ screenSteps: false }),
    });
    expect(computers.lockOn?.()).toBe(false);
    expect(
      screenWaits(
        [
          pointerAt("card-microphone", 1, "task-handy", "MacBook"),
          pointerAt("card-ci-dialog", 2, "task-ci-user", "MacBook"),
        ],
        computers,
      ).size,
    ).toBe(0);
  });
});

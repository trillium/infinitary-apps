import type { ScreenStep } from "@shared/fork_screenStep";
import { describe, expect, it } from "vitest";
import { homeScreenStepComputers, sendCardsAsScreenStepsMoves } from "./fork_homeScreenSteps";
import { screenWaits, withScreenWaits } from "./orchestrator/fork_screenLockWords";

/**
 * Intent (FORK-1935 and its review): no two point-and-click steps at one
 * computer ask the captain at once, whichever of the computer's names each
 * step gives, the task holding a computer keeps it until its last such step
 * there ends, and with Show screen steps off nothing waits.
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

  // The review of FORK-1935: the lock passed to an older task while the holder's next card was in use.
  it("remembers the task holding a computer from one read to the next, until its last pointer step there ends", () => {
    const computers = homeScreenStepComputers({
      home: () => "Studio",
      system: "Mac Studio",
      devices,
      appearance: () => ({}),
    });
    const microphone = pointerAt("card-microphone", 1, "task-handy", "MacBook");
    const ci = pointerAt("card-ci-dialog", 2, "task-ci-user", "MacBook Air");
    const accessibility = pointerAt("card-accessibility", 3, "task-handy", "dev-7a21c9");
    const read = (open: ReturnType<typeof pointerAt>[]) =>
      Object.fromEntries(screenWaits(open, computers));
    expect(read([microphone, ci, accessibility])).toEqual({ "card-ci-dialog": "card-microphone" });
    expect(read([ci, accessibility])).toEqual({ "card-ci-dialog": "card-accessibility" });
    expect(read([ci])).toEqual({});
    expect(read([ci, pointerAt("card-input-monitoring", 4, "task-handy", "MacBook")])).toEqual({
      "card-input-monitoring": "card-ci-dialog",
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

  // The review of FORK-1935: a waiting step pinged the captain as it went up, so the marks the
  // windows and notifiers read follow the switch, and the cards go out again as it moves.
  it("marks no step waiting while Show screen steps is off, and sends the cards again only as the switch moves", () => {
    let screenSteps: boolean | undefined = false;
    const computers = homeScreenStepComputers({
      home: () => "Studio",
      system: "Mac Studio",
      devices,
      appearance: () => ({ screenSteps }),
    });
    const open = [
      pointerAt("card-microphone", 1, "task-handy", "MacBook"),
      pointerAt("card-ci-dialog", 2, "task-ci-user", "MacBook"),
    ];
    const marks = () =>
      withScreenWaits(open, open, computers).flatMap((card) => {
        const step: ScreenStep = card.screenStep;
        return step.waitsFor ? [[card.id, step.waitsFor]] : [];
      });
    expect(marks()).toEqual([]);
    const listeners: ((value: { appearance: { screenSteps?: boolean | undefined } }) => void)[] =
      [];
    let sent = 0;
    sendCardsAsScreenStepsMoves(
      {
        subscribe: (listener) => {
          listeners.push(listener);
          return () => {};
        },
      },
      { screenSteps },
      () => {
        sent += 1;
      },
    );
    const write = (value: boolean | undefined) => {
      screenSteps = value;
      for (const listener of listeners) listener({ appearance: { screenSteps: value } });
    };
    write(false);
    expect(sent).toBe(0);
    // Settings keeps no row while the switch is on.
    write(undefined);
    expect(sent).toBe(1);
    expect(marks()).toEqual([["card-ci-dialog", "card-microphone"]]);
    write(true);
    expect(sent).toBe(1);
    write(false);
    expect(sent).toBe(2);
    expect(marks()).toEqual([]);
  });
});

import { describe, expect, it } from "vitest";
import {
  type ComputerNames,
  type LockedCard,
  lockedScreen,
  type ScreenHolders,
  screenLock,
} from "./fork_screenLock";
import type { ScreenStep } from "./fork_screenStep";

/**
 * Intent (FORK-1935, the captain's words): only point-and-click tasks take a
 * screen lock before the captain is asked for a go, so no two of them overlap -
 * "there are scenarios where multiple UI tasks can operate at the same time ...
 * interceptor tasks that did not need to point and click or type, that would
 * also be fine".
 */

const mic: ScreenStep = {
  where: "MacBook",
  kind: "privacy-switch",
  input: "pointer",
  open: "x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone",
  whyOnlyYou: "Only you can turn on a privacy switch.",
};
const dialog: ScreenStep = {
  where: "macbook",
  kind: "by-hand",
  input: "pointer",
  whyOnlyYou: "Only you can answer a macOS dialog.",
};
const adsTag: ScreenStep = {
  where: "MacBook",
  kind: "look",
  input: "none",
  open: "https://ads.google.com/",
  whyOnlyYou: "Only you can say the tag is the right one.",
};

const card = (
  id: string,
  createdAt: number,
  screenStep: ScreenStep | undefined,
  more: Partial<LockedCard> = {},
): LockedCard => ({ id, createdAt, ...(screenStep ? { screenStep } : {}), ...more });

const waitsOf = (waits: Map<string, LockedCard>) =>
  Object.fromEntries([...waits].map(([id, holder]) => [id, holder.id]));
const waiting = (cards: LockedCard[], computers: readonly ComputerNames[] = []) =>
  waitsOf(screenLock(cards, computers).waits);

describe("the screen lock", () => {
  it("lets the oldest pointer step at a computer hold it, in any case, and keeps another task's waiting", () => {
    expect(
      waiting([
        card("card-ci-dialog", 1003, dialog, { taskId: "task-ci-user" }),
        card("card-microphone", 1002, mic, { taskId: "task-handy" }),
      ]),
    ).toEqual({ "card-ci-dialog": "card-microphone" });
  });

  it("never holds back a step that needs no pointer or keys, a task-browser step or an unmarked card", () => {
    expect(
      waiting([
        card("card-microphone", 1002, mic, { taskId: "task-handy" }),
        card("card-ads-tag", 1004, adsTag, { taskId: "task-ads" }),
        card(
          "card-github-sign-in",
          1005,
          {
            where: "task browser",
            kind: "sign-in",
            input: "none",
            whyOnlyYou: "Only you hold the password and the code.",
          },
          { taskId: "task-push" },
        ),
        card("card-plain-question", 1006, undefined, { taskId: "task-name" }),
      ]),
    ).toEqual({});
  });

  it("lets the holding task's other pointer steps at that computer show beside it", () => {
    expect(
      waiting([
        card("card-microphone", 1002, mic, { taskId: "task-handy" }),
        card(
          "card-accessibility",
          1004,
          {
            ...mic,
            open: "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility",
          },
          { taskId: "task-handy" },
        ),
        card("card-ci-dialog", 1003, dialog, { taskId: "task-ci-user" }),
      ]),
    ).toEqual({ "card-ci-dialog": "card-microphone" });
  });

  it("passes on once the holder is put aside or ended, and a put-aside step holds nothing", () => {
    const ci = card("card-ci-dialog", 1003, dialog, { taskId: "task-ci-user" });
    expect(
      waiting([card("card-microphone", 1002, mic, { taskId: "task-handy", minimized: true }), ci]),
    ).toEqual({});
    expect(
      waiting([
        card("card-microphone", 1002, mic, { taskId: "task-handy", ended: { at: 2000 } }),
        ci,
      ]),
    ).toEqual({});
  });

  it("holds one lock per computer, so a pointer step on another computer runs alongside", () => {
    expect(
      waiting([
        card("card-microphone", 1002, mic, { taskId: "task-handy" }),
        card(
          "card-keychain",
          1003,
          {
            where: "ultra",
            kind: "terminal",
            input: "pointer",
            whyOnlyYou: "Only you can type it",
          },
          { taskId: "task-heartbeat" },
        ),
      ]),
    ).toEqual({});
  });

  it("reads a computer's list name, its own name and its id as one screen", () => {
    // The review of FORK-1935: one computer under two names took two locks.
    const computers = [
      ["Desk", "Mac Studio", "dev-3f9a20"],
      ["MacBook", "MacBook Air", "dev-7a21c9"],
    ];
    expect(
      waiting(
        [
          card("card-microphone", 1002, mic, { taskId: "task-handy" }),
          card(
            "card-ci-dialog",
            1003,
            { ...dialog, where: "macbook air" },
            { taskId: "task-ci-user" },
          ),
          card(
            "card-ci-keys",
            1004,
            { ...dialog, where: "dev-7a21c9" },
            { taskId: "task-ci-keys" },
          ),
          card(
            "card-desk-dialog",
            1005,
            { ...dialog, where: "Mac Studio" },
            { taskId: "task-desk" },
          ),
        ],
        computers,
      ),
    ).toEqual({ "card-ci-dialog": "card-microphone", "card-ci-keys": "card-microphone" });
  });

  it("treats two of the first mate's own cards, which have no task, as two holders", () => {
    expect(waiting([card("card-fm-1", 1002, mic), card("card-fm-2", 1003, dialog)])).toEqual({
      "card-fm-2": "card-fm-1",
    });
  });

  // The review of FORK-1935: the lock passed to an older task while the holder's next card was in use.
  it("keeps a screen with its task while that task has a pointer step left there, then passes it to the oldest one left", () => {
    const microphone = card("card-microphone", 1002, mic, { taskId: "task-handy" });
    const ci = card("card-ci-dialog", 1003, dialog, { taskId: "task-ci-user" });
    const accessibility = card(
      "card-accessibility",
      1004,
      {
        ...mic,
        open: "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility",
      },
      { taskId: "task-handy" },
    );
    const first = screenLock([microphone, ci, accessibility]);
    expect(waitsOf(first.waits)).toEqual({ "card-ci-dialog": "card-microphone" });
    const afterMicrophone = screenLock([ci, accessibility], [], first.holders);
    expect(waitsOf(afterMicrophone.waits)).toEqual({ "card-ci-dialog": "card-accessibility" });
    // A read that remembers no holder, as after a restart, takes the oldest step.
    expect(waitsOf(screenLock([ci, accessibility]).waits)).toEqual({
      "card-accessibility": "card-ci-dialog",
    });
    const afterAccessibility = screenLock([ci], [], afterMicrophone.holders);
    expect(waitsOf(afterAccessibility.waits)).toEqual({});
    const handyAgain = card("card-input-monitoring", 1005, mic, { taskId: "task-handy" });
    expect(waitsOf(screenLock([ci, handyAgain], [], afterAccessibility.holders).waits)).toEqual({
      "card-input-monitoring": "card-ci-dialog",
    });
  });

  it("keeps an older step that comes back from aside waiting while another task holds its screen", () => {
    const ci = card("card-ci-dialog", 1001, dialog, { taskId: "task-ci-user" });
    const microphone = card("card-microphone", 1002, mic, { taskId: "task-handy" });
    const aside = screenLock([{ ...ci, minimized: true }, microphone]);
    expect(waitsOf(aside.waits)).toEqual({});
    expect(waitsOf(screenLock([ci, microphone], [], aside.holders).waits)).toEqual({
      "card-ci-dialog": "card-microphone",
    });
  });

  it("frees a screen once no pointer step is left there, so the next oldest step takes it", () => {
    const handyHolds: ScreenHolders = screenLock([
      card("card-microphone", 1002, mic, { taskId: "task-handy" }),
    ]).holders;
    const ci = card("card-ci-dialog", 1003, dialog, { taskId: "task-ci-user" });
    const handyAgain = card("card-accessibility", 1004, mic, { taskId: "task-handy" });
    expect(waitsOf(screenLock([ci, handyAgain], [], handyHolds).waits)).toEqual({
      "card-ci-dialog": "card-accessibility",
    });
    const free = screenLock([], [], handyHolds).holders;
    expect(waitsOf(screenLock([ci, handyAgain], [], free).waits)).toEqual({
      "card-accessibility": "card-ci-dialog",
    });
  });

  it("reads a step kept before steps declared input as taking no lock", () => {
    const { input: _input, ...older } = mic;
    expect(lockedScreen(older)).toBeUndefined();
    expect(lockedScreen(mic)).toEqual(expect.any(String));
  });
});

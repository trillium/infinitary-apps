import { type ScreenStep, screenStepSchema } from "@shared/fork_screenStep";
import { describe, expect, it } from "vitest";
import { searchRowsFor, stepForHome } from "./fork_screenStepInput";

/**
 * Intent (FORK-1935 and the contract change `card-screen-step-input`): a step
 * now says whether it needs pointer or keys, and which card holds its screen
 * while it waits, and a side that reads a step strictly without knowing those
 * fields is never sent them, so an older home or window on another computer
 * keeps reading its cards.
 */

const step = {
  where: "MacBook",
  kind: "privacy-switch" as const,
  input: "pointer" as const,
  open: "x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone",
  whyOnlyYou: "Only you can turn on a privacy switch.",
};
const { input: _input, ...withoutInput } = step;
const olderStep = screenStepSchema.omit({ input: true, waitsFor: true });

describe("a step for an older home", () => {
  it("leaves input out for a home that does not list the change, and keeps it for one that does", () => {
    const card = { title: "Allow the microphone for Handy", screenStep: step };
    const older = stepForHome(card, ["card-screen-step"]);
    expect(older.screenStep).toEqual(withoutInput);
    expect(olderStep.parse(older.screenStep)).toEqual(withoutInput);
    expect(stepForHome(card, ["card-screen-step", "card-screen-step-input"])).toBe(card);
    const note: { title: string; screenStep?: ScreenStep } = { title: "Note" };
    expect(stepForHome(note, null)).toBe(note);
  });
});

describe("a card search answer for an older view", () => {
  it("leaves each row's input and wait out for a view that does not read them", () => {
    const answer = {
      cards: [
        {
          id: "card-microphone",
          title: "Allow the microphone for Handy",
          screenStep: { ...step, waitsFor: "card-ci-dialog" },
        },
        { id: "card-plain-question", title: "Which name should the project use?" },
      ],
    };
    expect(searchRowsFor(answer, false)).toEqual({
      cards: [
        {
          id: "card-microphone",
          title: "Allow the microphone for Handy",
          screenStep: withoutInput,
        },
        { id: "card-plain-question", title: "Which name should the project use?" },
      ],
    });
    expect(searchRowsFor(answer, true)).toBe(answer);
  });
});

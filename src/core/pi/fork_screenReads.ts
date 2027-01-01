import { screensRead } from "@shared/fork_screenActions";
import { placeAnswerSchema } from "@shared/fork_screenMoves";
import { z } from "zod";
import type { CoreDispatch } from "../dispatcher";

const placeArgs = z.strictObject({
  screen: z.string().trim().min(1).max(80),
  headings: z.boolean().optional(),
});

/**
 * The first mate's reads of the screens (docs/screens.md, "The first mate
 * moves screens too"), through `app_state`'s `read`: which screens are up
 * and what each shows, and how far down one screen's front card or record is.
 * A read moves nothing, so the person's switch does not govern it.
 */
export const screenReads = {
  screens: {
    // i18n-exempt: served to the first mate, a model, never shown
    about:
      "Every window and web view page of the captain's now: its id, the computer it is on (phones are listed too, but no move reaches one by id), whether it is visible, the card or task record in front, how far down it is (top and bottom as fractions, the heading in view) and who pinned it.",
    args: z.strictObject({}),
    run: async (dispatch: CoreDispatch) => screensRead(await dispatch("inf:screens:list", [])),
  },
  "screen-place": {
    // i18n-exempt: served to the first mate, a model, never shown
    about:
      "How far down one screen's front card or record is, from an id screens lists: top and bottom as fractions from 0 to 1, whether it is at the end and the heading in view. headings true lists every heading with its fraction and anchor, which screen-scroll goes to.",
    args: placeArgs,
    run: async (dispatch: CoreDispatch, args: unknown) => {
      const { screen, headings } = placeArgs.parse(args);
      const result = await dispatch("inf:screens:place", [screen, headings]);
      if (!result.ran) throw new Error(result.message);
      const value = placeAnswerSchema.safeParse(result.value);
      return value.success ? { screen, ...value.data } : { screen, result: result.message };
    },
  },
};

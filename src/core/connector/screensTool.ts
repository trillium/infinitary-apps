import { deviceNamed } from "@shared/devices";
import { z } from "zod";
import type { ScreenView } from "../devices/screens";

/**
 * The `screens` tool's own arguments and words (docs/screens.md, "What a
 * program does with them"). Every argument is optional: with none, the
 * answer lists every screen and adds nothing, so a program that sends no
 * arguments reads the same answer it always did (FORK-862).
 */

export const screensArguments = {
  machine: z
    .string()
    .min(1)
    .max(80)
    .optional()
    .describe("Only the screens on this computer or phone, by either of its names"),
  include: z
    .strictObject({
      card: z
        .boolean()
        .optional()
        .describe("Each front card's whole contents, as card reads them with full"),
    })
    .optional()
    .describe("What to add to each screen"),
};

export type ScreensAsked = { machine?: string; include?: { card?: boolean } };

// i18n-exempt: read by the connected program, never shown to a person
export const SCREENS_DESCRIPTION = [
  "Each window and phone that shows the cards: the card it shows in front, whether the screen is on view, and the computer or phone it is on.",
  "view is how it shows that card: maximized or not; scroll, from 0 at the card's top to 1 at its end, or null when the card fits whole; and open, the picture, diagram, recording, log, part or file opened over the whole screen, with a picture's number among the pictures and diagrams in the card's body. A screen whose Infinitary is older gives no view.",
  "Every argument is optional; with none it lists every screen.",
  'machine keeps the screens on one computer or phone, by the name on shows or its own name, in any case: {"machine": "macbook"}.',
  'include adds to each screen: {"include": {"card": true}} gives each front card\'s whole contents (words, buttons, questions, version, pictures and files), as card reads them with full, for a program allowed to read cards.',
  'Together, {"machine": "macbook", "include": {"card": true}} reads what one computer shows in one call.',
  'To wait for the next change on any screen, name the revision it answered as after, with wait_seconds up to 50: {"after": 12, "wait_seconds": 30}.',
].join(" ");

/** The screens on the computer or phone `machine` names, by either of its names; every one when it names none. */
export function onMachine(every: ScreenView[], machine: string | undefined): ScreenView[] {
  if (machine === undefined) return every;
  return every.filter((one) => deviceNamed({ name: one.on, ownName: one.ownName }, machine));
}

/** What screens says when no screen is up on the machine a program named. */
export function noScreenOn(machine: string, every: readonly { on: string }[]): string {
  const where = [...new Set(every.map((one) => one.on))];
  // i18n-exempt: read by the connected program, never shown to a person
  return where.length === 0
    ? `No screen is up on ${machine}, and none is up anywhere now.`
    : `No screen is up on ${machine}; screens are up on ${where.join(", ")}.`;
}

import { z } from "zod";
import { OPEN_EXTERNAL_HREF_MAX } from "./linkify";

/**
 * The Cheatsheet panel switch the Cursorless panel had (docs/hats.md, "The
 * cheatsheet"): its own saved row, `settings.cursorlessCheatsheet`. The panel
 * is gone and nothing in this build reads the switch, but its requests and
 * push stay in the contract (`cursorless-cheatsheet-switch.md`), since a
 * request leaves the contract only in a major change and an older window
 * still asks for it.
 */
export const cheatsheetSettingsSchema = z.strictObject({ enabled: z.boolean() });
export type CheatsheetSettings = z.infer<typeof cheatsheetSettingsSchema>;

/** What the core answers for a home that never saved the switch. */
export const DEFAULT_CHEATSHEET: CheatsheetSettings = { enabled: true };

/**
 * Whether `text` is an address the Cheatsheet page row keeps: an http or
 * https address with a host, or nothing at all, which leaves the page unset.
 */
export function isCheatsheetPageAddress(text: string): boolean {
  if (text === "") return true;
  // No longer than the open channel takes, so a saved page always reaches the browser's gate.
  if (text.length > OPEN_EXTERNAL_HREF_MAX || text.trim() !== text) return false;
  try {
    const url = new URL(text);
    return (url.protocol === "http:" || url.protocol === "https:") && url.hostname !== "";
  } catch {
    return false;
  }
}

/**
 * The Cheatsheet page of Settings → Keyboard → Cursorless (docs/hats.md, "The
 * cheatsheet"): the address of Cursorless's own cheatsheet page, served over
 * HTTP by `scripts/fork_cursorless-cheatsheet/`, which ⌃⌥/ and Talon's
 * "cursorless cheat sheet" open in the browser. Its own saved row,
 * `settings.cursorlessCheatsheetPage`, kept by the home so every window that
 * shows it opens the same page. Not strict, so a key a later build adds is
 * dropped instead of turning the row back to its default.
 */
export const cheatsheetPageSchema = z.object({
  address: z.string().refine(isCheatsheetPageAddress),
});
export type CheatsheetPage = z.infer<typeof cheatsheetPageSchema>;

/** No page until one is saved: the address is a computer of the person's own, never one this code could know. */
export const DEFAULT_CHEATSHEET_PAGE: CheatsheetPage = { address: "" };

import { HOME } from "@shared/deviceNames";
import { SECRETS_KEYRING_WORDS } from "@shared/secrets";
import { askedFromAView, askedFromAWebPage } from "../askedFromAView";

/**
 * What a card's Unlock says in place of the store's prompt, or undefined where
 * the prompt may run (docs/secrets.md, "Current command seam").
 * Only the first mate's own window stands in front of the screen the prompt
 * opens on. A window on another computer or a phone, each a paired view, runs
 * none: on macOS the prompt's Keychain read waits until someone at this
 * screen answers, and every custody call waits behind it, so Secrets would
 * not finish opening for anything else. A web view page runs none either
 * where this program's core answers it directly; in a program with a window
 * its request reaches the core over the local door as that window's, with no
 * marker (docs/web-view.md, "A Claude sign-in asked from a page").
 */
export function unlockRefusedHere(homeName: string | undefined): string | undefined {
  return askedFromAView() || askedFromAWebPage()
    ? SECRETS_KEYRING_WORDS.screenThere(homeName ?? HOME.the)
    : undefined;
}

import { HOME } from "@shared/deviceNames";
import { SECRETS_KEYRING_WORDS } from "@shared/secrets";
import { askedFromAView, askedFromAWebPage } from "../askedFromAView";
import { askedFromTheCommand } from "../askedFromTheCommand";
import { pressedOnWords } from "../askedOnWords";
import { pagePressAsksDevices } from "../fork_pagePress";

/**
 * What a card's Unlock says in place of the store's prompt, or undefined where
 * the prompt may run (docs/secrets.md, "Current command seam").
 * Only the first mate's own window stands in front of the screen the prompt
 * opens on. A window on another computer or a phone, each a paired view, runs
 * none: on macOS the prompt's Keychain read waits until someone at this
 * screen answers, and every custody call waits behind it, so Secrets would
 * not finish opening for anything else. Neither does a press on the captain's
 * words typed on another computer or a phone, nor one by the command or a
 * connected program, which stand in front of no screen (`askedInFrontOf`).
 * A web view page runs none where this program's core answers it directly;
 * in a program with a window its request reaches the core over the local
 * door as that window's, with no marker (docs/web-view.md, "A Claude sign-in
 * asked from a page").
 */
export function unlockRefusedHere(homeName: string | undefined): string | undefined {
  const typedOn = pressedOnWords()?.place;
  const elsewhere =
    askedFromAView() ||
    askedFromAWebPage() ||
    askedFromTheCommand() ||
    typedOn?.deviceId !== undefined ||
    typedOn?.phone === true;
  return elsewhere ? SECRETS_KEYRING_WORDS.screenThere(homeName ?? HOME.the) : undefined;
}

/**
 * Whether a Bring that hands kept keys to its program is left for an
 * approving device: a web view page's unsigned press asks no confirmation on
 * this computer, as a paired view's asks none (docs/secrets.md, "From a web
 * view page").
 */
export function pageWaits(unsigned: boolean | undefined): boolean {
  return unsigned === true && pagePressAsksDevices();
}

/** The Secrets owner once it is open: undefined while it still opens, or when it cannot. */
export function openedOwner<T>(
  opening: Promise<T | "opening">,
): Promise<Exclude<T, "opening"> | undefined> {
  return opening.then(
    (within) => (within === "opening" ? undefined : (within as Exclude<T, "opening">)),
    () => undefined,
  );
}

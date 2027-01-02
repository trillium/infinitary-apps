import { HOME } from "@shared/deviceNames";
import { formatList } from "@shared/i18n/format";
import * as m from "@shared/i18n/messages.generated";
import { pagePressAsksDevices, pagePressHeld, pagePressWasHeld } from "../fork_pagePress";
import type { FreshAuthentication } from "./approvals";
import type { ProtectedSecrets } from "./protected";

/**
 * This computer's person check with a web view page's requests left out
 * (docs/secrets.md, "From a web view page"): `confirm` answers no for one,
 * without asking, so no prompt opens on a screen nobody may be at and no later
 * press waits behind it. `available` still says what this computer can do, so
 * a card keeps every answer for the windows that can confirm.
 */
function heldForAPage(authentication: FreshAuthentication): FreshAuthentication {
  const lacks = authentication.lacksPassword?.bind(authentication);
  const over = authentication.over?.bind(authentication);
  return {
    available: () => authentication.available(),
    ...(lacks ? { lacksPassword: lacks } : {}),
    confirm: async (reason, ended) =>
      pagePressHeld() ? false : authentication.confirm(reason, ended),
    ...(over ? { over: (window) => heldForAPage(over(window)) } : {}),
  };
}

/** The Secrets owner's options with its person check held back for a page's requests. */
export function withPagePressesHeld<T extends { authentication?: FreshAuthentication }>(
  options: T,
): T {
  return options.authentication
    ? { ...options, authentication: heldForAPage(options.authentication) }
    : options;
}

/**
 * What a use's card says after a page's press whose person check was left
 * unasked: each device set up to approve, or where to allow and set one up.
 * Undefined for every other press.
 */
export function pagePressStillWaiting(
  owner: Pick<ProtectedSecrets, "approvers">,
): string | undefined {
  if (!pagePressWasHeld()) return undefined;
  const devices = owner.approvers().map((device) => device.label);
  return devices.length > 0
    ? m.secretsPagePressDevices({ devices: formatList(devices, "or") })
    : m.secretsPagePressNoDevices({ computer: HOME.the });
}

/**
 * What Settings says in place of a Secrets change a page asked for that this
 * computer's own confirmation, file chooser or store prompt would carry out;
 * undefined for every other request, which goes on.
 */
export function pagePressUpkeep(home?: string): string | undefined {
  return pagePressAsksDevices()
    ? m.secretsPagePressUpkeep({ computer: home ?? HOME.the })
    : undefined;
}

/** The same words once a page's press on a Settings question left its person check unasked. */
export function pagePressUpkeepHeld(home?: string): string | undefined {
  return pagePressWasHeld() ? m.secretsPagePressUpkeep({ computer: home ?? HOME.the }) : undefined;
}

/**
 * Says where a Secrets change a page asked for can be made instead, and
 * answers that it did; false for every other request, which goes on.
 */
export function pageUpkeepSaid(say: (line: string) => void, home?: string): boolean {
  const words = pagePressUpkeep(home);
  if (words) say(words);
  return words !== undefined;
}

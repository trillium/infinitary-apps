import type { ActionLine, HandoverOffer } from "./actions";

type Place = Pick<HandoverOffer, "title" | "label"> & {
  paragraph: string;
  arrival: HandoverOffer["arrival"];
};

/**
 * The lines that open a place and run nothing on the captain's words, each
 * with the card its press would raise: the section where the captain gives
 * a key or signs in, never a value of the first mate's (primitives/app-actions.md,
 * "Your words"). The title and arrival are what Activity and the window use.
 */
// i18n-exempt: offer cards served to the first mate, read out as the card's words
const PLACES: Readonly<Record<string, Place>> = {
  "account-sign-in": {
    title: "Add or sign in to an account",
    paragraph: "Sign in opens Settings → Intelligence, where the account's own sign-in starts.",
    label: "Sign in",
    arrival: {},
  },
  "custom-connection": {
    title: "Enter a custom connection",
    paragraph: "Open Settings → Intelligence, where its address and key are entered.",
    label: "Open Settings",
    arrival: {},
  },
  "decision-key": {
    title: "Enter or remove a decision key",
    paragraph: "Open Settings → Intelligence, where the key is entered or removed.",
    label: "Open Settings",
    arrival: {},
  },
  "integration-key": {
    title: "Enter or remove an integration's key",
    paragraph: "Open Settings → Integrations, where the key is entered or removed.",
    label: "Open Settings",
    arrival: { section: "integrations" },
  },
  "device-address": {
    title: "See the addresses devices use to find this computer",
    paragraph: "Open Settings → Devices, where a link carries every address.",
    label: "Open Settings",
    arrival: {},
  },
  "device-added-address": {
    title: "Remove an address a window gave this computer",
    paragraph: "Open Settings → Devices, where each address has its Remove.",
    label: "Open Settings",
    arrival: {},
  },
};

/** Gives each place line the offer above, so a hand-over names its place instead of repeating the line's instruction text. */
export function withPlaces<T extends Record<string, ActionLine>>(lines: T): T {
  const out: Record<string, ActionLine> = { ...lines };
  for (const [name, place] of Object.entries(PLACES)) {
    const line = out[name];
    if (!line || line.offer) continue;
    out[name] = {
      ...line,
      offer: () => ({
        cardId: `app-${name}`,
        title: place.title,
        paragraphs: [place.paragraph],
        label: place.label,
        // i18n-exempt: the offer card's words, served to the first mate
        decline: "Not now",
        ...(place.arrival ? { arrival: place.arrival } : {}),
      }),
    };
  }
  return out as T;
}

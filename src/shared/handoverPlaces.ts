import { z } from "zod";
import type { ActionLine, HandoverOffer } from "./actions";
import { PROVIDER_CATALOG } from "./providers";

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
// i18n-exempt: words only this fork has, which stay English (docs/i18n.md, "Translating")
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

/** The provider whose new account's sign-in starts on arrival, checked against the ones the app offers. */
const signInShape = {
  value: z.strictObject({ provider: z.string().min(1).max(64).optional() }),
  // i18n-exempt: served to the first mate, a model, never shown
  line: "Add an account in Settings → Intelligence. Pass provider (one of the app's provider ids, such as openai-codex) to start that provider's sign-in there; without it the page opens and the captain picks one.",
};

function arrivalFor(
  name: string,
  arrival: HandoverOffer["arrival"],
  value: Record<string, unknown>,
): HandoverOffer["arrival"] {
  if (name !== "account-sign-in" || typeof value.provider !== "string") return arrival;
  const known = PROVIDER_CATALOG.find((entry) => entry.id === value.provider);
  if (!known)
    // i18n-exempt: served to the first mate, a model, never shown
    throw new Error(
      `${value.provider} is not a provider the app offers: ${PROVIDER_CATALOG.map((entry) => entry.id).join(", ")}.`,
    );
  return { addAccount: known.id };
}

/** Gives each place line the offer above, so a hand-over names its place instead of repeating the line's instruction text. */
export function withPlaces<T extends Record<string, ActionLine>>(lines: T): T {
  const out: Record<string, ActionLine> = { ...lines };
  for (const [name, place] of Object.entries(PLACES)) {
    const line = out[name];
    if (!line || line.offer) continue;
    out[name] = {
      ...line,
      ...(name === "account-sign-in" ? signInShape : {}),
      offer: (value) => ({
        cardId: `app-${name}`,
        title: place.title,
        paragraphs: [place.paragraph],
        label: place.label,
        // i18n-exempt: words only this fork has, which stay English (docs/i18n.md, "Translating")
        decline: "Not now",
        ...(place.arrival ? { arrival: arrivalFor(name, place.arrival, value) } : {}),
      }),
    };
  }
  return out as T;
}

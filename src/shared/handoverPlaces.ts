import { z } from "zod";
import type { ActionLine, HandoverOffer } from "./actions";
import { isOfferedProvider, PROVIDER_CATALOG } from "./providers";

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
    paragraph: "Open Settings → Intelligence, where you add an account or sign in again.",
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

/** What the sign-in line takes: a provider for a new account, or an account to sign in to again. */
const signInShape = {
  value: z.strictObject({
    provider: z.string().min(1).max(64).optional(),
    accountId: z.string().min(1).max(128).optional(),
  }),
  current: "inf:accounts:list" as const,
  // i18n-exempt: served to the first mate, a model, never shown
  line: "Add an account or sign in again in Settings → Intelligence. Pass provider (one of the app's provider ids, such as openai-codex) to start a new account's sign-in, or accountId (from app_state's accounts) to sign in again to one the captain has; with neither the page only opens and the captain picks.",
};

/** Where the sign-in line's arrival lands, checked against the offered providers and the accounts the captain has. */
function signInArrival(
  value: Record<string, unknown>,
  accounts: unknown,
): { arrival: HandoverOffer["arrival"]; named: boolean } {
  if (typeof value.accountId === "string") {
    const has = ((accounts ?? []) as { id: string }[]).some((one) => one.id === value.accountId);
    // i18n-exempt: served to the first mate, a model, never shown
    if (!has) throw new Error(`${value.accountId} is not one of the captain's accounts.`);
    return { arrival: { restoreAccountId: value.accountId }, named: true };
  }
  if (typeof value.provider === "string") {
    if (!isOfferedProvider(value.provider))
      // i18n-exempt: served to the first mate, a model, never shown
      throw new Error(
        `${value.provider} is not a provider the app offers: ${PROVIDER_CATALOG.filter((entry) =>
          isOfferedProvider(entry.id),
        )
          .map((entry) => entry.id)
          .join(", ")}.`,
      );
    return { arrival: { addAccount: value.provider }, named: true };
  }
  return { arrival: {}, named: false };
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
      offer: (value, current) => {
        const signIn = name === "account-sign-in" ? signInArrival(value, current) : undefined;
        return {
          cardId: `app-${name}`,
          // i18n-exempt: words only this fork has, which stay English (docs/i18n.md, "Translating")
          title:
            signIn && !signIn.named
              ? "Open Settings → Intelligence; no provider or account was named, so no sign-in started"
              : place.title,
          paragraphs: [place.paragraph],
          label: place.label,
          // i18n-exempt: words only this fork has, which stay English (docs/i18n.md, "Translating")
          decline: "Not now",
          ...(place.arrival ? { arrival: signIn ? signIn.arrival : place.arrival } : {}),
        };
      },
    };
  }
  return out as T;
}

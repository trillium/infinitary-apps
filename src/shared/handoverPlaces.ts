import { z } from "zod";
import type { ActionLine, HandoverOffer } from "./actions";
import { DECISION_MODEL_CATALOG } from "./decisions";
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
    arrival: { item: "custom-connection" },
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

// i18n-exempt: words only this fork has, which stay English (docs/i18n.md, "Translating")
const NOTHING_NAMED: Record<string, string> = {
  "account-sign-in":
    "No sign-in started: no provider or account was named. Ask the captain which provider to add or which account to sign in to again.",
  "decision-key":
    "No key box opened: no decision model was named. Ask the captain which model's key to enter.",
  "integration-key":
    "No key box opened: no integration was named. Ask the captain which integration's key to enter.",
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

/** The decision key and integration key lines take which one is meant, so the page opens on that key's box. */
const keyShapes = {
  "decision-key": {
    value: z.strictObject({ model: z.string().min(1).max(64).optional() }),
    current: null,
    // i18n-exempt: served to the first mate, a model, never shown
    line: "Enter or remove a decision model's key in Settings → Intelligence. Pass model (its id, from app_state) to open that model's key box with the cursor in it; the captain types the key there, never in a message. With none named the page only opens.",
  },
  "integration-key": {
    value: z.strictObject({ id: z.string().min(1).max(64).optional() }),
    current: "inf:integrations:list" as const,
    // i18n-exempt: served to the first mate, a model, never shown
    line: "The captain enters or removes an integration's key in Settings → Integrations, never in a message, a card or a task. Pass id (from app_state's integrations) to open that integration's row with the cursor in its key box; with none named the page only opens.",
  },
} as const;

/** Where a key line's arrival lands: the named key's box, or just the section when none is named. */
function keyArrival(
  name: "decision-key" | "integration-key",
  value: Record<string, unknown>,
  current: unknown,
): { arrival: HandoverOffer["arrival"]; named: boolean } {
  if (name === "decision-key") {
    if (typeof value.model !== "string") return { arrival: {}, named: false };
    if (!DECISION_MODEL_CATALOG.some((row) => row.id === value.model)) {
      // i18n-exempt: served to the first mate, a model, never shown
      throw new Error(
        `${value.model} is not a decision model: ${DECISION_MODEL_CATALOG.map((row) => row.id).join(", ")}.`,
      );
    }
    return { arrival: { item: `decision-key:${value.model}` }, named: true };
  }
  if (typeof value.id !== "string") return { arrival: { section: "integrations" }, named: false };
  const known = ((current as { integrations?: { id: string; secrets?: unknown[] }[] } | null)
    ?.integrations ?? []) as { id: string; secrets?: unknown[] }[];
  if (!known.some((row) => row.id === value.id && row.secrets)) {
    // i18n-exempt: served to the first mate, a model, never shown
    throw new Error(`${value.id} is not an integration with a key to enter.`);
  }
  return { arrival: { section: "integrations", item: `key:${value.id}` }, named: true };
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
      ...(name in keyShapes ? keyShapes[name as keyof typeof keyShapes] : {}),
      offer: (value, current) => {
        const signIn =
          name === "account-sign-in"
            ? signInArrival(value, current)
            : name === "decision-key" || name === "integration-key"
              ? keyArrival(name, value, current)
              : undefined;
        const missing = signIn && !signIn.named ? NOTHING_NAMED[name] : undefined;
        return {
          cardId: `app-${name}`,
          // i18n-exempt: words only this fork has, which stay English (docs/i18n.md, "Translating")
          title: place.title,
          paragraphs: missing ? [place.paragraph, missing] : [place.paragraph],
          // i18n-exempt: words only this fork has, which stay English (docs/i18n.md, "Translating")
          label: missing ? "Open Settings" : place.label,
          ...(missing ? { note: missing } : {}),
          // i18n-exempt: words only this fork has, which stay English (docs/i18n.md, "Translating")
          decline: "Not now",
          ...(place.arrival ? { arrival: signIn ? signIn.arrival : place.arrival } : {}),
        };
      },
    };
  }
  return out as T;
}

import { z } from "zod";
import { CONNECTOR_NAME } from "./through";

/**
 * Outside services that call into Infinitary through `infinitary-axi mcp`
 * (docs/connector.md): what a service may do, as the captain allowed it on
 * the connect card, and how Settings, Integrations lists it.
 */

/**
 * The seven abilities a service asks for on its connect card: its tools'
 * groups. `screens` reads which card each window and phone shows and brings
 * a card to the front of one (docs/screens.md); `commands` lists and runs the
 * window's own commands by id on a screen (docs/keyboard.md, "From outside
 * the window").
 */
export const CONNECTOR_ABILITIES = [
  "read",
  "notes",
  "talk",
  "answer",
  "run",
  "screens",
  "commands",
] as const;
export type ConnectorAbility = (typeof CONNECTOR_ABILITIES)[number];

/**
 * The consents a service presses only on its named grant: each is a row on
 * the connect card, ticked as the service asked and ticked or cleared by the
 * captain. A press of a button of one kind needs that kind's grant, never
 * another's. `standing` is a yes that also stands for later writes, `app` the
 * app's own choices that spend, install or reach and its buttons that open a
 * page, `secrets` a Secrets approval, and `connector` a connect card's Allow
 * and Not now (`consentKindsOf` in `core/connector/grants.ts`).
 */
export const CONSENT_KINDS = [
  "merge",
  "discard",
  "request_write",
  "allows",
  "validation",
  "required_action",
  "browser",
  "integration",
  "danger",
  "standing",
  "app",
  "secrets",
  "connector",
] as const;
export type ConsentKind = (typeof CONSENT_KINDS)[number];

/** The contract change that added `EVERY_BUTTON_KINDS` (`contract-changes/connector-every-button.md`). */
export const CONNECTOR_EVERY_BUTTON = "connector-every-button";

/** The consents a window or a home from before that change refuses to read. */
export const EVERY_BUTTON_KINDS = [
  "standing",
  "app",
  "secrets",
  "connector",
] as const satisfies readonly ConsentKind[];

/**
 * A service the captain limited to one project is a client (docs/connector.md,
 * "A client of one project"): only these abilities and tools are ever served to
 * it, and it holds no consent.
 */
export const CLIENT_ABILITIES = ["read", "answer"] as const satisfies readonly ConnectorAbility[];
export const CLIENT_TOOLS = ["card", "cards", "card_media", "choose", "done"] as const;

export const connectorNameSchema = z.string().regex(CONNECTOR_NAME);

export const connectorServiceViewSchema = z.strictObject({
  name: connectorNameSchema,
  /** `pending` waits on the connect card; `refused` was answered Not now. */
  state: z.enum(["pending", "connected", "refused"]),
  paused: z.boolean(),
  abilities: z.array(z.enum(CONNECTOR_ABILITIES)),
  grants: z.array(z.enum(CONSENT_KINDS)),
  /** The id of the one project a client is limited to; absent for a service with no limit. */
  project: z.string().max(128).optional(),
  /** True while the client has an answer page key (docs/connector.md, "A client's answer page"); the key itself is never in a view. */
  answerLink: z.boolean().optional(),
  /** Milliseconds since the epoch of the service's last call; absent before its first. */
  lastUsedAt: z.number().int().nonnegative().optional(),
  /** Presses the service made that its grants did not cover, newest last, each kept for the captain's click. */
  picks: z
    .array(
      z.strictObject({
        card: z.string().max(128),
        action: z.string().max(128),
        label: z.string().max(200),
        kind: z.enum(CONSENT_KINDS),
        at: z.number().int().nonnegative(),
      }),
    )
    .max(20),
});
/**
 * One tick or clear of a connected service's ability or consent in Settings.
 * It names the change, not the whole list, so two presses made before the
 * first answer arrives both land.
 */
export const connectorTickSchema = z.union([
  z.strictObject({ ability: z.enum(CONNECTOR_ABILITIES), on: z.boolean() }),
  z.strictObject({ grant: z.enum(CONSENT_KINDS), on: z.boolean() }),
  /** Limits the service to one project's cards, or with null lifts the limit. */
  z.strictObject({ project: z.string().min(1).max(128).nullable() }),
]);
export type ConnectorTick = z.infer<typeof connectorTickSchema>;

export type ConnectorServiceView = z.infer<typeof connectorServiceViewSchema>;

/** The tags a chat message carries: C a card, F a first mate reply, T a task's report. */
export const CHAT_TAG_KINDS = ["C", "F", "T"] as const;
export type ChatTagKind = (typeof CHAT_TAG_KINDS)[number];

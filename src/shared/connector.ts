import { z } from "zod";
import { CONNECTOR_NAME } from "./through";

/**
 * Outside services that call into Infinitary through `infinitary-axi mcp`
 * (docs/connector.md): what a service may do, as the captain allowed it on
 * the connect card, and how Settings, Integrations lists it.
 */

/**
 * The six abilities a service asks for on its connect card: its tools'
 * groups. `screens` reads which card each window and phone shows and brings
 * a card to the front of one (docs/screens.md).
 */
export const CONNECTOR_ABILITIES = ["read", "notes", "talk", "answer", "run", "screens"] as const;
export type ConnectorAbility = (typeof CONNECTOR_ABILITIES)[number];

/**
 * The consents a service presses only on its named grant: each is a row on
 * the connect card, ticked as the service asked and ticked or cleared by the
 * captain. A press of a button of one kind needs that kind's grant, never
 * another's. Secrets' approvals and the host operations that spend, install
 * or reach are not here: no grant covers them, so only the window presses them
 * (`HOST_OP_PLACE` in `core/connector/grants.ts`).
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
] as const;
export type ConsentKind = (typeof CONSENT_KINDS)[number];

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
  /** Keys and sign-ins of the service that still work; absent from a build before the private network. */
  keys: z.number().int().nonnegative().optional(),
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

/** What the integrations view reads of the private network switch; an empty answer leaves it out. */
export type ConnectorNetworkRead = () => { connectorNetwork?: ConnectorNetworkView };

/** The connector's port for services on the private network, as Settings shows it (docs/connector.md). */
export type ConnectorNetworkView = {
  on: boolean;
  port: number;
  listening: boolean;
  /** Why it could not listen, as the system said it, such as EADDRINUSE. */
  error?: string | undefined;
};
/** Typed by hand: the contract's inferred type is at the compiler's printing limit. */
export const connectorNetworkViewSchema: z.ZodType<ConnectorNetworkView> = z.strictObject({
  on: z.boolean(),
  port: z.number().int().min(1).max(65535),
  listening: z.boolean(),
  error: z.string().max(200).optional(),
});

/** The two requests of the private network door, typed by hand for the same reason. */
export const connectorNetworkRequest: z.ZodType<[boolean]> = z.tuple([z.boolean()]);
export const connectorKeyRequest: z.ZodType<[string]> = z.tuple([connectorNameSchema]);
export const connectorKeyResponse: z.ZodType<{ name: string; key?: string }> = z.strictObject({
  name: connectorNameSchema,
  key: z.string().min(1).max(200).optional(),
});

/** The tags a chat message carries: C a card, F a first mate reply, T a task's report. */
export const CHAT_TAG_KINDS = ["C", "F", "T"] as const;
export type ChatTagKind = (typeof CHAT_TAG_KINDS)[number];

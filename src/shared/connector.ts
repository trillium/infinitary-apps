import { z } from "zod";
import { CONNECTOR_NAME } from "./through";

/**
 * Outside services that call into Infinitary through `infinitary-axi mcp`
 * (docs/connector.md): what a service may do, as the captain allowed it on
 * the connect card, and how Settings, Integrations lists it.
 */

/**
 * The seven abilities a service asks for on its connect card: its tools'
 * groups. `screens` reads which card each window and phone shows, brings
 * a card to the front of one, zooms a computer's window and, with `read`,
 * takes a picture of a window as it is drawn now (docs/screens.md);
 * `commands` lists and runs the window's own commands by id on a screen
 * (docs/keyboard.md, "From outside the window").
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
 * another's. `standing` is a yes that also stands for later writes, `spend`,
 * `account`, `install` and `stop` the app's own choices of each sort, `app`
 * the rest of them and its buttons that open a page, and `secrets` a Secrets
 * approval (`consentKindsOf` in `core/connector/grants.ts`). `connector` makes
 * its holder an admin: it answers connect cards, and lets other programs in
 * and sets what each may do, this consent included (`Connector.grant`).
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
  "spend",
  "account",
  "install",
  "stop",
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

/** The contract change that added `OWN_CHOICE_KINDS` and the grant tick (`contract-changes/connector-admin.md`). */
export const CONNECTOR_ADMIN = "connector-admin";

/** The consents that split the app's own choices by what each does, which a window or a home from before that change refuses to read. */
export const OWN_CHOICE_KINDS = [
  "spend",
  "account",
  "install",
  "stop",
] as const satisfies readonly ConsentKind[];

/**
 * A service the captain limited to one project is a client (docs/connector.md,
 * "A client of one project"): only these abilities and tools are ever served to
 * it, and it holds no consent.
 */
export const CLIENT_ABILITIES = ["read", "answer"] as const satisfies readonly ConnectorAbility[];
export const CLIENT_TOOLS = ["card", "cards", "card_media", "choose", "done"] as const;

/** The card that asks about a refused press: `card-connector-press-<name>`. */
export const PRESS_CARD_PREFIX = "card-connector-press-";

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
  /** False once the captain turned off the card a refused press raises; absent while it is on. */
  asks: z.literal(false).optional(),
  /** True while the captain's Allow everything is on; absent while it is off (`contract-changes/connector-allow-everything.md`). */
  everything: z.literal(true).optional(),
  /** True while the captain has the wake-up seat on for the service this session; absent while it is off (`contract-changes/connector-wake-up-seat.md`). */
  wakeUps: z.literal(true).optional(),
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
/** What a program may be given by name: an ability or a consent, whose names never meet. */
export const ALLOWED_NAMES = [...CONNECTOR_ABILITIES, ...CONSENT_KINDS] as const;
export type AllowedName = (typeof ALLOWED_NAMES)[number];

const allowedNames = z.array(z.enum(ALLOWED_NAMES)).max(ALLOWED_NAMES.length);

/** Several at once, which also lets in a program that is not connected yet (`Connector.grant`). */
const connectorGrantChangeSchema = z.strictObject({ add: allowedNames, remove: allowedNames });
export type ConnectorGrantChange = z.infer<typeof connectorGrantChangeSchema>;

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
  connectorGrantChangeSchema,
  /** Turns the card that asks about a refused press on or off (`contract-changes/connector-ask-on-refusal.md`). */
  z.strictObject({ asks: z.boolean() }),
  /** Turns Allow everything on or off for the named service (`contract-changes/connector-allow-everything.md`). */
  z.strictObject({ everything: z.boolean() }),
  /** Turns the wake-up seat on or off for the named service, until the app quits (`contract-changes/connector-wake-up-seat.md`). */
  z.strictObject({ wakeUps: z.boolean() }),
]);
export type ConnectorTick = z.infer<typeof connectorTickSchema>;

export type ConnectorServiceView = z.infer<typeof connectorServiceViewSchema>;

/** The tags a chat message carries: C a card, F a first mate reply, T a task's report. */
export const CHAT_TAG_KINDS = ["C", "F", "T"] as const;
export type ChatTagKind = (typeof CHAT_TAG_KINDS)[number];

import { z } from "zod";

/**
 * Share links (docs/share-links.md): a read-only page this computer serves
 * to someone outside, limited to one project or the cards the captain
 * picked. Only the captain's Create link click on the app's share card
 * makes one, and Remove in Settings → General → Sharing ends it at once.
 *
 * Pure: the shapes the window, the first mate's catalog line and the core
 * share, never a key. A link's key crosses to a window only on Copy link
 * (`inf:shares:link`).
 */

/**
 * The port the share page listens on, on loopback only. A proxy the
 * captain puts in front of it (Tailscale, or their own server) reaches it
 * here; when another program holds the port the system picks one, and Copy
 * link says which.
 */
export const SHARE_LINKS_PORT = 47_625;

/**
 * What a shared card shows: its title and state alone, its words, figures
 * and pictures, or those with its thread and its task's reports. The
 * captain's approved default is `thread`.
 */
export const shareDepthSchema = z.enum(["titles", "card", "thread"]);
export type ShareDepth = z.infer<typeof shareDepthSchema>;

/** How long a link lasts from its Create link click; the captain's approved default never ends. */
export const shareLastsSchema = z.enum(["until-removed", "day", "week", "month"]);
export type ShareLasts = z.infer<typeof shareLastsSchema>;

const DAY_MS = 24 * 60 * 60 * 1_000;

/** When a link made at `at` ends, or null for one that lasts until it is removed. */
export function shareEndsAt(lasts: ShareLasts, at: number): number | null {
  if (lasts === "day") return at + DAY_MS;
  if (lasts === "week") return at + 7 * DAY_MS;
  if (lasts === "month") return at + 30 * DAY_MS;
  return null;
}

const cardIdSchema = z.string().min(1).max(128);

/** What a link is limited to: one project, by its id, or the picked cards, by their ids. */
export const shareScopeSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("project"), projectId: z.string().min(1).max(64) }),
  z.strictObject({
    kind: z.literal("cards"),
    cards: z.array(cardIdSchema).min(1),
  }),
]);
export type ShareScope = z.infer<typeof shareScopeSchema>;

/**
 * A proposal to share, from a window's Share this project or Share this
 * card, or the first mate's `share-link` line: one project by its task key,
 * or picked cards by their ids, and whom it is for when that is known. It
 * makes nothing; it puts up the share card.
 */
export const shareProposalSchema = z
  .strictObject({
    project: z.string().min(1).max(64).optional(),
    cards: z.array(cardIdSchema).min(1).optional(),
    forWhom: z.string().trim().min(1).optional(),
  })
  .refine((value) => (value.project === undefined) !== (value.cards === undefined), {
    // i18n-exempt: app_change's refusal, served to the first mate; the window sends only one of them
    message: "Name one project or the cards to share, not both.",
  });
export type ShareProposal = z.infer<typeof shareProposalSchema>;

/** The share card a proposal put up, by its id. */
export const shareProposedSchema = z.strictObject({ cardId: z.string() });
export type ShareProposed = z.infer<typeof shareProposedSchema>;

/** A link's id, never its key. */
export const shareLinkIdSchema = z.string().regex(/^[0-9a-f]{16}$/);

/** What a link shows, as Settings and the first mate read it. */
export const shareLinkScopeViewSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("project"),
    projectId: z.string(),
    key: z.string(),
    name: z.string(),
  }),
  z.strictObject({
    kind: z.literal("cards"),
    cards: z.array(z.strictObject({ id: z.string(), title: z.string() })),
  }),
]);
export type ShareLinkScopeView = z.infer<typeof shareLinkScopeViewSchema>;

/** One link, without its key. */
export const shareLinkViewSchema = z.strictObject({
  id: z.string(),
  forWhom: z.string(),
  scope: shareLinkScopeViewSchema,
  depth: shareDepthSchema,
  createdAt: z.number(),
  /** Null for a link that lasts until it is removed. */
  endsAt: z.number().nullable(),
  /** Whether its end has passed; an ended link opens nothing and stays listed until removed. */
  ended: z.boolean(),
  /** How many times its page was opened. */
  opens: z.number().int().nonnegative(),
  lastOpenedAt: z.number().nullable(),
});
export type ShareLinkView = z.infer<typeof shareLinkViewSchema>;

/** Every link, newest first. */
export const shareLinksViewSchema = z.strictObject({ links: z.array(shareLinkViewSchema) });
export type ShareLinksView = z.infer<typeof shareLinksViewSchema>;

/**
 * The share card's offer, which its Create link and Not now buttons carry:
 * the checked scope and whom the proposal named. The card's own fields add
 * the name, the depth and how long it lasts.
 */
export const shareOfferSchema = z.strictObject({
  scope: shareScopeSchema,
  forWhom: z.string().optional(),
});
export type ShareOffer = z.infer<typeof shareOfferSchema>;

/** The share card's field names, which Create link reads from its answers. */
export const SHARE_CARD_FIELDS = { forWhom: "for", depth: "depth", lasts: "lasts" } as const;

/** The Settings item Create link lands on: the Links you shared list in General. */
export const SHARE_LINKS_SETTINGS_ITEM = "share-links";

/** The path a link's page lives under, from its key. */
export function shareLinkPath(key: string): string {
  return `/s/${key}/`;
}

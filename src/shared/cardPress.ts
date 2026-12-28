import { z } from "zod";

/**
 * What the first mate passes to press a card's button on the captain's words
 * (docs/connector.md, "Words that press"): the card, the version it read
 * (offer id, a slash, lifecycle id, as `cards` prints it), the button, and the
 * answers by question name as the window's footer sends them. `resolved` is
 * the host's own reading of those answers; one the first mate sends is
 * replaced.
 */
export const cardPressValueSchema = z.strictObject({
  card: z.string().trim().min(1).max(128),
  version: z.string().trim().min(1).max(200),
  button: z.string().trim().min(1).max(128),
  answers: z
    .array(
      z.strictObject({
        name: z.string().min(1).max(200),
        values: z.array(z.string().max(4000)).max(100).default([]),
        written: z.string().max(4000).optional(),
      }),
    )
    .max(100)
    .optional(),
  resolved: z.array(z.unknown()).max(100).optional(),
});
export type CardPressValue = z.infer<typeof cardPressValueSchema>;

/** The version a press names, as the two ids the card carries. */
export function splitCardVersion(
  raw: string,
): { offerId?: string; lifecycleId?: string } | undefined {
  const at = raw.indexOf("/");
  if (at < 0 || raw.indexOf("/", at + 1) >= 0) return undefined;
  const offerId = raw.slice(0, at);
  const lifecycleId = raw.slice(at + 1);
  return { ...(offerId ? { offerId } : {}), ...(lifecycleId ? { lifecycleId } : {}) };
}

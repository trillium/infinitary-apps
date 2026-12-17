import { z } from "zod";

/**
 * One card as a self-contained page (`docs/card-export.md`): what the
 * `export_card` tool asks the home for. The file's path never leaves the
 * computer that writes it, so the request carries only the card's id.
 */

/** What `export_card` asks the home for. */
export const exportCardInputSchema = z.object({ cardId: z.string().min(1).max(200) });
export type ExportCardInput = z.infer<typeof exportCardInputSchema>;

/** An exported page's HTML, inside the connection's 64 MiB frame with room for its envelope. */
export const CARD_EXPORT_PAGE_MAX_CHARS = 48_000_000;

/** What the home answers for one card: its page, or a refusal that says what passes. */
export const exportedCardPageSchema = z.object({
  html: z.string().max(CARD_EXPORT_PAGE_MAX_CHARS).optional(),
  text: z.string().optional(),
  refused: z.enum(["refused", "invalid"]).optional(),
});
export type ExportedCardPage = z.infer<typeof exportedCardPageSchema>;

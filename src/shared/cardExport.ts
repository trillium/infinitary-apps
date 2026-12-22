import { z } from "zod";

/**
 * One card as a self-contained page (`docs/card-export.md`): what the
 * `export_card` tool asks the home for. The file's path never leaves the
 * computer that writes it, so the request carries only the card's id.
 */

/** What `export_card` asks the home for. */
export const exportCardInputSchema = z.object({ cardId: z.string().min(1).max(200) });
export type ExportCardInput = z.infer<typeof exportCardInputSchema>;

/** What the home answers for one card: its page, or a refusal that says what passes. The home refuses a page past the client copy's bound. */
export const exportedCardPageSchema = z.object({
  html: z.string().optional(),
  text: z.string().optional(),
  refused: z.enum(["refused", "invalid"]).optional(),
});
export type ExportedCardPage = z.infer<typeof exportedCardPageSchema>;
